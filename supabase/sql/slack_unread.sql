-- 2026-12-10: žinutės, perkeltos iš Slack (messages.ext), laikomos perskaitytomis – neįskaičiuojamos į neperskaitytų skaičių.
-- Tas pats chat_overview, tik unread skaičiuoja „x.ext is null“. Saugu paleisti pakartotinai.
create or replace function public.chat_overview()
returns table(id uuid, kind text, title text, last_message_at timestamptz, members uuid[], last_body text, last_sender uuid,
  last_attachments integer, unread integer, created_by uuid, last_att_kind text, topic text, is_private boolean, archived_at timestamptz)
language sql stable security definer set search_path to 'public' as $function$
  select c.id, c.kind, c.title, c.last_message_at,
    coalesce((select array_agg(m.user_id) from public.conversation_members m where m.conversation_id = c.id), '{}'),
    lm.body, lm.sender_id, coalesce(jsonb_array_length(lm.attachments), 0),
    (select count(*)::int from public.messages x where x.conversation_id = c.id and x.deleted_at is null and x.ext is null
       and (x.sender_id <> auth.uid() or x.guest_id is not null) and (x.parent_id is null or x.also_channel)
       and x.created_at > coalesce((select m.last_read_at from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid()), now() - interval '7 days')),
    c.created_by, lm.attachments -> 0 ->> 'type', c.topic, c.is_private, c.archived_at
  from public.conversations c
  left join lateral (select body, sender_id, attachments from public.messages x where x.conversation_id = c.id and x.deleted_at is null
    and (x.parent_id is null or x.also_channel) order by x.created_at desc limit 1) lm on true
  where public.is_conv_member(c.id) and (c.kind = 'general' or exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid()))
  order by (c.kind = 'general') desc, c.last_message_at desc
$function$;
select 'chat_overview' as k, (position('x.ext is null' in pg_get_functiondef('public.chat_overview'::regproc)) > 0)::text as v;
