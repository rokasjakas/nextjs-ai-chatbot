-- 2026-12-10, vartotojo prašymu: iš Slack perkelti bendri kanalai – visi programos nariai (galintys naudotis chatu)
with ch as (
  select id from public.conversations
   where kind = 'channel' and archived_at is null
     and title in ('random','welcome','gėdos-lenta','bonus-sistema-q-and-a','dingę-daiktai','nuoma','žmonių-bookinimas','remontas-gedimai')
), ins as (
  insert into public.conversation_members (conversation_id, user_id)
  select ch.id, p.id from ch cross join public.profiles p where public.user_can_chat(p.id)
  on conflict do nothing returning 1
)
select 'added' as k, count(*)::text as n from ins;
select c.title, (select count(*) from public.conversation_members m where m.conversation_id = c.id) as members,
       (select count(*) from public.conversation_members m join public.profiles p on p.id = m.user_id where m.conversation_id = c.id and p.level = 'super') as super_in
  from public.conversations c
 where c.kind = 'channel' and c.archived_at is null
   and c.title in ('random','welcome','gėdos-lenta','bonus-sistema-q-and-a','dingę-daiktai','nuoma','žmonių-bookinimas','remontas-gedimai')
 order by 1;
