-- Gravity pole: inventorizacijos eilutės, inventorizacijos, Įrangos kiekis, istorija (tik skaito, nieko nekeičia).
with r as (select * from public.stk_items where name ilike '%gravity%' or name ilike '%pole%'),
ids as (select distinct item_id from r where item_id is not null)
select 'eil ' || id as k, sheet || ' / ' || section || ' · ' || name || ' · qty=' || coalesce(qty::text,'null') || ' · item=' || coalesce(item_id,'-') || ' · arch=' || archived || ' · parent=' || coalesce(parent_id,'-') as v from r
union all select 'sess ' || s.sheet || ' ' || coalesce(s.date::text,'?') || ' ' || s.status || ' ' || s.label, string_agg(r.name || '=' || (s.counts->>r.id), ', ')
  from public.stk_sessions s join r on s.sheet = r.sheet and s.counts ? r.id group by s.sheet, s.date, s.status, s.label, s.sort
union all select 'iranga ov ' || ids.item_id, coalesce((a.data->ids.item_id)::text, '-') from ids, public.app_state a where a.key = 'itemOverrides'
union all select 'iranga cu ' || ids.item_id, coalesce((select e::text from jsonb_array_elements(a.data) e where e->>'id' = ids.item_id), '-') from ids, public.app_state a where a.key = 'customItems'
union all (select 'log ' || to_char(at, 'MM-DD HH24:MI'), action || ' · ' || coalesce(sheet,'') || ' · ' || name || ': ' || coalesce(from_v,'') || '→' || coalesce(to_v,'') || ' (' || coalesce(reason,'') || ') ' || coalesce(by_name,'')
  from public.stk_log where (name ilike '%gravity%' or name ilike '%pole%') order by at desc limit 40)
union all select 'sync_once', coalesce(max(to_char(at,'MM-DD HH24:MI') || ' ' || to_v), 'NEPALEISTAS') from public.stk_log where action = 'inv_sync_once';
