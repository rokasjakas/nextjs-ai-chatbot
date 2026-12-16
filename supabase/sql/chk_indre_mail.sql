-- read-only: is Indre's sending mailbox connected, and her recent mail errors (no addresses printed)
select 'account_by_email' k, count(*)::text v, max(updated_at)::text at from mail_accounts where lower(email) like 'indre@%';
select 'account_by_user' k, count(*)::text v, max(m.updated_at)::text at from auth.users u join mail_accounts m on m.user_id=u.id where lower(u.email) like 'indre@%';
select 'auth_user' k, count(*)::text v, max(last_sign_in_at)::text at from auth.users where lower(email) like 'indre@%';
select 'err' k, kind||' '||coalesce(node,'')||' '||coalesce(status::text,'')||' '||left(coalesce(msg,''),140)||' x'||count v, created_at::text at
 from app_errors e where created_at > now() - interval '5 days'
 and (e.user_id in (select id from auth.users where lower(email) like 'indre@%') or msg ilike '%pašt%' or node ilike '%mail%')
 order by created_at desc limit 15;
