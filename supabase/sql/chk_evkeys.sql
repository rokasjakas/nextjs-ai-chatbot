-- read-only: which keys the events' data use (names and counts only)
select k, count(*) from events e, jsonb_object_keys(e.data) k group by k order by k;
