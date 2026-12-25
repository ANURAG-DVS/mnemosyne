package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.*;
import java.util.regex.*;
@Service
class Evidence {
 final JdbcTemplate db;Evidence(JdbcTemplate db){this.db=db;}
 static final Pattern ASSERTION=Pattern.compile("^(?:FACT|DECISION|SETTLED_DECISION|CONVENTION|DEPENDENCY|API_CONTRACT):\\s*([a-zA-Z0-9_./-]+)\\.([a-zA-Z0-9_-]+)\\s*=\\s*([^\\r\\n]{1,200})$");
 void assertion(UUID memory,UUID repo,String branch,String body){
  var match=ASSERTION.matcher(body.strip().lines().findFirst().orElse(""));if(!match.matches())return;
  String subject=match.group(1),property=match.group(2),value=match.group(3).strip();
  db.update("insert into memory_assertions values(?,?,?,?) on conflict(memory) do update set subject=excluded.subject,property=excluded.property,value=excluded.value",memory,subject,property,value);
  var conflicts=db.queryForList("""
  select m.id from memories m join memory_assertions a on a.memory=m.id
  where m.repo=? and m.branch=? and m.id<>? and m.status<>'SUPERSEDED'
   and a.subject=? and a.property=? and a.value<>?
  """,repo,branch,memory,subject,property,value);
  for(var row:conflicts){
   UUID old=(UUID)row.get("id");
   db.update("insert into memory_relationships values(?,?,'CONTRADICTS') on conflict do nothing",memory,old);
   db.update("insert into memory_versions(memory,snapshot) select id,to_jsonb(m) from memories m where id=?",old);
   db.update("update memories set status='STALE',verified=null where id=?",old);
  }
  if(!conflicts.isEmpty()){
   db.update("insert into memory_versions(memory,snapshot) select id,to_jsonb(m) from memories m where id=?",memory);
   db.update("update memories set status='STALE',verified=null where id=?",memory);
  }
 }
 void reconcile(UUID repo,String branch,Map<String,String> files,Map<String,String> excerpts){
  var pairs=db.queryForList("""
  select r.origin,r.target from memory_relationships r join memories a on a.id=r.origin join memories b on b.id=r.target
  where r.kind='CONTRADICTS' and a.repo=? and a.branch=? and a.status<>'SUPERSEDED' and b.status<>'SUPERSEDED'
  """,repo,branch);
  for(var pair:pairs){
   UUID newer=(UUID)pair.get("origin"),older=(UUID)pair.get("target");
   var newSources=db.queryForList("select path,digest,quote from memory_sources where memory=?",newer);
   var oldSources=db.queryForList("select path,digest,quote from memory_sources where memory=?",older);
   String detail=db.queryForObject("select detail from memories where id=?",String.class,newer);
   boolean direct=newSources.stream().anyMatch(row->excerpts.getOrDefault(row.get("path"),"").contains(detail));
   if(direct&&support(newSources,files,excerpts).valid()&&!support(oldSources,files,excerpts).valid()){
    db.update("insert into memory_versions(memory,snapshot) select id,to_jsonb(m) from memories m where id=?",older);
    db.update("update memories set status='SUPERSEDED',verified=null where id=?",older);
    db.update("insert into memory_relationships values(?,?,'SUPERSEDES') on conflict do nothing",newer,older);
    db.update("insert into memory_validations(memory,revision,outcome,reason) values(?,'source-reconciliation','SUPERSEDED','Conflicting explicit property replaced by a directly observed supported assignment')",older);
   }
  }
 }
 record Support(boolean valid,String reason){}
 Support support(List<Map<String,Object>> sources,Map<String,String> files,Map<String,String> excerpts){
  return support(sources,files,excerpts,Map.of());
 }
 Support support(List<Map<String,Object>> sources,Map<String,String> files,Map<String,String> excerpts,Map<String,List<String>> symbols){
  boolean anchored=false;
  if(sources.isEmpty())return new Support(false,"No file evidence");
  for(var source:sources){
   String path=source.get("path").toString(),digest=source.get("digest").toString(),quote=source.get("quote").toString();
   if(path.isEmpty())return new Support(false,"Event-only evidence needs review");
   String current=files.get(path);
   if(current==null||current.equals("missing"))return new Support(false,"Source removed");
   if(digest.equals(current))continue;
   var anchor=source.getOrDefault("symbol_hash","").toString();
   if(!anchor.isEmpty()){if(!symbols.getOrDefault(path,List.of()).contains(anchor))return new Support(false,"Anchored symbol changed");anchored=true;continue;}
   // A quote must have been explicitly tied to this file when the memory was recorded.
   String excerpt=excerpts.get(path);
   if(quote.isBlank()||excerpt==null||!excerpt.contains(quote))return new Support(false,"Changed source does not establish prior support");
  }
  return new Support(true,anchored?"Unchanged symbol hash supports the exact source quote":"Source hashes or exact file quotes still support the memory");
 }
}
