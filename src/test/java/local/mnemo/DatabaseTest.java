package local.mnemo;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.flywaydb.core.Flyway;
import java.sql.*;
import static org.junit.jupiter.api.Assertions.*;
class DatabaseTest {
 @Test void realVectorSchema() throws Exception {
 try(var pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg16").asCompatibleSubstituteFor("postgres"))){
 pg.start();
 Flyway.configure().dataSource(pg.getJdbcUrl(),pg.getUsername(),pg.getPassword()).load().migrate();
 try(var c=DriverManager.getConnection(pg.getJdbcUrl(),pg.getUsername(),pg.getPassword());var s=c.createStatement()){
 var r=s.executeQuery("select count(*) from information_schema.tables where table_schema='public'");
 r.next();assertTrue(r.getInt(1)>=15);
 var v=s.executeQuery("select '[1,0]'::vector <=> '[1,0]'::vector");v.next();assertEquals(0,v.getDouble(1));
 }
 }
 }
}
