-- Paėmimai: kiekvienas paėmimas savo nuorodą gauna automatiškai, kai tik sukuriamas; nuoroda galioja, kol paėmimas
-- nepažymėtas „Grąžinta“ (tikrina serverio funkcija rentals-guest). Bendros 48 val. nuorodos (rental_id tuščias) lieka kaip buvo.
-- Ir visiems esamiems negrąžintiems paėmimams. Saugu paleisti pakartotinai.
create extension if not exists pgcrypto with schema extensions;
alter table public.rental_links add column if not exists rental_id text;
create unique index if not exists rental_links_rental_uq on public.rental_links (rental_id) where rental_id is not null;
grant all on public.rental_links to service_role;

create or replace function public.rental_link_new(rid text) returns void
  language plpgsql security definer set search_path = public, extensions as $$
declare tok text := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
begin
  if exists (select 1 from public.rental_links where rental_id = rid) then return; end if;
  insert into public.rental_links (token_hash, token, rental_id, created_by_name, expires_at)
  values (encode(extensions.digest(tok, 'sha256'), 'hex'), tok, rid, 'automatiškai', now() + interval '10 years');
exception when unique_violation then null;
end $$;
revoke all on function public.rental_link_new(text) from public, anon, authenticated;
grant execute on function public.rental_link_new(text) to service_role;

create or replace function public.rentals_link_trg() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.data->>'deletedAt', '') = '' then perform public.rental_link_new(new.id); end if;
  return new;
end $$;
drop trigger if exists rentals_link_auto on public.rentals;
create trigger rentals_link_auto after insert on public.rentals for each row execute function public.rentals_link_trg();

select count(*) as sukurta from (select public.rental_link_new(r.id) from public.rentals r
 where coalesce(r.data->>'deletedAt', '') = '' and coalesce(r.data->>'status', '') <> 'grazinta'
   and not exists (select 1 from public.rental_links l where l.rental_id = r.id)) x;
notify pgrst, 'reload schema';
