alter table projects add column ignored_paths text[] not null default '{}';
alter table memory_sources add column quote text not null default '';
alter table token_usage add column model text;
alter table token_usage add column input_tokens int;
alter table token_usage add column output_tokens int;
alter table token_usage add column cost_status text not null default 'KNOWN';
create table processing_jobs(
 id bigserial primary key,event uuid references events on delete cascade,repo uuid references repositories on delete cascade,
 kind text not null,model text not null,state text not null default 'PENDING',attempts int not null default 0,
 available timestamptz not null default now(),lease_until timestamptz,created timestamptz not null default now(),
 unique(event,kind,model)
);
create index job_ready on processing_jobs(state,available);

