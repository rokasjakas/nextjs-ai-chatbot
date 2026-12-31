-- read-only: the ProEntertainment pickups as the server has them (no personal data)
select id, data->>'status' status, data->>'place' place, data->>'date' d, data->>'updatedAt' local_upd, to_char(updated_at at time zone 'Europe/Vilnius','MM-DD HH24:MI:SS') server_upd,
  (select string_agg(key||':'||jsonb_array_length(value)::text, ',') from jsonb_each(coalesce(data->'photos','{}'::jsonb)) where jsonb_typeof(value)='array') photos
from rentals where data::text ilike '%entertainment%' order by updated_at desc limit 10;
