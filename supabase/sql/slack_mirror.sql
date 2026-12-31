-- Programos sisteminės žinutės → Slack (chatas programoje pašalintas, v855):
--   #automobiliai (automobilių problemos, QR pranešimai, įvykiai, kuro pylimai) → Slack #transportas
--   #sandėlio-raktas (sandėlio spynos kodai)                                  → Slack #kuro-sandėlio-kodai-info
-- Kiekviena nauja žinutė tuose kanaluose → slack-sync {action:"mirror"} (tas pats x-cron-secret kaip kitų užduočių).
-- slack_mirror: kuri žinutė jau išsiųsta (Slack ts) – video, pridėti vėliau, eina kaip atsakymas į tą žinutę.
-- Saugu paleisti pakartotinai.
create table if not exists public.slack_mirror (
  message_id uuid primary key,
  channel    text not null,
  ts         text not null,
  created_at timestamptz not null default now()
);
alter table public.slack_mirror enable row level security;
revoke all on public.slack_mirror from anon, authenticated;
grant select, insert, update, delete on public.slack_mirror to service_role;

create or replace function public.messages_slack_mirror() returns trigger
  language plpgsql security definer set search_path = public, extensions as $$
declare secret text; t text;
begin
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
  return new;   -- Slack never blocks the note itself
end $$;
revoke all on function public.messages_slack_mirror() from public, anon, authenticated;

drop trigger if exists messages_slack_mirror on public.messages;
create trigger messages_slack_mirror after insert on public.messages
  for each row execute function public.messages_slack_mirror();

notify pgrst, 'reload schema';
select 'slack_mirror lentelė' as k, count(*)::text as v from information_schema.tables where table_schema = 'public' and table_name = 'slack_mirror'
union all select 'trigeris', count(*)::text from pg_trigger where tgname = 'messages_slack_mirror'
union all select 'cron secret', (count(*) > 0)::text from cron.job where command like '%x-cron-secret%';
