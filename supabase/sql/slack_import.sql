-- 2026-12-10, vartotojo prašymu: Slack istorija (žinutės + failai) → programos chatas (.github/workflows/slack-import.yml).
-- * messages.ext – iš kur žinutė: {"src":"slack","ts":"…","uid":"U…","user":"Vardas","m":true|false} (m = autorius rastas tarp narių)
-- * unikalus (kanalas, Slack ts) – importą galima kartoti / tęsti, žinutės nesidubliuoja
-- * kai sesijoje nustatyta es.import = '1' (tik importas), trigeriai nesiunčia pranešimų, nekopijuoja į Slack
--   ir nekeičia kanalo „paskutinės žinutės“ laiko (importas jį sutvarko pats)
-- Saugu paleisti pakartotinai. Nieko netrina.
alter table public.messages add column if not exists ext jsonb;
create unique index if not exists messages_ext_ts on public.messages (conversation_id, (ext->>'ts')) where ext is not null;

create or replace function public.messages_touch_conv() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if current_setting('es.import', true) = '1' then return new; end if;
  if new.parent_id is null or new.also_channel then
    update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  end if;
  return new;
end $$;

create or replace function public.messages_push_notify() returns trigger
  language plpgsql security definer set search_path = public, extensions as $$
declare secret text;
begin
  if current_setting('es.import', true) = '1' then return new; end if;
  if new.deleted_at is not null or coalesce(to_jsonb(new) ->> 'guest_id', '') <> '' then return new; end if;
  select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') into secret
    from cron.job where command like '%x-cron-secret%' order by jobid limit 1;
  if secret is null then return new; end if;
  perform net.http_post(
    url     := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/push-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body    := jsonb_build_object('mode', 'message-db', 'message_id', new.id),
    timeout_milliseconds := 20000
  );
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.messages_push_notify() from public, anon, authenticated;

create or replace function public.messages_slack_mirror() returns trigger
  language plpgsql security definer set search_path = public, extensions as $$
declare secret text; t text;
begin
  if current_setting('es.import', true) = '1' then return new; end if;
  if new.deleted_at is not null then return new; end if;
  select lower(replace(replace(replace(title, '#', ''), ' ', '-'), 'ė', 'e')) into t from public.conversations where id = new.conversation_id;
  if t is null or t not in ('automobiliai', 'sandelio-raktas') then return new; end if;
  select substring(command from 'x-cron-secret''\s*,\s*''([^'']+)''') into secret
    from cron.job where command like '%x-cron-secret%' order by jobid limit 1;
  if secret is null then return new; end if;
  perform net.http_post(
    url     := 'https://yakmikxkcudwloxruhvx.supabase.co/functions/v1/slack-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body    := jsonb_build_object('action', 'mirror', 'message_id', new.id),
    timeout_milliseconds := 30000
  );
  return new;
exception when others then
  return new;
end $$;
revoke all on function public.messages_slack_mirror() from public, anon, authenticated;

notify pgrst, 'reload schema';
select 'ext stulpelis' as k, count(*)::text as v from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'ext'
union all select 'unikalus indeksas', count(*)::text from pg_indexes where indexname = 'messages_ext_ts'
union all select 'trigeriai', string_agg(tgname, ', ') from pg_trigger where tgrelid = 'public.messages'::regclass and not tgisinternal;
