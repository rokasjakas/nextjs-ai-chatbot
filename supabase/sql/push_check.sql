-- read-only: the recipients of today's direct messages – do they have a device for push, and their switches (no names)
select m.created_at, left(md5(cm.user_id::text), 6) as who, p.role, p.level,
       (select count(*) from public.push_subscriptions s where s.user_id = cm.user_id) as web_subs,
       coalesce(p.notify_prefs->>'enabled', '-') as enabled, coalesce(p.notify_prefs->>'direct', '-') as direct,
       coalesce(p.notify_prefs->'presence'->>'st', '-') as presence, coalesce(p.notify_prefs->'quiet'->>'on', '-') as quiet,
       (p.notify_prefs->'muted') ? m.conversation_id::text as muted
from public.messages m
join public.conversations c on c.id = m.conversation_id and c.kind = 'direct'
join public.conversation_members cm on cm.conversation_id = m.conversation_id and cm.user_id <> m.sender_id
join public.profiles p on p.id = cm.user_id
where m.created_at > now() - interval '24 hours' and m.ext is null
order by m.created_at desc limit 20;
select left(md5(user_id::text), 6) as who, left(coalesce(user_agent,''), 60) as ua, created_at from public.push_subscriptions;
