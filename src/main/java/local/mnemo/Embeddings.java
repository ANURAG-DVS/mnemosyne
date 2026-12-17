package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import com.fasterxml.jackson.databind.*;
import java.net.*;
import java.net.http.*;
import java.util.*;

@Service
class Embeddings {
 final Ledger ledger;final ObjectMapper json;final String endpoint;final boolean external;
 Embeddings(Ledger ledger,ObjectMapper json,@Value("${MNEMOSYNE_EMBED_URL:http://127.0.0.1:11434/api/embed}") String endpoint,@Value("${MNEMOSYNE_EXTERNAL_AI:false}") boolean external){this.ledger=ledger;this.json=json;this.endpoint=endpoint;this.external=external;}
 String encode(String text,String model){return encode(text,model,null);}
 String encode(String text,String model,UUID repo){
  if(model.equals("concept-hash-v1"))return Knowledge.vector(text);
  Api.check(model.matches("ollama:[a-zA-Z0-9_.:/-]{1,100}"));
  boolean recorded=false;
  try{
   URI uri=URI.create(endpoint);
   boolean local=Set.of("localhost","127.0.0.1","[::1]").contains(uri.getHost());
   Api.check((local||external)&&uri.getUserInfo()==null&&(uri.getScheme().equals("https")||local&&uri.getScheme().equals("http")));
   var request=HttpRequest.newBuilder(uri).timeout(java.time.Duration.ofSeconds(30)).header("Content-Type","application/json")
    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("model",model.substring(7),"input",Knowledge.clean(text),"truncate",false,"keep_alive","2m")))).build();
   var response=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER).build().send(request,HttpResponse.BodyHandlers.ofInputStream());
   String responseBody=Remote.body(response);Api.check(response.statusCode()==200);
   var document=json.readTree(responseBody);
   ledger.embedding(repo,model,document.path("prompt_eval_count").canConvertToInt()?document.path("prompt_eval_count").intValue():null,local);
   recorded=true;
   var values=document.path("embeddings").path(0);
   Api.check(values.isArray()&&values.size()==384);
   double norm=0;List<Double> vector=new ArrayList<>();
   for(var value:values){double x=value.asDouble(Double.NaN);Api.check(Double.isFinite(x));norm+=x*x;vector.add(x);}
   Api.check(norm>0);
   return json.writeValueAsString(vector);
  }catch(org.springframework.web.server.ResponseStatusException e){throw e;}catch(Exception e){throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,"Embedding provider unavailable");}finally{if(!recorded)ledger.embedding(repo,model,null,false);}
 }
}
@RestController @RequestMapping("/api/v1/embeddings")
class EmbeddingApi {
 final Api api;final JdbcTemplate db;final Embeddings embeddings;
 EmbeddingApi(Api api,JdbcTemplate db,Embeddings embeddings){this.api=api;this.db=db;this.embeddings=embeddings;}
 record Reindex(String model){}
 @PostMapping("/reindex") @Transactional
 Object reindex(@RequestHeader("Authorization") String auth,@RequestBody Reindex request){
  var repo=api.scope(auth).repo();
  db.queryForList("select id from repositories where id=? for no key update",repo);
  var rows=db.queryForList("select id,detail from memories where repo=?",repo);
  Api.check(rows.size()<=5000);
  for(var row:rows){
   String vector=embeddings.encode(row.get("detail").toString(),request.model,repo);
   db.update("insert into memory_embeddings(memory,model,embedding) values(?,?,?::vector) on conflict(memory,model) do update set embedding=excluded.embedding",row.get("id"),request.model,vector);
  }
  db.update("update repositories set embedding_model=? where id=?",request.model,repo);
  return Map.of("indexed",rows.size(),"model",request.model);
 }
}

