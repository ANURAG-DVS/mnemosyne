package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.util.AntPathMatcher;
import java.util.*;
@Service
class Privacy {
 final JdbcTemplate db;
 Privacy(JdbcTemplate db){this.db=db;}
 void checkPaths(UUID project,Collection<String> paths){
  var rules=db.query("select unnest(ignored_paths) from projects where id=?",(rs,i)->rs.getString(1),project);
  for(String path:paths){Api.path(path);for(String rule:rules)Api.check(!new AntPathMatcher().match(rule,path));}
 }
}
