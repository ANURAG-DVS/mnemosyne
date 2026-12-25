package local.mnemo;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController @RequestMapping("/api/v1") @Transactional
class Coordination {
 final Api api; final JdbcTemplate db; final Privacy privacy;
 Coordination(Api api,JdbcTemplate db,Privacy privacy){this.api=api;this.db=db;this.privacy=privacy;}
 record Disclosure(int flat,int index){}
 @PostMapping("/disclosure") Object disclosure(@RequestHeader("Authorization") String auth,@RequestBody Disclosure d){
  UUID repo=api.scope(auth).repo();Api.check(d.flat>=0&&d.flat<=1_000_000&&d.index>=0&&d.index<=1_000_000);
  int saved=Math.max(0,d.flat-d.index);db.update("insert into recovery_usage(repo,tokens,saved,dead_ends,warnings) values(?,?,?,0,0)",repo,d.index,saved);
  return Map.of("saved",saved);
 }
 @GetMapping("/team-memories") Object team(@RequestHeader("Authorization") String auth){
  return db.queryForList("select id,category,detail,branch,revision from memories where repo=? and verified is not null and status='ACTIVE' and category in ('INVARIANT','SETTLED_DECISION') order by category,id",api.scope(auth).repo());
 }
 @GetMapping("/coordination") Object radar(@RequestHeader("Authorization") String auth,@RequestParam(defaultValue="main") String branch,@RequestParam(defaultValue="") String worktree,@RequestParam(required=false) List<String> file){
  var scope=api.scope(auth);var files=file==null?List.<String>of():file;Api.check(files.size()<=32);privacy.checkPaths(scope.project(),files);
  String[] paths=files.toArray(String[]::new);UUID repo=scope.repo();
  var claims=db.queryForList("select id,branch,path,owner,worktree_id,expires from active_claims where repo=? and expires>now() and worktree_id<>? and (cardinality(?::text[])=0 or path=any(?::text[])) order by path,id limit 100",repo,Knowledge.clean(worktree),paths,paths);
  var messages=db.queryForList("select id,branch,kind,path,message,created from handoff_messages where repo=? and (cardinality(?::text[])=0 or path=any(?::text[])) order by created desc,id limit 100",repo,paths,paths);
  var memories=db.queryForList("""
   select distinct m.id,m.category,m.detail,m.branch,m.revision,m.created,s.event,s.path,
   (select string_agg(target::text,',' order by target) from memory_relationships where origin=m.id and kind='RESOLVES') resolves
   from memories m left join memory_sources s on s.memory=m.id where m.repo=? and m.status='ACTIVE'
   and m.category in('INVARIANT','WARNING','REJECTED_APPROACH','DEAD_END','ERROR','FIX')
   and (m.branch=? or m.category in ('DEAD_END','REJECTED_APPROACH','ERROR','FIX'))
   and (s.path=any(?::text[]) or coalesce(s.path,'')='' and m.category in('INVARIANT','WARNING'))
   order by m.created desc,m.id limit 100
   """,repo,Api.field(branch),paths);
  db.update("insert into recovery_usage(repo,tokens,saved,dead_ends,warnings) values(?,0,0,?,?)",repo,
   memories.stream().filter(m->Set.of("DEAD_END","REJECTED_APPROACH").contains(m.get("category"))).count(),
   memories.stream().filter(m->Set.of("INVARIANT","WARNING").contains(m.get("category"))).count());
  return Map.of("claims",claims,"messages",messages,"memories",memories);
 }
 @GetMapping("/memory-timeline") Object timeline(@RequestHeader("Authorization") String auth,@RequestParam(defaultValue="") String file,@RequestParam(defaultValue="") String commit,@RequestParam(defaultValue="") String error){
  var scope=api.scope(auth);if(!file.isEmpty())privacy.checkPaths(scope.project(),List.of(file));
  String fp=Knowledge.fingerprint(error);
  return db.queryForList("""
   select distinct m.id,m.branch,m.revision,m.category,m.created,s.event,e.sid session
   from memories m join memory_sources s on s.memory=m.id join events e on e.id=s.event
   where m.repo=? and (?='' or m.revision=?) and (?='' or exists(select 1 from memory_sources where memory=m.id and path=?))
   and (?='' or m.id in(select memory from error_fingerprints where fingerprint=? union select origin from memory_relationships r join error_fingerprints f on f.memory=r.target where f.fingerprint=?))
   order by m.created,m.id limit 100
   """,scope.repo(),commit,commit,file,file,error,fp,fp);
 }
 record Lease(UUID id,String branch,String path,String owner,String worktree,Integer ttl){}
 @PostMapping("/coordination/claim") Object claim(@RequestHeader("Authorization") String auth,@RequestBody Lease l){
  var scope=api.scope(auth);privacy.checkPaths(scope.project(),List.of(l.path));Api.check(l.id!=null&&l.ttl!=null&&l.ttl>=10&&l.ttl<=3600);
  var expires=java.time.Instant.now().plusSeconds(l.ttl);
  int changed=db.update("""
   insert into active_claims(id,repo,branch,path,owner,worktree_id,expires) values(?,?,?,?,?,?,?)
   on conflict(id) do update set expires=excluded.expires where active_claims.repo=excluded.repo
   and active_claims.branch=excluded.branch and active_claims.path=excluded.path and active_claims.owner=excluded.owner and active_claims.worktree_id=excluded.worktree_id
   """,l.id,scope.repo(),Api.field(l.branch),Api.path(l.path),Api.field(l.owner),Api.field(l.worktree),java.sql.Timestamp.from(expires));
  Api.check(changed==1);return Map.of("id",l.id,"expires",expires);
 }
 @PostMapping("/coordination/release") Object release(@RequestHeader("Authorization") String auth,@RequestBody Lease l){
  return Map.of("released",db.update("delete from active_claims where repo=? and id=? and worktree_id=? and owner=?",api.scope(auth).repo(),l.id,Api.field(l.worktree),Api.field(l.owner)));
 }
 record Message(UUID id,String branch,String kind,String path,String message){}
 @PostMapping("/coordination/message") Object message(@RequestHeader("Authorization") String auth,@RequestBody Message m){
  var scope=api.scope(auth);Api.check(m.id!=null&&m.message!=null&&m.message.length()<=2000&&Set.of("REDIRECT","COLLISION","DEAD_END_BROADCAST","DONE").contains(m.kind));
  String path=Objects.requireNonNullElse(m.path,"");if(!path.isEmpty())privacy.checkPaths(scope.project(),List.of(path));
  db.update("insert into handoff_messages(id,repo,branch,message,kind,path) values(?,?,?,?,?,?) on conflict do nothing",m.id,scope.repo(),Api.field(m.branch),Knowledge.clean(m.message),m.kind,path);
  return Map.of("id",m.id);
 }
}
