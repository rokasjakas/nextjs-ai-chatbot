-- the user's wish (2026-12-17): „TURO MEETAS“ (private) gets its own private app chat channel with the invited members
-- and the meeting message (what v930 does for new meetings); once – skipped when it already has one
do $$
declare m record; cid uuid; nm text; tags text; whn text; body text; msg uuid;
  mon text[] := array['sausio','vasario','kovo','balandžio','gegužės','birželio','liepos','rugpjūčio','rugsėjo','spalio','lapkričio','gruodžio'];
  wd text[] := array['sekmadienis','pirmadienis','antradienis','trečiadienis','ketvirtadienis','penktadienis','šeštadienis'];
begin
  select * into m from public.meetings where title = 'TURO MEETAS' and meet_date = '2026-12-22' limit 1;
  if m.id is null then raise notice 'no meeting'; return; end if;
  if coalesce(m.notified->>'chatCh','') <> '' then raise notice 'already has a channel'; return; end if;
  nm := 'meet-12-22-turo-meetas';
  while exists (select 1 from public.conversations where kind in ('channel','group') and lower(title) = nm and archived_at is null) loop nm := nm || '-2'; end loop;
  whn := extract(year from m.meet_date)::int || ' m. ' || mon[extract(month from m.meet_date)::int] || ' ' || extract(day from m.meet_date)::int || ' d., '
      || wd[extract(dow from m.meet_date)::int + 1] || ' · '
      || coalesce(to_char(m.start_time, 'HH24:MI') || coalesce('–' || to_char(m.end_time, 'HH24:MI'), ''), 'visą dieną');
  insert into public.conversations (kind, title, topic, is_private, created_by)
  values ('channel', nm, m.title || ' · ' || whn, true, m.created_by) returning id into cid;
  insert into public.conversation_members (conversation_id, user_id)
  select cid, u from unnest(array_prepend(m.created_by, m.attendees)) u where public.user_can_chat(u) on conflict do nothing;
  select string_agg('<@' || u || '>', ' ') into tags from (select distinct u from unnest(m.attendees) u where u <> m.created_by) x;
  body := '📅 Susitikimas: ' || m.title || E'\n🕒 ' || whn || coalesce(nullif(' · 📍 ' || nullif(m.location,''), ''), '') || case when m.online then ' · 💻 online' else '' end
       || coalesce(E'\n📝 ' || nullif(m.description,''), '') || coalesce(E'\n💻 Google Meet: ' || nullif(m.gcal->>'meet',''), '') || coalesce(E'\n👥 ' || tags, '');
  insert into public.messages (conversation_id, sender_id, body) values (cid, m.created_by, body) returning id into msg;
  update public.meetings set notified = coalesce(notified,'{}'::jsonb) || jsonb_build_object('chat', msg, 'chatCh', cid) where id = m.id;
  raise notice 'kanalas #% · narių %', nm, (select count(*) from public.conversation_members where conversation_id = cid);
end $$;
select 'ok' k, (notified->>'chatCh') is not null has_ch from public.meetings where title = 'TURO MEETAS' and meet_date = '2026-12-22';
