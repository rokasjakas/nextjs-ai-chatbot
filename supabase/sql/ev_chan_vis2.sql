-- read-only: December events without a channel (date, kind, status only)
select e.data->>'date' as d, coalesce(e.data->>'kind','event') as kind, coalesce(e.data->>'status','') as st, (coalesce(e.data->>'handoverId','')<>'') as ho
  from public.events e
 where (e.data->>'date') between '2026-12-01' and '2026-12-31' and coalesce(e.data->>'deletedAt','') = '' and coalesce(e.data->>'chatId','') = ''
 order by 1;
