package local.mnemo;
import org.junit.jupiter.api.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import com.sun.net.httpserver.HttpServer;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
@SpringBootTest
class ProcessingTest {
 static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg16").asCompatibleSubstituteFor("postgres"));
 static java.util.concurrent.ExecutorService executor;static volatile java.util.concurrent.CountDownLatch received,release;static final java.util.concurrent.atomic.AtomicBoolean delayNext=new java.util.concurrent.atomic.AtomicBoolean();
 static HttpServer server;static volatile String quote="Uses postgres";
 @DynamicPropertySource static void settings(DynamicPropertyRegistry registry)throws Exception{
  pg.start();server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
  server.createContext("/chat",e->{
   e.getRequestBody().readAllBytes();
   if(delayNext.compareAndSet(true,false)){received.countDown();try{release.await(5,java.util.concurrent.TimeUnit.SECONDS);}catch(InterruptedException ex){Thread.currentThread().interrupt();}}
   var json=new ObjectMapper();String claims=json.writeValueAsString(Map.of("claims",List.of(Map.of("summary","Uses postgres","detail","Uses postgres","category","FACT","confidence",1,"quote",quote))));
   byte[] body=json.writeValueAsBytes(Map.of("choices",List.of(Map.of("message",Map.of("content",claims))),"usage",Map.of("prompt_tokens",100,"completion_tokens",50)));
   e.sendResponseHeaders(200,body.length);e.getResponseBody().write(body);e.close();
  });executor=java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();server.setExecutor(executor);server.start();
  registry.add("spring.datasource.url",pg::getJdbcUrl);registry.add("spring.datasource.username",pg::getUsername);registry.add("spring.datasource.password",pg::getPassword);
  registry.add("mnemo.key",()->"a".repeat(64));registry.add("MNEMOSYNE_AI_URL",()->"http://127.0.0.1:"+server.getAddress().getPort()+"/chat");
  registry.add("MNEMOSYNE_AI_MODEL",()->"fixture");registry.add("MNEMOSYNE_INPUT_USD_PER_MILLION",()->2);registry.add("MNEMOSYNE_OUTPUT_USD_PER_MILLION",()->4);
 }
 @Autowired Processing processing;@Autowired JdbcTemplate db;
 UUID[] event(){
  UUID project=UUID.randomUUID(),repo=UUID.randomUUID(),event=UUID.randomUUID();
  db.update("insert into projects(id,name,token) values(?,'processing',?)",project,UUID.randomUUID().toString());
  db.update("insert into repositories(id,project_id) values(?,?)",repo,project);
  db.update("insert into sessions(repo,sid,agent) values(?,'s','generic')",repo);
  db.update("insert into events(id,repo,sid,occurred,kind,branch,revision,payload,hash) values(?,?,'s',now(),'result','main','abc','Uses postgres',?)",event,repo,UUID.randomUUID().toString());
  return new UUID[]{repo,event};
 }
 @Test void durableJobsAreIdempotentAndUsageIsAccounted(){
  quote="Uses postgres";var ids=event();long job=processing.enqueue(ids[1],ids[0]);assertEquals(job,processing.enqueue(ids[1],ids[0]));
  processing.tick();
  assertEquals("DONE",db.queryForObject("select state from processing_jobs where id=?",String.class,job));
  var row=db.queryForMap("select confidence,verified from memories where repo=?",ids[0]);
  assertEquals(.8,((Number)row.get("confidence")).doubleValue(),.0001);assertNull(row.get("verified"));
  assertEquals("Uses postgres",db.queryForObject("select quote from memory_sources where event=?",String.class,ids[1]));
  assertEquals(.0004,db.queryForObject("select sum(cost) from token_usage where repo=?",Double.class,ids[0]),.00000001);
  processing.tick();assertEquals(1,db.queryForObject("select count(*) from memories where repo=?",Integer.class,ids[0]));
 }
 @Test void invalidClaimsStillRecordUsageAndRetryBoundedly(){
  // Invalid model output is not trusted, but the job must not drop the memory: a deterministic fallback is stored.
  quote="unsupported quote";var ids=event();long job=processing.enqueue(ids[1],ids[0]);processing.tick();
  assertEquals("DONE",db.queryForObject("select state from processing_jobs where id=?",String.class,job));
  assertEquals(1,db.queryForObject("select count(*) from token_usage where repo=?",Integer.class,ids[0]));
  assertEquals(1,db.queryForObject("select count(*) from memories where repo=?",Integer.class,ids[0]));
  assertEquals("Uses postgres",db.queryForObject("select quote from memory_sources where event=?",String.class,ids[1]));
 }
 @Autowired org.springframework.transaction.PlatformTransactionManager manager;
 @Autowired Embeddings embeddings;
 @Test void automaticSchedulingProcessesNewObservableEvents(){
  quote="Uses postgres";var ids=event();
  var automatic=new Processing(db,processing.provider,embeddings,manager,true);
  automatic.tick();
  assertEquals("DONE",db.queryForObject("select state from processing_jobs where event=?",String.class,ids[1]));
 }
 @Test void reclaimedLeaseFencesAStaleWorker()throws Exception{
  quote="Uses postgres";received=new java.util.concurrent.CountDownLatch(1);release=new java.util.concurrent.CountDownLatch(1);delayNext.set(true);
  var ids=event();long job=processing.enqueue(ids[1],ids[0]);
  Thread first=Thread.startVirtualThread(()->processing.tick());
  try{
   assertTrue(received.await(5,java.util.concurrent.TimeUnit.SECONDS));
   db.update("update processing_jobs set lease_until=now()-interval '1 minute' where id=?",job);
   processing.tick();release.countDown();first.join(5000);assertFalse(first.isAlive());
   assertEquals(1,db.queryForObject("select count(*) from memories where repo=?",Integer.class,ids[0]));
   assertEquals(2,db.queryForObject("select count(*) from token_usage where repo=?",Integer.class,ids[0]));
  }finally{release.countDown();}
 }
 @Autowired Lifecycle lifecycle;
 @Test void sourceRetentionAlsoDeletesRecentDerivedClaims(){
  quote="Uses postgres";var ids=event();processing.enqueue(ids[1],ids[0]);processing.tick();
  db.update("update projects set retention=1 where id=(select project_id from repositories where id=?)",ids[0]);
  db.update("update events set received=now()-interval '2 days' where id=?",ids[1]);
  db.update("update token_usage set created=now()-interval '2 days' where repo=?",ids[0]);
  lifecycle.expire();
  assertEquals(0,db.queryForObject("select count(*) from memories where repo=?",Integer.class,ids[0]));
  assertEquals(0,db.queryForObject("select count(*) from events where repo=?",Integer.class,ids[0]));
  assertEquals(0,db.queryForObject("select count(*) from token_usage where repo=?",Integer.class,ids[0]));
 }
 @AfterAll static void stop(){server.stop(0);executor.close();pg.stop();}
}
