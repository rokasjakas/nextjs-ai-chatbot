-- Bookingas: saving a day's mark failed („permission denied for table contact_calls“) – the members may update only some
-- columns of contact_calls, and the columns added by people7.sql (work_time, mail_note) were not among them
grant update (work_time, mail_note) on public.contact_calls to authenticated;
select 'col' k, column_name, string_agg(privilege_type, ',' order by privilege_type) p from information_schema.column_privileges
 where table_name = 'contact_calls' and grantee = 'authenticated' and privilege_type = 'UPDATE' group by column_name order by column_name;
