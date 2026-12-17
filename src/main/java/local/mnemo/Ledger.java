package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import com.zaxxer.hikari.*;
import java.util.UUID;
@Service
class Ledger {
 final JdbcTemplate db;final TransactionTemplate tx;final HikariDataSource source;
 Ledger(@Value("${spring.datasource.url}") String url,@Value("${spring.datasource.username}") String username,@Value("${spring.datasource.password}") String password){
  var config=new HikariConfig();config.setJdbcUrl(url);config.setUsername(username);config.setPassword(password);
  config.setMaximumPoolSize(1);config.setMinimumIdle(0);config.setConnectionTimeout(3000);config.setPoolName("usage-ledger");
  source=new HikariDataSource(config);db=new JdbcTemplate(source);tx=new TransactionTemplate(new DataSourceTransactionManager(source));
 }
 void embedding(UUID repo,String model,Integer tokens,boolean local){
  if(repo==null)return;
  // A dedicated connection keeps failed-operation usage durable without exhausting the main pool.
  tx.executeWithoutResult(status->db.update("insert into token_usage(repo,purpose,tokens,input_tokens,output_tokens,cost,model,cost_status) values(?,'embedding',?,?,0,?,?,?)",repo,tokens,tokens,local?Integer.valueOf(0):null,model,local?"LOCAL_INFERENCE":"UNKNOWN"));
 }
 @jakarta.annotation.PreDestroy void close(){source.close();}
}

