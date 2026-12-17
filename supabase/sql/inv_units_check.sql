-- SVIESA eilutės su kiekiu >= 2 be vienetų: skyrius, pavadinimas, kiekis (tik skaito).
select section as k, string_agg(name || '=' || qty, ' | ' order by sort) as v
  from public.stk_items i where sheet ilike '%svies%' and not archived and parent_id is null and item_id is not null and qty >= 2 and coalesce(extra->>'__group','') = ''
   and not exists (select 1 from public.stk_items k where k.parent_id = i.id)
 group by section order by section;
