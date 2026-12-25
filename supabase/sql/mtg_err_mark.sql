-- one meeting („TURO MEETAS“ 2026-12-22, online, private): keep the Google error found on 2026-12-17 so its card shows it
update meetings set gcal = gcal || jsonb_build_object('err', 'Google Calendar API has not been used in project 185989062328 before or it is disabled.', 'err_at', now())
 where title = 'TURO MEETAS' and meet_date = '2026-12-22' and coalesce(gcal->>'id','') = '';
select 'marked' k, count(*)::text from meetings where gcal ? 'err';
