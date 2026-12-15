-- Rūšiavimo nuoroda sukuriama automatiškai kartu su projektu (ne šablonu) – nereikia jos „generuoti“ atsidarius projektą.
-- Ir visiems jau esantiems projektams, kurie nuorodos dar neturi. Saugu paleisti pakartotinai.
create extension if not exists pgcrypto with schema extensions;
create or replace function public.sort_link_new(pid text) returns void
  language plpgsql security definer set search_path = public, extensions as $$
declare tok text := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
begin
  insert into public.sort_links (project_id, token_hash, token, created_by_name)
  values (pid, encode(extensions.digest(tok, 'sha256'), 'hex'), tok, 'automatiškai')
  on conflict (project_id) do nothing;
end $$;
revoke all on function public.sort_link_new(text) from public, anon, authenticated;
grant execute on function public.sort_link_new(text) to service_role;

create or replace function public.rp_projects_sort_link() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(new.is_template, false) then perform public.sort_link_new(new.id); end if;
  return new;
end $$;
drop trigger if exists rp_projects_sort_link on public.rp_projects;
create trigger rp_projects_sort_link after insert on public.rp_projects for each row execute function public.rp_projects_sort_link();

select public.sort_link_new(p.id) from public.rp_projects p
 where not p.is_template and not exists (select 1 from public.sort_links l where l.project_id = p.id);
select 'sort_links' as k, count(*)::text as v from public.sort_links;
