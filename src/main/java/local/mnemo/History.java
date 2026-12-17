package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.core.type.TypeReference;
import java.util.*;
@Service
class History {
 final JdbcTemplate db;final ObjectMapper json;
 History(JdbcTemplate db,ObjectMapper json){this.db=db;this.json=json;}
 static void purgeDeleted(JdbcTemplate db,UUID repo){
  db.update("""
  update git_snapshots set memories=coalesce((select jsonb_agg(item) from jsonb_array_elements(memories) item
   where exists(select from memories m where m.id=(item->>'id')::uuid)),'[]'::jsonb)
  where (?::uuid is null or repo=?)
  """,repo,repo);
 }
 static Comparator<Map<String,Object>> rank(String key){return Comparator.<Map<String,Object>>comparingDouble(m->-((Number)m.get(key)).doubleValue()).thenComparing(m->m.get("id").toString());}
 static double cosine(String a,String b){
  String[] av=Knowledge.vector(a).replace("[","").replace("]","").split(","),bv=Knowledge.vector(b).replace("[","").replace("]","").split(",");
  double dot=0,aa=0,bb=0;for(int i=0;i<av.length;i++){double x=Double.parseDouble(av[i]),y=Double.parseDouble(bv[i]);dot+=x*y;aa+=x*x;bb+=y*y;}return dot/Math.sqrt(aa*bb);
 }
 Optional<List<Map<String,Object>>> find(UUID repo,Search.Query q){
  if(q.commit()==null||q.commit().isBlank())return Optional.empty();
  String branch=q.branch()==null||q.branch().isBlank()?"main":q.branch();
  var data=db.queryForList("select memories::text as data from git_snapshots where repo=? and revision=? and branch=?",repo,q.commit(),branch);
  if(data.isEmpty())return Optional.empty();
  try{
   var rows=json.readValue(data.getFirst().get("data").toString(),new TypeReference<List<Map<String,Object>>>(){});
   var terms=Knowledge.clean(q.q()).toLowerCase(Locale.ROOT).split("\\W+");
   var matches=new ArrayList<Map<String,Object>>();
   for(var row:rows){
    if(!row.get("status").equals(Objects.requireNonNullElse(q.status(),"ACTIVE")))continue;
    if(q.category()!=null&&!q.category().name().equals(row.get("category")))continue;
    if(q.error()!=null&&!q.error().isBlank()&&!Knowledge.fingerprint(q.error()).equals(Knowledge.fingerprint(row.get("detail").toString())))continue;
    String text=row.get("detail").toString().toLowerCase(Locale.ROOT);double score=0;
    for(String term:terms)if(!term.isBlank()&&text.contains(term))score++;
    if(q.mode()==Search.Mode.KEYWORD&&score==0&&!Knowledge.clean(q.q()).isBlank())continue;
    row.put("lex",score);row.put("sim",cosine(Knowledge.clean(q.q()),row.get("detail").toString()));row.put("historical",true);row.put("model","historical-concept-hash-v1");
    matches.add(row);
   }
   var lexical=new ArrayList<>(matches);var semantic=new ArrayList<>(matches);
   lexical.sort(rank("lex"));semantic.sort(rank("sim"));
   Map<Object,Integer> lr=new HashMap<>(),sr=new HashMap<>();
   for(int i=0;i<matches.size();i++){lr.put(lexical.get(i).get("id"),i+1);sr.put(semantic.get(i).get("id"),i+1);}
   for(var row:matches){
    double lex=((Number)row.get("lex")).doubleValue(),sim=((Number)row.get("sim")).doubleValue();
    var mode=Objects.requireNonNullElse(q.mode(),Search.Mode.GIT);
    double score=mode==Search.Mode.KEYWORD?lex:mode==Search.Mode.VECTOR?sim:
     (lex>0?1.0/(10+lr.get(row.get("id"))):0)+(Knowledge.clean(q.q()).isBlank()?0:1.0/(10+sr.get(row.get("id"))));
    if(mode==Search.Mode.GIT&&q.file()!=null&&row.getOrDefault("files","").toString().contains(q.file()))score+=.055;
    row.put("score",score);
   }
   matches.sort(rank("score"));
   return Optional.of(matches);
  }catch(Exception e){throw new IllegalStateException("Invalid historical snapshot");}
 }
}

