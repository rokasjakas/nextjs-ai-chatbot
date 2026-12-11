-- Vienkartinis (2026-12-10, vartotojo prašymu):
--  1) archyvuojami renginių kanalai, kai renginys baigėsi daugiau nei prieš 5 dienas (nieko netrinant);
--  2) renginiams nuo šiandien, kurie dar neturi kanalo, sukuriamas viešas kanalas „MM-DD-pavadinimas“
--     (kaip programoje: nariai – komanda ir vadybininkas pagal vardą, ir paskutinis renginį keitęs narys),
--     renginyje įrašomi chatId / chatName / chatSlug / chatMembers, autoChat = true.
-- Saugu paleisti pakartotinai (jau turintys kanalą renginiai praleidžiami).

select 'archived' as k, public.chat_archive_past_events(5)::text as n;

do $$
declare e record; slug text; nm text; cid uuid; i int; names text[]; mem uuid[]; norm text;
begin
  for e in
    select ev.id, ev.data, ev.updated_by from public.events ev
     where (ev.data->>'date') >= to_char(current_date, 'YYYY-MM-DD')
       and coalesce(ev.data->>'deletedAt','') = '' and coalesce(ev.data->>'chatId','') = ''
       and coalesce(ev.data->>'handoverId','') = ''
       and trim(coalesce(case when ev.data->>'kind' = 'work' then coalesce(ev.data->>'title','sandėlio darbai') else ev.data->>'name' end, '')) <> ''
  loop
    slug := substr(e.data->>'date', 6, 5) || '-' || trim(case when e.data->>'kind' = 'work' then coalesce(e.data->>'title','sandėlio darbai') else e.data->>'name' end);
    slug := left(trim(both '-' from regexp_replace(lower(slug), '[^[:alnum:]]+', '-', 'g')), 60);
    -- komanda + vadybininkas (vardai kaip normalizeText programoje)
    select array_agg(distinct x) into names from (
      select trim(regexp_replace(regexp_replace(translate(lower(p), 'ąčęėįšųūž', 'aceeisuuz'), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g')) as x
        from (select en->>'person' as p from jsonb_array_elements(coalesce(e.data->'crew','[]'::jsonb)) g,
                     jsonb_array_elements(coalesce(g->'entries','[]'::jsonb)) en
              union all select e.data->>'manager') q
       where coalesce(trim(p),'') <> '') z where x <> '';
    select array_agg(pr.id) into mem from public.profiles pr
     where public.user_can_chat(pr.id) and (
       trim(regexp_replace(regexp_replace(translate(lower(coalesce(nullif(trim(concat_ws(' ', pr.first_name, pr.last_name)), ''), pr.full_name, '')), 'ąčęėįšųūž', 'aceeisuuz'), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g')) = any(coalesce(names, '{}'))
       or (coalesce(pr.nickname,'') <> '' and trim(regexp_replace(regexp_replace(translate(lower(pr.nickname), 'ąčęėįšųūž', 'aceeisuuz'), '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g')) = any(coalesce(names, '{}')))
       or (e.updated_by is not null and lower(pr.email) = lower(e.updated_by)));
    nm := slug; i := 1;
    while exists (select 1 from public.conversations where kind in ('channel','group') and lower(title) = nm and archived_at is null) loop
      i := i + 1; nm := slug || '-' || i;
    end loop;
    insert into public.conversations (kind, title, topic, is_private, created_by)
    values ('channel', nm, case when e.data->>'kind' = 'work' then 'Sandėlio darbai ' else 'Renginys ' end || (e.data->>'date')
                         || coalesce(' · ' || nullif(e.data->>'location',''), ''), false, null)
    returning id into cid;
    insert into public.conversation_members (conversation_id, user_id) select cid, u from unnest(coalesce(mem, '{}')) u on conflict do nothing;
    update public.events set data = data || jsonb_build_object('chatId', cid, 'chatName', nm, 'chatSlug', slug, 'chatMembers', to_jsonb(coalesce(mem, '{}')), 'autoChat', true),
           updated_at = now() where id = e.id;
    raise notice 'created #% (% nariai)', nm, coalesce(array_length(mem, 1), 0);
  end loop;
end $$;

select 'created_channels' as k, string_agg(c.title || ' (' || (select count(*) from public.conversation_members m where m.conversation_id = c.id) || ')', ', ') as n
  from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where (e.data->>'date') >= to_char(current_date, 'YYYY-MM-DD');
select 'still_open_past' as k, count(*)::text as n from public.events e join public.conversations c on c.id::text = e.data->>'chatId'
 where c.archived_at is null and coalesce(nullif(e.data->>'dateEnd',''), e.data->>'date')::date < current_date - 5;
