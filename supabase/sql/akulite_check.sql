-- Patikrinimas (nieko nekeičia): kodėl BriteQ Akulite IP (Įrangos id 591) kiekis Įrangoje ir Inventorizacijoje skiriasi.
select 'row' as k, id || ' · ' || sheet || ' / ' || coalesce(section,'') || ' · ' || name || ' · qty=' || coalesce(qty::text,'null') || ' · item=' || coalesce(item_id,'-') || ' · arch=' || archived || ' · parent=' || coalesce(parent_id,'-') as v
  from public.stk_items where name ilike '%akulite%' or item_id = '591'
union all
select 'sess', s.sheet || ' · ' || coalesce(s.date::text,'') || ' · ' || coalesce(s.label,'') || ' · ' || s.status || ' · ' || i.id || '=' || coalesce(s.counts ->> i.id, '-')
  from public.stk_sessions s join public.stk_items i on i.sheet = s.sheet and (i.name ilike '%akulite%' or i.item_id = '591') where s.counts ? i.id
union all
select 'log', * from (select to_char(at,'YYYY-MM-DD HH24:MI') || ' · ' || action || ' · ' || coalesce(from_v,'') || '→' || coalesce(to_v,'') || ' · ' || coalesce(reason,'') || ' · ' || coalesce(by_name,'')
  from public.stk_log where name ilike '%akulite%' order by at desc limit 15) t
union all
select 'ovr', coalesce((data -> '591')::text, '-') from public.app_state where key = 'itemOverrides';
