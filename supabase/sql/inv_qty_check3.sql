-- Inventorizacija ↔ Įranga: trečia patikra (suvestinė) (tik skaito, nieko nekeičia).
-- 1) susietos eilutės, kur paskutinė užbaigta inventorizacija (skaičiavimas) ≠ eilutės kiekiui (Kiekis);
-- 2) nesusietos eilutės pagal skyrių ir ar Įrangoje yra daiktas tuo pačiu pavadinimu.
with last as (
  select distinct on (i.id) i.id, i.item_id, i.name, i.sheet, i.qty, s.date, s.counts->>i.id as cnt
    from public.stk_items i join public.stk_sessions s on s.sheet = i.sheet
   where not i.archived and i.parent_id is null and s.status <> 'draft' and coalesce(s.label,'') !~* 'veikian'
     and s.counts ? i.id and coalesce(s.counts->>i.id, '') <> ''
   order by i.id, s.date desc nulls last, s.sort desc
),
diff as (select * from last where item_id is not null and cnt ~ '^-?[0-9]+([.,][0-9]+)?$' and qty is not null
           and abs(replace(cnt, ',', '.')::numeric - qty) > 0.0005),
unl as (select sheet, name, qty from public.stk_items where item_id is null and not archived and parent_id is null)
select 'susietu eiluciu, kur skaiciavimas != kiekis' as k, count(*)::text as v from diff
union all (select 'Dpg ' || sheet || ' ' || coalesce(date::text,'be datos'), count(*)::text || ' eil.; po skaiciavimo kiekis keistas (log): ' || count(*) filter (where exists (select 1 from public.stk_log l where l.stk_id = diff.id and l.action in ('qty','add') and l.at::date >= coalesce(diff.date, '1900-01-01'))) from diff group by sheet, date order by sheet, date)
union all (select 'U ' || sheet, count(*)::text || ' eil. (be kiekio ' || count(*) filter (where qty is null) || ')' from unl group by sheet order by count(*) desc limit 40)
union all select 'nesusietos, bet Irangoje (custom) yra tas pats pavadinimas', count(*)::text
  from unl u where exists (select 1 from public.app_state a, jsonb_array_elements(a.data) e where a.key = 'customItems' and lower(trim(e->>'name')) = lower(trim(u.name)))
union all select 'nesusietos, bet Irangoje (override vardas) yra tas pats pavadinimas', count(*)::text
  from unl u where exists (select 1 from public.app_state a, jsonb_each(a.data) j where a.key = 'itemOverrides' and lower(trim(j.value->>'name')) = lower(trim(u.name)))
union all select 'sesijos is viso / juodrasciai', count(*)::text || ' / ' || count(*) filter (where status = 'draft') from public.stk_sessions;
