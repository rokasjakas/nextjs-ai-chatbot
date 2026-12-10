-- Kiek atskirų vienetų atsirastų šviesos prietaisams (tik skaito). Grupė (Apšvietimas) žinoma tik programoje – čia apytiksliai: skyrius SVIESA.
with m as (select i.id, i.sheet, i.name, i.qty, (select count(*) from public.stk_items k where k.parent_id = i.id) as kids
             from public.stk_items i where not i.archived and i.parent_id is null and i.item_id is not null and i.qty >= 2 and i.qty = round(i.qty) and coalesce(i.extra->>'__group','') = '')
select 'eiluciu su qty>=2 (pagal skyriu)' as k, string_agg(sheet || ': ' || n, ', ') as v from (select sheet, count(*) n from m group by sheet) x
union all select 'SVIESA: be vienetu / su vienetais', count(*) filter (where kids = 0) || ' / ' || count(*) filter (where kids > 0) from m where sheet ilike '%svies%'
union all select 'SVIESA: nauju vienetu eiluciu butu', sum(greatest(0, qty - kids))::text from m where sheet ilike '%svies%'
union all select 'SVIESA: didziausias kiekis', max(qty)::text || ' (' || (array_agg(name order by qty desc))[1] || ')' from m where sheet ilike '%svies%';
