alter table memories add column durability jsonb not null default '{}';
alter table memories add constraint durable_object check(jsonb_typeof(durability)='object');
