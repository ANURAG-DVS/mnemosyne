alter table events add column worktree_id text, add column agent_id text;
alter table active_claims add column worktree_id text not null default '';
alter table handoff_messages add column kind text not null default 'REDIRECT', add column path text not null default '';
create index advisory_file on active_claims(repo,path,expires);
create index handoff_file on handoff_messages(repo,path,created desc);
