create table migration_records(repo uuid references repositories on delete cascade, kind text, source_key text, primary key(repo,kind,source_key));
