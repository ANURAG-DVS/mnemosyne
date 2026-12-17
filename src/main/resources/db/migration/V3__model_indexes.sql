alter table repositories add column embedding_model text not null default 'concept-hash-v1';
alter table memory_embeddings drop constraint memory_embeddings_pkey;
alter table memory_embeddings add primary key(memory,model);
create index embedding_model on memory_embeddings(model,memory);

