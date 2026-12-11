-- read-only: did the chat messages of the last 24 h get their push? (no names, no texts)
select date_trunc('hour', m.created_at) as hour, c.kind,
       count(*) as msgs, count(mp.message_id) as claimed,
       round(avg(extract(epoch from (mp.at - m.created_at)))::numeric, 1) as avg_delay_s
from public.messages m
join public.conversations c on c.id = m.conversation_id
left join public.message_push mp on mp.message_id = m.id
where m.created_at > now() - interval '24 hours' and m.ext is null
group by 1, 2 order by 1 desc, 2 limit 40;

select status_code, count(*), min(created) as first, max(created) as last, left(max(coalesce(error_msg,'')), 120) as err
from net._http_response where created > now() - interval '6 hours' group by 1 order by 2 desc;

select left(content::text, 300) as body, created from net._http_response
where created > now() - interval '6 hours' and content::text like '%sent%' order by created desc limit 15;

select count(*) as subs, count(distinct user_id) as users,
       sum(case when user_agent ilike '%android%' then 1 else 0 end) as android,
       sum(case when user_agent ilike '%iphone%' or user_agent ilike '%ipad%' then 1 else 0 end) as ios
from public.push_subscriptions;
