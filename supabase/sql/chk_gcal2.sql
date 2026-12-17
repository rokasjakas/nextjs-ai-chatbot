-- diagnostic: why the Google Calendar event is not made. A TEMPORARY test meeting with NO attendees and NO e-mails
-- (nobody is invited or e-mailed) is synced, the answer read, then the event cancelled and the row deleted.
-- Also: the Slack state of the two „TURO MEETAS“ meetings (why nothing in the common channel).
select 'slack' k, title, scope, slack::text from meetings where title ilike 'TURO%' order by created_at desc limit 2;
create temp table _t as
  insert into meetings (title, meet_date, start_time, attendees, emails, created_by, online, description)
  select 'TEST – ištrinti (diagnostika)', current_date + 30, '10:00', '{}', '{}', created_by, true, ''
    from meetings where title ilike 'TURO%' order by created_at desc limit 1
  returning id;
create temp table _r(k text, id bigint);
insert into _r select 'new', net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/meet',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := jsonb_build_object('action','gcal','meeting_id',(select id from _t),'mode','new'),
  timeout_milliseconds := 30000);
select pg_sleep(15);
select 'new' k, status_code::text, left(coalesce(content,''),700) body, coalesce(error_msg,'') err from net._http_response where id = (select id from _r where k='new');
select 'gcal' k, gcal::text from meetings where id = (select id from _t);
insert into _r select 'cancel', net.http_post(
  url := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/meet',
  headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
    (select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') from cron.job where jobname = 'vehicle-reminders-daily')),
  body := jsonb_build_object('action','gcal','meeting_id',(select id from _t),'mode','cancel'),
  timeout_milliseconds := 30000);
select pg_sleep(10);
select 'cancel' k, status_code::text, left(coalesce(content,''),300) body from net._http_response where id = (select id from _r where k='cancel');
delete from meetings where id = (select id from _t);
select 'left' k, count(*)::text from meetings where title like 'TEST – ištrinti%';
