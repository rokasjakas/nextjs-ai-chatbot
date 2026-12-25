-- read-only: the newest app errors (no names / emails)
select to_char(created_at at time zone 'Europe/Vilnius','MM-DD HH24:MI') t, ver, tab, kind, count, left(coalesce(msg,''),140) msg, left(coalesce(detail,''),160) det, case when ua ilike '%android%' then 'android' when ua ilike '%iphone%' then 'iphone' else 'other' end dev
from app_errors where created_at > now() - interval '3 days' and kind='js' order by created_at desc limit 40;
