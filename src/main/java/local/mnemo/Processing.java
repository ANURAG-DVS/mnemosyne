package local.mnemo;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import java.util.*;
@Service
class Processing {
 final JdbcTemplate db;final Extractor provider;final Embeddings embeddings;final TransactionTemplate tx;final boolean auto;
 Processing(JdbcTemplate db,Extractor provider,Embeddings embeddings,PlatformTransactionManager manager,@Value("${MNEMOSYNE_AUTO_EXTRACT:false}") boolean auto){
 this.db=db;this.provider=provider;this.embeddings=embeddings;this.tx=new TransactionTemplate(manager);this.auto=auto;
 }
 long enqueue(UUID event,UUID repo){
  Api.check(provider.configured());
  Api.check(db.queryForObject("select count(*) from events where id=? and repo=?",Integer.class,event,repo)==1);
  return db.queryForObject("insert into processing_jobs(event,repo,kind,model) values(?,?,'EXTRACT',?) on conflict(event,kind,model) do update set model=excluded.model returning id",Long.class,event,repo,provider.model);
 }
 @Scheduled(fixedDelay=5000) public void tick(){
  if(!provider.configured())return;
  if(auto)db.update("""
  insert into processing_jobs(event,repo,kind,model)
  select e.id,e.repo,'EXTRACT',? from events e
  where e.kind not in ('PreToolUse','SessionStart','SessionEnd','Stop')
   and not exists(select from processing_jobs j where j.event=e.id and j.kind='EXTRACT' and j.model=?)
  order by e.received limit 10 on conflict do nothing
  """,provider.model,provider.model);
  var job=tx.execute(status->db.queryForList("""
  update processing_jobs set state='RUNNING',attempts=attempts+1,lease_until=now()+interval '2 minutes'
  where id=(select id from processing_jobs where model=? and
   ((state='PENDING' and available<=now()) or (state='RUNNING' and lease_until<now())) and attempts<5
   order by available,id for update skip locked limit 1)
  returning id,event,repo,attempts
  """,provider.model));
  if(job==null||job.isEmpty())return;
  var row=job.getFirst();long id=((Number)row.get("id")).longValue();
  UUID event=(UUID)row.get("event"),repo=(UUID)row.get("repo");
  boolean billed=false;
  try{
   String evidence=db.queryForObject("select payload from events where id=? and repo=?",String.class,event,repo);
   java.util.List<MemoryProvider.Claim> extracted=null;
   boolean inferred=false;
   try{
    var reply=provider.request(evidence);
    // Persist usage before validating output. Invalid responses still incur provider usage.
    db.update("insert into token_usage(repo,purpose,tokens,cost,model,input_tokens,output_tokens,cost_status) values(?,'extraction',?,?,?,?,?,?)",repo,
    reply.input()==null||reply.output()==null?null:reply.input()+reply.output(),reply.cost(),provider.model,reply.input(),reply.output(),reply.costStatus());
    billed=true;
    try{extracted=provider.validate(reply.content(),evidence);inferred=!extracted.isEmpty();}catch(Exception invalid){extracted=provider.fallback(evidence);}
   }catch(Exception modelFailure){
    // Local/model failures should not block memory capture: fall back to deterministic extraction.
    if(!billed)db.update("insert into token_usage(repo,purpose,model,cost_status) select ?,'extraction-attempt',?,'UNKNOWN' where exists(select from repositories where id=?)",repo,provider.model,repo);
    billed=true;
    extracted=provider.fallback(evidence);
   }
   if(extracted==null||extracted.isEmpty())extracted=provider.fallback(evidence);
   final String origin=inferred?provider.model:"deterministic-verbatim";
   final java.util.List<MemoryProvider.Claim> claims = extracted;
   tx.executeWithoutResult(status->{
    db.queryForList("select id from repositories where id=? for no key update",repo);
    var lease=db.queryForList("select state,attempts from processing_jobs where id=? for update",id);
    if(lease.isEmpty()||!lease.getFirst().get("state").equals("RUNNING")||!lease.getFirst().get("attempts").equals(row.get("attempts")))return;
    var events=db.queryForList("select branch,revision from events where id=? and repo=? for update",event,repo);
    if(events.isEmpty())return;
    String model=db.queryForObject("select embedding_model from repositories where id=?",String.class,repo);
    for(var claim:claims){
     UUID memory=UUID.randomUUID();
     db.update("insert into memories(id,repo,summary,detail,category,confidence,importance,branch,revision,extraction_model) values(?,?,?,?,?,?,.5,?,?,?)",memory,repo,claim.summary(),claim.detail(),claim.category().name(),claim.confidence(),events.getFirst().get("branch"),events.getFirst().get("revision"),origin);
     db.update("insert into memory_embeddings values(?,'concept-hash-v1',?::vector)",memory,Knowledge.vector(claim.detail()));
     if(!model.equals("concept-hash-v1"))db.update("insert into memory_embeddings values(?,?,?::vector)",memory,model,embeddings.encode(claim.detail(),model,repo));
     int copied=db.update("insert into memory_sources(memory,event,path,digest,quote) select ?,event,path,digest,? from memory_sources where event=? group by event,path,digest on conflict do nothing",memory,claim.quote(),event);
     if(copied==0)db.update("insert into memory_sources(memory,event,path,digest,quote) values(?,?,'','',?)",memory,event,claim.quote());
    }
    db.update("update processing_jobs set state='DONE',lease_until=null where id=?",id);
   });
  }catch(Exception ignored){
   if(!billed)db.update("insert into token_usage(repo,purpose,model,cost_status) select ?,'extraction-attempt',?,'UNKNOWN' where exists(select from repositories where id=?)",repo,provider.model,repo);
   // Final safety net: never drop extraction; persist a deterministic fallback claim.
   try{
    String evidence=db.queryForObject("select payload from events where id=? and repo=?",String.class,event,repo);
    final java.util.List<MemoryProvider.Claim> claims = provider.fallback(evidence);
    tx.executeWithoutResult(status->{
     db.queryForList("select id from repositories where id=? for no key update",repo);
     var lease=db.queryForList("select state,attempts from processing_jobs where id=? for update",id);
     if(lease.isEmpty()||!lease.getFirst().get("state").equals("RUNNING")||!lease.getFirst().get("attempts").equals(row.get("attempts")))return;
     var events=db.queryForList("select branch,revision from events where id=? and repo=? for update",event,repo);
     if(events.isEmpty())return;
     String model=db.queryForObject("select embedding_model from repositories where id=?",String.class,repo);
     for(var claim:claims){
      UUID memory=UUID.randomUUID();
      db.update("insert into memories(id,repo,summary,detail,category,confidence,importance,branch,revision,extraction_model) values(?,?,?,?,?,?,.5,?,?,?)",memory,repo,claim.summary(),claim.detail(),claim.category().name(),claim.confidence(),events.getFirst().get("branch"),events.getFirst().get("revision"),"deterministic-verbatim");
      db.update("insert into memory_embeddings values(?,'concept-hash-v1',?::vector)",memory,Knowledge.vector(claim.detail()));
      if(!model.equals("concept-hash-v1"))db.update("insert into memory_embeddings values(?,?,?::vector)",memory,model,embeddings.encode(claim.detail(),model,repo));
      int copied=db.update("insert into memory_sources(memory,event,path,digest,quote) select ?,event,path,digest,? from memory_sources where event=? group by event,path,digest on conflict do nothing",memory,claim.quote(),event);
      if(copied==0)db.update("insert into memory_sources(memory,event,path,digest,quote) values(?,?,'','',?)",memory,event,claim.quote());
     }
     db.update("update processing_jobs set state='DONE',lease_until=null where id=?",id);
    });
   }catch(Exception last){
    db.update("update processing_jobs set state=case when attempts>=5 then 'FAILED' else 'PENDING' end,available=now()+make_interval(secs=>least(300,power(2,attempts)::int)),lease_until=null where id=?",id);
   }
  }
 }
}
