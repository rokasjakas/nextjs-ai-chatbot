-- read-only: is the October Bolt file in the storage (bucket bolt-files)?
select r.month, length(r.file_path) as path_len, (select count(*) from storage.objects o where o.bucket_id = 'bolt-files' and o.name = r.file_path) as yra,
       (select count(*) from storage.objects o where o.bucket_id = 'bolt-files') as bucket_viso
from public.bolt_reports r order by r.month;
