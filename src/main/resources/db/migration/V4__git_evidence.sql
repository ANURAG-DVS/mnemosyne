create table git_snapshots(
 repo uuid references repositories on delete cascade,revision text,branch text,manifest jsonb not null,memories jsonb not null,
 created timestamptz not null default now(),primary key(repo,revision,branch)
);
create table memory_assertions(
 memory uuid primary key references memories on delete cascade,subject text not null,property text not null,value text not null
);
create index assertion_key on memory_assertions(subject,property);
create table memory_validations(
 id bigserial primary key,memory uuid references memories on delete cascade,revision text not null,
 outcome text not null,reason text not null,created timestamptz not null default now()
);

