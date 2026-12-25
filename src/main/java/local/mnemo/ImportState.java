package local.mnemo;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import com.fasterxml.jackson.databind.*;
import java.util.*;
import java.sql.Timestamp;
import java.time.Instant;

/** Restores ancillary state only after normal scoped event ingestion. */
@RestController @RequestMapping("/api/v1/migration") @Transactional
class ImportState {
 final Api api;final Privacy privacy;final JdbcTemplate db;final ObjectMapper json;
 ImportState(Api api,Privacy privacy,JdbcTemplate db,ObjectMapper json){this.api=api;this.privacy=privacy;this.db=db;this.json=json;}
 @PostMapping("/state") Object restore(@RequestHeader("Authorization") String auth,@RequestBody List<JsonNode> rows)throws Exception{
  Api.check(rows.size()<=50);var scope=api.scope(auth);UUID repo=scope.repo();
  db.queryForList("select id from repositories where id=? for no key update",repo);
  for(var row:rows){
   String kind=row.path("kind").asText(),key=Api.field(row.path("key").asText());
   if(db.update("insert into migration_records(repo,kind,source_key) values(?,?,?) on conflict do nothing",repo,kind,key)==0)continue;
   var data=row.path("data");
   if(kind.equals("snapshot")){
    JsonNode manifest=data.path("manifest");Api.check(manifest.isObject()&&manifest.size()<=10000);
    var paths=new ArrayList<String>();manifest.fields().forEachRemaining(entry->{paths.add(entry.getKey());Api.check(entry.getValue().asText().matches("[a-f0-9]{64}|missing"));});
    privacy.checkPaths(scope.project(),paths);
    var historical=new ArrayList<Map<String,Object>>();
    for(var item:data.path("memories")){
     UUID memory=UUID.fromString(item.path("id").asText());
     var matches=db.queryForList(Search.BASE+" where m.repo=? and m.id=?",repo,memory);Api.check(matches.size()==1);
     var entry=matches.getFirst();String detail=Knowledge.clean(item.path("detail").asText()),status=item.path("status").asText();
     Api.check(detail.length()<=16000&&Set.of("ACTIVE","STALE","SUPERSEDED").contains(status));
     entry.put("status",status);entry.put("category",Knowledge.Category.valueOf(item.path("category").asText()).name());
     entry.put("revision",Api.field(item.path("revision").asText()));entry.put("detail",detail);entry.put("summary",detail.substring(0,Math.min(180,detail.length())));historical.add(entry);
    }
    db.update("insert into git_snapshots(repo,revision,branch,manifest,memories) values(?,?,?,?::jsonb,?::jsonb) on conflict do nothing",repo,Api.field(data.path("revision").asText()),Api.field(data.path("branch").asText()),json.writeValueAsString(manifest),json.writeValueAsString(historical));
   }else if(kind.equals("retrieval")){
    var elapsed=data.path("elapsed_ms");Api.check(elapsed.isNumber()&&elapsed.asDouble()>=0&&data.path("hits").canConvertToInt());
    db.update("insert into retrieval_history(repo,mode,hits,elapsed_ms) values(?,'EMBEDDED',?,?)",repo,data.get("hits").asInt(),elapsed.asDouble());
   }else if(kind.equals("recovery")){
    for(String field:List.of("tokens","saved","dead_ends","warnings"))Api.check(data.path(field).canConvertToInt()&&data.path(field).asInt()>=0);
    db.update("insert into recovery_usage(repo,tokens,saved,dead_ends,warnings) values(?,?,?,?,?)",repo,data.get("tokens").asInt(),data.get("saved").asInt(),data.get("dead_ends").asInt(),data.get("warnings").asInt());
   }else{
    UUID memory=UUID.fromString(data.path("memory").asText());
    Api.check(db.queryForObject("select count(*) from memories where repo=? and id=?",Integer.class,repo,memory)==1);
    switch(kind){
     case "feedback" -> {int vote=data.path("vote").asInt();Api.check(Math.abs(vote)==1);db.update("insert into memory_feedback(memory,vote) values(?,?)",memory,vote);}
     case "version","current" -> {
      String status=data.path("status").asText();Api.check(Set.of("ACTIVE","STALE","SUPERSEDED").contains(status));
      String category=Knowledge.Category.valueOf(data.path("category").asText()).name();
      if(kind.equals("version")){
       String detail=Knowledge.clean(data.path("detail").asText());Api.check(detail.length()<=16000);
       db.update("insert into memory_versions(memory,snapshot,changed) values(?,?::jsonb,?)",memory,json.writeValueAsString(Map.of("id",memory,"category",category,"status",status,"detail",detail,"revision",Api.field(data.path("revision").asText()))),Timestamp.from(Instant.parse(data.path("changed").asText())));
      }else{
       db.update("update memories set category=?,status=? where id=? and repo=?",category,status,memory,repo);
       String revision=data.path("checked_revision").asText();
       if(!revision.isBlank())db.update("insert into memory_validations(memory,revision,outcome,reason) values(?,?,?,?)",memory,Api.field(revision),status,data.path("matched_symbol").asInt()==1?"Verified by symbol hash":"Imported Git evidence check");
      }
     }
     default -> throw new IllegalArgumentException();
    }
   }
  }
  return Map.of("processed",rows.size());
 }
}
