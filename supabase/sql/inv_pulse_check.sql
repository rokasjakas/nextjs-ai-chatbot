-- PulseBar ir Gravity: skaičiavimai ir žurnalas (tik skaito).
with r as (select * from public.stk_items where item_id in ('2596','636') and not archived)
select 's ' || s.sheet || ' ' || coalesce(s.date::text,'?') || ' ' || s.status as k, string_agg(r.name || '=' || coalesce(s.counts->>r.id,'·'), ', ') as v
  from public.stk_sessions s join r on r.sheet = s.sheet where s.date > '2025-06-01' or s.status = 'draft' group by s.sheet, s.date, s.status, s.sort
union all (select 'log ' || to_char(at,'MM-DD HH24:MI'), action || ' ' || name || ': ' || coalesce(from_v,'') || '→' || coalesce(to_v,'') || ' (' || left(coalesce(reason,''),60) || ')'
  from public.stk_log where (name ilike '%pulse%' or name ilike '%gravity pole%') and at > now() - interval '30 days' order by at desc limit 30)
union all select 'ov', coalesce((select (data->'2596')::text from public.app_state where key='itemOverrides'),'-') || ' / ' || coalesce((select (data->'636')::text from public.app_state where key='itemOverrides'),'-');
