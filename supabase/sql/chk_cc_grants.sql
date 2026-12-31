-- read-only: privileges on contact_calls (table + columns), its policies and triggers
select 'tbl' k, grantee, string_agg(privilege_type, ',' order by privilege_type) p from information_schema.role_table_grants where table_name='contact_calls' group by grantee;
select 'col' k, grantee, column_name, string_agg(privilege_type, ',') p from information_schema.column_privileges where table_name='contact_calls' and grantee in ('authenticated','anon') group by grantee, column_name order by column_name limit 40;
select 'pol' k, policyname, cmd, roles::text, left(coalesce(qual,''),120) q, left(coalesce(with_check,''),120) w from pg_policies where tablename='contact_calls';
select 'trg' k, tgname, pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid where c.relname='contact_calls' and not tgisinternal;
select 'err' k, created_at::text, left(message,120) from app_errors where message ilike '%contact_calls%' order by created_at desc limit 5;
