-- read-only: the event „LTG Compensa“ and the projects that could be its own (names, dates, ids, item counts – no personal data)
select 'ev' k, e.id::text, e.data->>'name' nm, e.data->>'date' d, e.data->>'dateEnd' de, coalesce(e.data->>'rpId','') rp, coalesce(e.data->>'projectId','') pj
  from events e where (e.data->>'name') ilike '%compensa%' order by e.data->>'date' desc limit 5;
select 'proj' k, p.id::text, p.data->>'name' nm, p.date_from::text, p.date_to::text, coalesce(p.data->>'eventId','') evid, p.is_template::text,
  (select coalesce(sum(jsonb_array_length(coalesce(g->'items','[]'::jsonb))),0) from jsonb_array_elements(coalesce(p.data->'groups','[]'::jsonb)) g)::text items
  from rp_projects p where (p.data->>'name') ilike '%compensa%' or (p.data->>'name') ilike '%ltg%' order by p.date_from desc nulls last limit 8;
