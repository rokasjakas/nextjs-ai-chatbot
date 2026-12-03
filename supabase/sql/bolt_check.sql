-- read-only: Bolt reports (no names) – file kind, where kept, trips and sums
select r.month, r.file_type, case when r.file_path like 'db:%' then 'db' when r.file_path is null then 'nėra' else 'storage' end as kur,
       right(r.file_name, 5) as ext, r.trips, (select count(*) from public.bolt_trips t where t.report_id = r.id) as eil,
       (select sum(amount) from public.bolt_trips t where t.report_id = r.id) as suma,
       (select string_agg(distinct coalesce(vehicle_cat,'-'), ',') from public.bolt_trips t where t.report_id = r.id) as kat
from public.bolt_reports r order by r.month;
select amount, count(*) from public.bolt_trips group by amount order by count(*) desc limit 15;
