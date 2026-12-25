package local.mnemo;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.scheduling.annotation.Scheduled;
import java.util.*;
@RestController @RequestMapping("/api/v1") @Transactional
class Lifecycle {
 final Api api;final Embeddings embeddings;final org.springframework.jdbc.core.JdbcTemplate db;Lifecycle(Api api,org.springframework.jdbc.core.JdbcTemplate db,Embeddings embeddings,Evidence evidence,Privacy privacy){this.api=api;this.db=db;this.embeddings=embeddings;this.evidence=evidence;this.privacy=privacy;}
 record Sync(String branch,String commit,Map<String,String> files,Map<String,String> excerpts,boolean dirty,Map<String,List<String>> symbols){}
 @PostMapping("/git/sync") Object sync(@RequestHeader("Authorization") String auth,@RequestBody Sync s){
  var scope=api.scope(auth);Api.field(s.branch);Api.field(s.commit);Api.check(s.files.size()<=10000);
  s.files.forEach((p,h)->{Api.path(p);Api.check(h.matches("[a-f0-9]{64}|missing"));});
  privacyCheck(scope.project(),s.files);
  var excerpts=new HashMap<String,String>();
  if(s.excerpts!=null){Api.check(s.excerpts.size()<=100);s.excerpts.forEach((p,text)->{
   Api.check(s.files.containsKey(p));excerpts.put(p,Knowledge.clean(text));
  });}
  try{
   db.update("insert into git_observations(repo,branch,revision,dirty,manifest) values(?,?,?,?,?::jsonb) on conflict(repo,branch) do update set revision=excluded.revision,dirty=excluded.dirty,manifest=excluded.manifest,checked=now()",scope.repo(),s.branch,s.commit,s.dirty,new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(s.files));
  }catch(com.fasterxml.jackson.core.JsonProcessingException ex){throw new IllegalArgumentException();}
  evidence.reconcile(scope.repo(),s.branch,s.files,excerpts);
  var candidates=db.queryForList("select id,status from memories where repo=? and branch=? and status<>'SUPERSEDED'",scope.repo(),s.branch);
  int affected=0,restored=0;
  for(var memory:candidates){
   UUID id=(UUID)memory.get("id");
   var sources=db.queryForList("select path,digest,quote,symbol_hash from memory_sources where memory=?",id);
   if(sources.stream().allMatch(row->row.get("path").toString().isEmpty()))continue;
   var support=evidence.support(sources,s.files,excerpts,s.symbols==null?Map.of():s.symbols);
   int conflicts=db.queryForObject("select count(*) from memory_relationships r join memories m on m.id=case when r.origin=? then r.target else r.origin end where (r.origin=? or r.target=?) and r.kind='CONTRADICTS' and m.status<>'SUPERSEDED'",Integer.class,id,id,id);
   String next=support.valid()&&conflicts==0?"ACTIVE":"STALE";
   boolean changed=sources.stream().anyMatch(row->!Objects.equals(row.get("digest"),s.files.get(row.get("path"))));
   if(!memory.get("status").equals(next)||changed||db.queryForObject("select count(*) from memory_validations where memory=?",Integer.class,id)==0){
    db.update("insert into memory_versions(memory,snapshot) select id,to_jsonb(m) from memories m where id=?",id);
    db.update("update memories set status=?,verified=null where id=?",next,id);
    db.update("insert into memory_validations(memory,revision,outcome,reason) values(?,?,?,?)",id,s.commit,next,conflicts>0?"Conflicting explicit assertions require resolution":support.reason());
    if(next.equals("STALE"))affected++;else restored++;
   }

  }
  db.update("insert into sync_jobs(repo,revision,branch,affected) values(?,?,?,?)",scope.repo(),Knowledge.clean(s.commit),Knowledge.clean(s.branch),affected);
  if(!s.dirty)try{
   String manifest=new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(s.files);
   db.update("""
   insert into git_snapshots(repo,revision,branch,manifest,memories)
   select ?,?,?,?::jsonb,coalesce(jsonb_agg(to_jsonb(m)||jsonb_build_object('files',coalesce((select string_agg(path,',') from memory_sources where memory=m.id),''),'evidence',coalesce((select string_agg(distinct event::text,',') from memory_sources where memory=m.id),''))),'[]'::jsonb) from memories m where repo=? and branch=?
   on conflict(repo,revision,branch) do nothing
   """,scope.repo(),s.commit,s.branch,manifest,scope.repo(),s.branch);
  }catch(com.fasterxml.jackson.core.JsonProcessingException ex){throw new IllegalArgumentException();}
  return Map.of("stale",affected,"supported",restored);
 }
 final Evidence evidence;
 void privacyCheck(UUID project,Map<String,String> files){privacy.checkPaths(project,files.keySet());}
 final Privacy privacy;
 @GetMapping("/git/snapshots/{revision}") Object snapshot(@RequestHeader("Authorization") String auth,@PathVariable String revision,@RequestParam(defaultValue="main") String branch){
  return db.queryForList("select revision,branch,manifest::text as manifest,memories::text as memories,created from git_snapshots where repo=? and revision=? and branch=?",api.scope(auth).repo(),Api.field(revision),Api.field(branch));
 }

