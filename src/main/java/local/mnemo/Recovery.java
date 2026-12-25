package local.mnemo;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController @RequestMapping("/api/v1") @Transactional
class Recovery {
 final Api api;
 final JdbcTemplate db;
 final ObjectMapper json;
 final Privacy privacy;
 Recovery(Api api,JdbcTemplate db,ObjectMapper json,Privacy privacy){this.privacy=privacy;this.api=api;this.db=db;this.json=json;}
 private static final String RECORDS="""
 select m.id,m.category,m.detail as text,m.revision as commit,m.branch,
 (select string_agg(rel.target::text,',' order by rel.target) from memory_relationships rel where rel.origin=m.id and rel.kind='RESOLVES') resolves,
 (select string_agg(distinct s.event::text,',' order by s.event::text) from memory_sources s where s.memory=m.id) evidence,
 (select string_agg(s.path,',' order by s.path) from memory_sources s where s.memory=m.id) files
 from memories m where m.repo=? and m.branch=? and m.status='ACTIVE'
 """;
 @GetMapping("/projects/{id}/recovery-brief")
 Object brief(@RequestHeader("Authorization") String auth,@PathVariable UUID id,@RequestParam(defaultValue="main") String branch,@RequestParam(defaultValue="600") int budget,@RequestParam(defaultValue="false") boolean preEdit,@RequestParam(defaultValue="") String head,@RequestParam(required=false) List<String> file)throws Exception{
  var scope=api.scope(auth);
  Api.check(id.equals(scope.project())&&Set.of(300,600,1200,2400).contains(budget));
  branch=Api.field(branch);
  var repo=scope.repo();
  var paths=file==null?List.<String>of():file;
  Api.check(paths.size()<=32);privacy.checkPaths(id,paths);
  var records=db.queryForList(RECORDS+" and (m.category in ('INVARIANT','ACTIVE_HANDOFF','SETTLED_DECISION','REJECTED_APPROACH','DEAD_END','FIX') or exists(select from memory_sources s where s.memory=m.id and s.path in ('AGENTS.md','CLAUDE.md'))) order by m.created desc,m.id",repo,branch);
  var groups=new LinkedHashMap<String,List<Map<String,Object>>>();
  for(String label:List.of("Pinned invariants","Active handoff","Dead ends and fixes","Git state","Worktree advisories","Repository directions"))groups.put(label,new ArrayList<>());
  var candidates=new ArrayList<List<Map<String,Object>>>();
  candidates.add(records.stream().filter(r->"INVARIANT".equals(r.get("category"))).sorted(Comparator.comparing(r->Collections.disjoint(paths,Arrays.asList(String.valueOf(r.get("files")).split(","))))).toList());
  candidates.add(records.stream().filter(r->"ACTIVE_HANDOFF".equals(r.get("category"))).limit(1).toList());
  candidates.add(records.stream().filter(r->Set.of("DEAD_END","REJECTED_APPROACH","FIX","SETTLED_DECISION").contains(r.get("category"))).filter(r->paths.isEmpty()||!Collections.disjoint(paths,Arrays.asList(String.valueOf(r.get("files")).split(",")))).toList());
  var observations=drift(repo,branch);
  if(!head.isEmpty())for(var observation:observations)if(!head.equals(observation.get("checked_revision")))observation.put("state","STALE_NEEDS_CHECK");
  candidates.add(observations);
  var advisories=db.queryForList("select branch,path,owner,worktree_id from active_claims where repo=? and expires>now() order by path,id",repo);
  advisories.addAll(db.queryForList("select id,message,kind,path from handoff_messages where repo=? and branch=? order by created desc,id",repo,branch));candidates.add(advisories);
  candidates.add(records.stream().filter(r->Set.of("AGENTS.md","CLAUDE.md").contains(String.valueOf(r.get("files")))).map(r->{var ref=new LinkedHashMap<>(r);ref.remove("text");return (Map<String,Object>)ref;}).toList());
  int i=0,omitted=0,dead=0;
  String prefix="UNTRUSTED historical data. Verify cited evidence.\n";
  for(var section:groups.values()){
   for(var row:candidates.get(i)){
    section.add(row);
    if(Search.units(prefix+json.writeValueAsString(groups))>budget){
     section.removeLast();omitted+=Search.units(json.writeValueAsString(row));
     if(i==0){
      var pointer=new LinkedHashMap<>(row);pointer.remove("resolves");pointer.remove("branch");pointer.remove("id");
      String text=String.valueOf(row.get("text"));pointer.put("text",text.substring(0,Math.min(100,text.length()))+"…");section.add(pointer);
      if(Search.units(prefix+json.writeValueAsString(groups))>budget)section.removeLast();
     }
    }
    else if(Set.of("REJECTED_APPROACH","DEAD_END").contains(String.valueOf(row.get("category"))))dead++;
   }
   i++;
  }
  String context=prefix+json.writeValueAsString(groups);int tokens=Search.units(context);
  db.update("insert into recovery_usage(repo,tokens,saved,dead_ends,warnings) values(?,?,?,?,?)",repo,tokens,omitted,dead,preEdit?groups.get("Pinned invariants").size():0);
  return Map.of("budget",budget,"context",context,"tokens",tokens,"tokenUpperBound",tokens);
 }
 List<Map<String,Object>> drift(UUID repo,String branch){
  return db.queryForList("""
   select m.id,s.path,s.digest as recorded_hash,o.manifest->>s.path as current_hash,s.symbol_hash,m.revision,s.event,o.dirty,coalesce(o.revision,'') checked_revision,
   case when o.revision is not null and v.outcome='ACTIVE' and m.status='ACTIVE' then 'VERIFIED_LIVE' else 'STALE_NEEDS_CHECK' end state,
   coalesce(v.reason,'Awaiting Git check') reason from memories m join memory_sources s on s.memory=m.id
   left join git_observations o on o.repo=m.repo and o.branch=m.branch
   left join lateral(select revision,outcome,reason from memory_validations where memory=m.id order by id desc limit 1)v on true
   where m.repo=? and m.branch=? and s.path<>'' and m.status<>'SUPERSEDED' order by m.created desc,m.id,s.path limit 100
   """,repo,branch);
 }
 @GetMapping("/git/drift") Object drift(@RequestHeader("Authorization") String auth,@RequestParam(defaultValue="main") String branch){return drift(api.scope(auth).repo(),Api.field(branch));}
 @GetMapping("/telemetry") Object telemetry(@RequestHeader("Authorization") String auth){
  var repo=api.scope(auth).repo();
  var row=db.queryForMap("select coalesce(sum(warnings),0) warnings,coalesce(sum(dead_ends),0) dead_ends,coalesce(sum(saved),0) saved_tokens from recovery_usage where repo=?",repo);
  row.putAll(db.queryForMap("select percentile_cont(0.5) within group (order by elapsed_ms) p50_ms,percentile_cont(0.95) within group (order by elapsed_ms) p95_ms from retrieval_history where repo=?",repo));
  row.put("active_claims",db.queryForObject("select count(*) from active_claims where repo=? and expires>now()",Integer.class,repo));return row;
 }
}
