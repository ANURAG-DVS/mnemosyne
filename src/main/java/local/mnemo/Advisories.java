package local.mnemo;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.*;

@RestController @RequestMapping("/api/v1") @Transactional
class Advisories {
 final JdbcTemplate db;final Api api;final Privacy privacy;
 Advisories(JdbcTemplate db,Api api,Privacy privacy){this.db=db;this.api=api;this.privacy=privacy;}
 record Claim(UUID id,String branch,String path,String owner,Instant expires){}
 record Message(UUID id,String branch,String message){}
 @PostMapping("/claims") Object claim(@RequestHeader("Authorization") String auth,@RequestBody Claim c){
  var scope=api.scope(auth);
  privacy.checkPaths(scope.project(),List.of(c.path()));Api.check(c.id()!=null&&c.expires()!=null);
  int rows=db.update("insert into active_claims(id,repo,branch,path,owner,expires) values(?,?,?,?,?,?) on conflict(id) do update set expires=excluded.expires where active_claims.repo=excluded.repo and active_claims.branch=excluded.branch and active_claims.path=excluded.path and active_claims.owner=excluded.owner",c.id(),scope.repo(),Api.field(c.branch()),Api.path(c.path()),Api.field(c.owner()),Timestamp.from(c.expires()));
  Api.check(rows==1);return Map.of("id",c.id());
 }
 @PostMapping("/handoff-messages") Object message(@RequestHeader("Authorization") String auth,@RequestBody Message m){
  var scope=api.scope(auth);Api.check(m.id()!=null&&m.message()!=null&&m.message().length()<=2000);
  db.update("insert into handoff_messages(id,repo,branch,message) values(?,?,?,?) on conflict do nothing",m.id(),scope.repo(),Api.field(m.branch()),Knowledge.clean(m.message()));
  return Map.of("id",m.id());
 }
}
