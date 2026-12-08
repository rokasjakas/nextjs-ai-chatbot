-- Įrangos daiktai, susieti su eilutėmis keliuose skyriuose (tik skaito).
with r as (select i.*, (select max(s.date) from public.stk_sessions s where s.sheet = i.sheet and s.status <> 'draft' and coalesce(s.counts->>i.id,'') <> '') as last
             from public.stk_items i where item_id is not null and not archived and parent_id is null),
m as (select item_id from r group by item_id having count(distinct sheet) > 1)
select 'kiek daiktu' as k, count(*)::text as v from m
union all (select 'M ' || r.item_id, string_agg(r.sheet || ': ' || r.name || '=' || coalesce(r.qty::text,'null') || ' (' || coalesce(r.last::text,'?') || ')', ' | ' order by r.last desc nulls last)
  from r join m using (item_id) group by r.item_id order by 1 limit 120)
union all (select 'P ' || sheet, name || ' qty=' || coalesce(qty::text,'null') || ' item=' || coalesce(item_id,'-') || ' last=' || coalesce(last::text,'?') from r where name ilike '%pulse%');
