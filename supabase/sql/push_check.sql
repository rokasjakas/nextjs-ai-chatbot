-- read-only: what the chat pushes of today answered (counts only)
select left(content::text, 200) as body, created from net._http_response
where created > now() - interval '8 hours' and content::text like '%mentioned%' order by created desc limit 20;
select count(*) as ios_app_devices from public.ios_devices;
