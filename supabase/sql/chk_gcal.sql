-- read-only: did the meeting's notification step run (notified / slack fields), and errors around its creation
select 'mtg' k, title, scope, online::text, coalesce(notified::text,'(null)') notified, coalesce(gcal::text,'(null)') gcal, coalesce(conversation_id::text,'-') conv
 from meetings where title ilike 'TURO%' order by created_at desc limit 2;
select 'err' k, kind||' '||coalesce(node,'')||' '||coalesce(status::text,'')||' '||left(coalesce(msg,''),200) v, created_at::text at from app_errors
 where created_at between '2026-12-17 08:25' and '2026-12-17 09:30' order by created_at limit 20;
