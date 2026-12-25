alter table memory_sources add column symbol_hash text not null default '';
create table active_claims(id uuid primary key,repo uuid not null references repositories on delete cascade,branch text not null,path text not null,owner text not null,expires timestamptz not null);
create table handoff_messages(id uuid primary key,repo uuid not null references repositories on delete cascade,branch text not null,message text not null,created timestamptz default now());
create index live_claims on active_claims(repo,expires);
create index recent_messages on handoff_messages(repo,branch,created desc);
create index pinned_memories on memories(repo,branch,category,created desc) where status='ACTIVE';
create table recovery_usage(repo uuid references repositories on delete cascade,created timestamptz default now(),tokens int not null,saved int not null,dead_ends int not null,warnings int not null);
create index recovery_usage_repo on recovery_usage(repo);
