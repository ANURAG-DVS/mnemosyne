package local.mnemo;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;
import java.time.*;
import java.util.*;
import java.sql.Timestamp;
import static local.mnemo.Knowledge.*;
import static java.util.Objects.requireNonNullElse;

@RestController @RequestMapping("/api/v1") @Transactional
public class Api {
 final JdbcTemplate db;
 final String admin;
 final Search search;
 final Privacy privacy;
 final Embeddings embeddings;
 final Evidence evidence;
 Api(JdbcTemplate db,@Value("${mnemo.key}") String admin,Search search,Privacy privacy,Embeddings embeddings,Evidence evidence){
  if(admin.length()<32)throw new IllegalStateException("Provide a random operator token");
  this.db=db;this.admin=admin;this.search=search;this.privacy=privacy;this.embeddings=embeddings;this.evidence=evidence;
 }
 record Scope(UUID project,UUID repo){}
 Scope scope(String auth){
  if(!auth.startsWith("Bearer "))throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
  return db.query("select p.id,r.id from projects p join repositories r on r.project_id=p.id where token=?",
   (rs,i)->new Scope(rs.getObject(1,UUID.class),rs.getObject(2,UUID.class)),hash(auth.substring(7)))
   .stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.FORBIDDEN));
 }
 static void check(boolean ok){if(!ok)throw new ResponseStatusException(HttpStatus.BAD_REQUEST);}
 @ExceptionHandler({IllegalArgumentException.class,NullPointerException.class,org.springframework.dao.DataIntegrityViolationException.class})
 @ResponseStatus(HttpStatus.BAD_REQUEST) Map<String,String> invalid(){return Map.of("error","Invalid request");}
 record Registration(String name,UUID project,UUID repo,String tokenHash){}
 @PostMapping("/projects") Scope register(@RequestHeader("Authorization") String auth,@RequestBody Registration p){
  if(!java.security.MessageDigest.isEqual(("Bearer "+admin).getBytes(),auth.getBytes())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
  check(p.tokenHash.matches("[0-9a-f]{64}")&&p.name.length()<128);
  db.update("insert into projects(id,name,token) values(?,?,?)",p.project,clean(p.name),p.tokenHash);
  db.update("insert into repositories(id,project_id) values(?,?)",p.repo,p.project);
  return new Scope(p.project,p.repo);
 }
 @GetMapping("/projects") Object projects(@RequestHeader("Authorization") String auth){
  var s=scope(auth);
  return db.query("select p.id,p.name,p.retention,p.ignored_paths,r.embedding_model,r.id from projects p join repositories r on r.project_id=p.id where r.id=? and p.id=?",(rs,i)->Map.of("id",rs.getObject(1),"name",rs.getString(2),"retention",rs.getInt(3),"ignored_paths",Arrays.asList((String[])rs.getArray(4).getArray()),"embedding_model",rs.getString(5),"repo",rs.getObject(6)),s.repo,s.project);
 }
 record Event(UUID id,UUID project,UUID repo,String session,String agent,Instant timestamp,String type,String branch,String commit,String payload,Map<String,String> files,Category category,UUID resolves,Map<String,String> sourceQuotes){}
 @PostMapping({"/events","/memories"}) Object save(@RequestHeader("Authorization") String auth,@RequestBody Event e){return ingest(scope(auth),e);}
 @PostMapping("/events/batch") Object batch(@RequestHeader("Authorization") String auth,@RequestBody List<Event> events){
  check(events.size()<=50);var s=scope(auth);return events.stream().map(e->ingest(s,e)).toList();
 }
 static String field(String x){check(x!=null&&!x.isBlank()&&x.length()<=256);return clean(x);}
 static String path(String x){
  check(!x.startsWith("/")&&!x.contains("..")&&!x.matches("(?i)(.*/)?(\\.env.*|\\.git|.*\\.(pem|p12|key)|id_rsa.*|credentials.*|secrets?.*|\\.npmrc)(/.*)?"));
  return field(x);
 }
 Map<String,Object> ingest(Scope s,Event e){
  check(s.repo.equals(e.repo)&&s.project.equals(e.project)&&e.timestamp!=null&&e.id!=null);
  db.queryForList("select id from repositories where id=? for no key update",s.repo);
  var sid=field(e.session);var kind=field(e.type);var branch=field(e.branch);var rev=field(e.commit);
  String body=clean(e.payload).strip();check(body.length()<=16000);
  var files=new TreeMap<String,String>();
  if(e.files!=null){check(e.files.size()<=32);e.files.forEach((k,v)->{check(v.matches("[a-f0-9]{64}|missing"));files.put(path(k),v);});}
  privacy.checkPaths(s.project,files.keySet());
  String digest=hash(List.of(kind,branch,rev,body,files,String.valueOf(e.category),String.valueOf(e.resolves),e.sourceQuotes==null?"":new TreeMap<>(e.sourceQuotes).toString()).toString());
  db.update("insert into sessions(repo,sid,agent) values(?,?,?) on conflict do nothing",s.repo,sid,field(e.agent));
  int n=db.update("insert into events(id,repo,sid,occurred,kind,branch,revision,payload,hash) values(?,?,?,?,?,?,?,?,?) on conflict do nothing",e.id,s.repo,sid,Timestamp.from(e.timestamp),kind,branch,rev,body,digest);
  if(n==0||body.isBlank()||Set.of("PreToolUse","SessionStart","SessionEnd","Stop","PreCompact","PostCompact").contains(kind))return Map.of("inserted",n);
  var cat=e.category==null?classify(body):e.category;
  var id=UUID.randomUUID();
  boolean manual=kind.equals("manual");
  db.update("insert into memories(id,repo,summary,detail,category,confidence,importance,revision,branch,verified) values(?,?,left(?,180),?,?,?,?,?,?,?)",id,s.repo,body,body,cat.name(),manual?1:.72,cat==Category.FACT?.35:.85,rev,branch,manual?Timestamp.from(Instant.now()):null);
  db.update("insert into memory_embeddings values(?,'concept-hash-v1',?::vector)",id,vector(body));
  String model=db.queryForObject("select embedding_model from repositories where id=?",String.class,s.repo);
  if(!model.equals("concept-hash-v1"))db.update("insert into memory_embeddings values(?,?,?::vector)",id,model,embeddings.encode(body,model,s.repo));
  if(files.isEmpty())files.put("","");
  files.forEach((k,v)->{
   String quote=e.sourceQuotes==null?"":clean(e.sourceQuotes.get(k));
   check(quote.length()<=2000&&(quote.isBlank()||body.contains(quote)));
   db.update("insert into memory_sources(memory,event,path,digest,quote) values(?,?,?,?,?)",id,e.id,k,v,quote);
  });
  evidence.assertion(id,s.repo,branch,body);
  if(cat==Category.ERROR)db.update("insert into error_fingerprints values(?,?)",id,fingerprint(body));
  if(e.resolves!=null){
   check(cat==Category.FIX);
   check(db.update("insert into memory_relationships select ?,id,'RESOLVES' from memories where repo=? and id=? and category='ERROR'",id,s.repo,e.resolves)==1);
  }
  return Map.of("inserted",1,"memory",id);
 }
 @PostMapping("/search") Object find(@RequestHeader("Authorization") String auth,@RequestBody Search.Query q){return search.run(scope(auth).repo,q);}
 @GetMapping("/projects/{id}/context") Object brief(@RequestHeader("Authorization") String auth,@PathVariable UUID id,@RequestParam(defaultValue="main") String branch,@RequestParam(defaultValue="1000") int budget){
  var s=scope(auth);check(s.project.equals(id));return search.brief(s.repo,field(branch),budget);
 }
 @GetMapping("/memories/{id}") Map<String,Object> get(@RequestHeader("Authorization") String auth,@PathVariable UUID id){
  var s=scope(auth);var list=db.queryForList(Search.BASE+" where m.repo=? and m.id=?",s.repo,id);
  if(list.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND);
  var row=list.getFirst();row.put("sources",db.queryForList("select event,path,digest,quote from memory_sources where memory=?",id));row.put("validations",db.queryForList("select revision,outcome,reason,created from memory_validations where memory=? order by created desc",id));row.put("versions",db.queryForList("select snapshot::text as snapshot,changed from memory_versions where memory=? order by changed desc",id));return row;
 }
 @DeleteMapping("/memories/{id}") Object delete(@RequestHeader("Authorization") String auth,@PathVariable UUID id){
  var s=scope(auth);db.queryForList("select id from repositories where id=? for no key update",s.repo);get(auth,id);
  var events=db.queryForList("select distinct event from memory_sources where memory=?",UUID.class,id);
  int deleted=0;
  for(var event:events){deleted+=db.update("delete from memories where repo=? and id in(select memory from memory_sources where event=?)",s.repo,event);db.update("delete from events where repo=? and id=?",s.repo,event);}
  deleted+=db.update("delete from memories where repo=? and id=?",s.repo,id);
  History.purgeDeleted(db,s.repo);
  return Map.of("deleted",deleted);
 }
 record Vote(UUID id,int vote){}
 @PostMapping("/feedback") Object feedback(@RequestHeader("Authorization") String auth,@RequestBody Vote v){
  check(Math.abs(v.vote)==1);get(auth,v.id);
  return Map.of("recorded",db.update("insert into memory_feedback(memory,vote) values(?,?)",v.id,v.vote));
 }
}
