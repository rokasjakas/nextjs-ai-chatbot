-- Inventorizacija: skyriai (tik skaito). Kiek eilučių kiekviename, kiek susietų, ar pavadinimai kartojasi tarp skyrių.
with a as (select sheet, lower(trim(name)) as n, item_id, qty from public.stk_items where not archived and parent_id is null)
select 'S ' || sheet as k, count(*)::text || ' eil., susieta ' || count(item_id) || ', sesiju ' || (select count(*) from public.stk_sessions s where s.sheet = a.sheet) as v from a group by sheet
union all select 'stk_sheets ' || name, coalesce(to_jsonb(t) - 'name' - 'id' - 'created_at' - 'updated_at', '{}')::text from public.stk_sheets t
union all (select 'Dup ' || x.sheet || ' & ' || y.sheet, count(*)::text from a x join a y on x.n = y.n and x.sheet < y.sheet group by x.sheet, y.sheet order by count(*) desc limit 20)
union all select 'nesusietu pavadinimai kartojasi skyriuje', count(*)::text from (select sheet, n from a where item_id is null group by sheet, n having count(*) > 1) z
union all select 'nolink pazymetos', count(*)::text from public.stk_items where item_id is null and not archived and parent_id is null and (extra->>'__nolink') is not null;
