-- ============================================================
-- Chato kanalų tvarkymas (v879):
--  * chat_channel_manage(cid, action, value) – Office ir Admin lygiai (dešinys pelės mygtukas ant kanalo):
--    archive / unarchive / delete / rename / lock (užrakinti = privatus) / unlock (atrakinti = viešas)
--    Renginio kanalui: pervadinus – renginyje chatManual (programa nebepervadina pagal datą / pavadinimą),
--    atarchyvavus – chatKeep (automatinis archyvavimas jo nebeliečia), ištrynus – chatId nuimamas, autoChat = false.
--  * chat_archive_past_events() – kasdien 03:17 (cron „chat-archive-events“) archyvuoja renginių kanalus,
--    praėjus 7 dienoms po renginio (dateEnd arba date).
-- Saugu paleisti pakartotinai.
-- ============================================================

create or replace function public.chat_chan_manager() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin','office'), false)
$$;
grant execute on function public.chat_chan_manager() to authenticated;

create or replace function public.chat_channel_manage(cid uuid, p_action text, p_value text default null)
  returns text language plpgsql security definer set search_path = public as $$
declare c public.conversations; nm text;
begin
  if not public.chat_chan_manager() then raise exception 'Kanalus tvarkyti gali tik Office ir Admin lygiai.'; end if;
  select * into c from public.conversations where id = cid;
  if c.id is null then raise exception 'Kanalas nerastas.'; end if;
  if c.kind not in ('channel','group') then raise exception 'Šio pokalbio taip tvarkyti negalima.'; end if;

  if p_action = 'archive' then
    update public.conversations set archived_at = now() where id = cid;
  elsif p_action = 'unarchive' then
    update public.conversations set archived_at = null where id = cid;
    update public.events set data = data || '{"chatKeep":true}'::jsonb, updated_at = now() where data->>'chatId' = cid::text;
  elsif p_action = 'lock' then
    update public.conversations set is_private = true where id = cid;
  elsif p_action = 'unlock' then
    update public.conversations set is_private = false where id = cid;
  elsif p_action = 'rename' then
    nm := trim(both '-' from regexp_replace(lower(trim(coalesce(p_value,''))), '[^[:alnum:]]+', '-', 'g'));
    nm := left(nm, 60);
    if nm = '' then raise exception 'Įrašyk kanalo pavadinimą.'; end if;
    if exists (select 1 from public.conversations where id <> cid and kind in ('channel','group') and lower(title) = nm and archived_at is null) then
      raise exception 'Kanalas „%“ jau yra.', nm;
    end if;
    update public.conversations set title = nm where id = cid;
    update public.events set data = data || jsonb_build_object('chatName', nm, 'chatSlug', nm, 'chatManual', true), updated_at = now()
     where data->>'chatId' = cid::text;
    return nm;
  elsif p_action = 'delete' then
    update public.events set data = (data - 'chatId' - 'chatName' - 'chatSlug' - 'chatMembers' - 'chatManual' - 'chatKeep') || '{"autoChat":false}'::jsonb, updated_at = now()
     where data->>'chatId' = cid::text;
    delete from public.conversations where id = cid;
  else
    raise exception 'Nežinomas veiksmas: %', p_action;
  end if;
  return 'ok';
end $$;
grant execute on function public.chat_channel_manage(uuid, text, text) to authenticated;

-- renginių kanalai: archyvuojami praėjus p_days dienoms po renginio (kas nors atarchyvavęs ranka – chatKeep – neliečiamas)
create or replace function public.chat_archive_past_events(p_days int default 7) returns int
  language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.conversations c set archived_at = now()
    from public.events e
   where c.id::text = e.data->>'chatId' and c.kind = 'channel' and c.archived_at is null
     and coalesce(e.data->>'chatKeep','') <> 'true'
     and coalesce(nullif(e.data->>'dateEnd',''), nullif(e.data->>'date',''))::date < current_date - p_days;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.chat_archive_past_events(int) from public, anon, authenticated;
grant execute on function public.chat_archive_past_events(int) to service_role;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'chat-archive-events';
    perform cron.schedule('chat-archive-events', '17 1 * * *', 'select public.chat_archive_past_events(7)');
  end if;
end $$;

select 'cron' as k, (select count(*) from cron.job where jobname = 'chat-archive-events')::text as n;