 record Revision(String summary,String detail,String status,Knowledge.Category category){}
 @PatchMapping("/memories/{id}") Object revise(@RequestHeader("Authorization") String auth,@PathVariable UUID id,@RequestBody Revision r){
  db.queryForList("select id from repositories where id=? for no key update",api.scope(auth).repo());
  api.get(auth,id);Api.check(Set.of("ACTIVE","STALE","SUPERSEDED").contains(r.status));
  String detail=Knowledge.clean(r.detail),summary=Knowledge.clean(r.summary);Api.check(detail.length()<=16000&&summary.length()<=180);
  db.update("insert into memory_versions(memory,snapshot) select id,to_jsonb(m) from memories m where id=?",id);
  db.update("update memories set summary=?,detail=?,status=?,category=coalesce(?,category),verified=now(),confidence=1 where id=?",summary,detail,r.status,r.category==null?null:r.category.name(),id);
  if(r.category!=null)db.update("update memories set durability=?::jsonb where id=?",SignalExtractor.fields(r.category,detail),id);
  db.update("update memory_embeddings set embedding=?::vector where memory=? and model='concept-hash-v1'",Knowledge.vector(detail),id);
  String model=db.queryForObject("select embedding_model from repositories where id=?",String.class,api.scope(auth).repo());
  if(!model.equals("concept-hash-v1"))db.update("update memory_embeddings set embedding=?::vector where memory=? and model=?",embeddings.encode(detail,model,api.scope(auth).repo()),id,model);
  return api.get(auth,id);
 }
 @GetMapping("/sessions") Object sessions(@RequestHeader("Authorization") String auth){return db.queryForList("select sid,agent,started from sessions where repo=? order by started desc limit 100",api.scope(auth).repo());}
 @GetMapping("/timeline") Object timeline(@RequestHeader("Authorization") String auth){return db.queryForList("select revision,branch,affected,created from sync_jobs where repo=? order by created desc limit 100",api.scope(auth).repo());}
 @GetMapping("/relationships") Object relations(@RequestHeader("Authorization") String auth){return db.queryForList("select origin,target,kind,a.summary origin_summary,b.summary target_summary from memory_relationships join memories a on origin=a.id join memories b on target=b.id where a.repo=?",api.scope(auth).repo());}
 record Retention(int days,List<String> ignoredPaths){}
 @PutMapping("/privacy") Object retention(@RequestHeader("Authorization") String auth,@RequestBody Retention r){
  Api.check(r.days>=1&&r.days<=3650);
  if(r.ignoredPaths!=null){Api.check(r.ignoredPaths.size()<=100);for(String rule:r.ignoredPaths)Api.check(rule!=null&&rule.length()<=256&&!rule.startsWith("/"));db.update("update projects set ignored_paths=?::text[] where id=?",r.ignoredPaths.toArray(String[]::new),api.scope(auth).project());}db.update("update projects set retention=? where id=?",r.days,api.scope(auth).project());return Map.of("days",r.days);
 }
 record TokenChange(String tokenHash){}
 @PostMapping("/privacy/token") Object rotate(@RequestHeader("Authorization") String auth,@RequestBody TokenChange token){
  Api.check(token.tokenHash!=null&&token.tokenHash.matches("[0-9a-f]{64}"));
  db.update("update projects set token=? where id=?",token.tokenHash,api.scope(auth).project());return Map.of("rotated",true);
 }
 @GetMapping("/analytics") Object analytics(@RequestHeader("Authorization") String auth){
  var repo=api.scope(auth).repo();
  return Map.of("memories",db.queryForList("select category,status,count(*) count from memories where repo=? group by category,status",repo),
   "retrievals",db.queryForList("select mode,count(*) requests,avg(elapsed_ms) latency_ms,avg(hits) hits from retrieval_history where repo=? group by mode",repo),
   "usage",db.queryForList("select purpose,model,cost_status,sum(tokens) tokens,sum(input_tokens) input_tokens,sum(output_tokens) output_tokens,sum(cost) cost,count(*) calls from token_usage where repo=? group by purpose,model,cost_status",repo));
 }
 @Scheduled(fixedDelay=3600000) public void expire(){
  // Remove derived claims when their source expires, including recently extracted claims.
  db.update("delete from memories m using repositories r,projects p where m.repo=r.id and r.project_id=p.id and exists(select from memory_sources s join events e on e.id=s.event where s.memory=m.id and e.received<now()-make_interval(days=>p.retention))");
  db.update("delete from memories m using repositories r,projects p where m.repo=r.id and r.project_id=p.id and m.created<now()-make_interval(days=>p.retention)");
  db.update("delete from events e using repositories r,projects p where e.repo=r.id and r.project_id=p.id and e.received<now()-make_interval(days=>p.retention)");
  db.update("delete from git_snapshots g using repositories r,projects p where g.repo=r.id and r.project_id=p.id and g.created<now()-make_interval(days=>p.retention)");
  History.purgeDeleted(db,null);
  db.update("delete from token_usage h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.created<now()-make_interval(days=>p.retention)");
  db.update("delete from sync_jobs h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.created<now()-make_interval(days=>p.retention)");
  db.update("delete from sessions h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.started<now()-make_interval(days=>p.retention) and not exists(select from events e where e.repo=h.repo and e.sid=h.sid)");
  db.update("delete from recovery_usage h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.created<now()-make_interval(days=>p.retention)");
  db.update("delete from git_observations h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.checked<now()-make_interval(days=>p.retention)");
  db.update("delete from retrieval_history h using repositories r,projects p where h.repo=r.id and r.project_id=p.id and h.created<now()-make_interval(days=>p.retention)");
 }
}
