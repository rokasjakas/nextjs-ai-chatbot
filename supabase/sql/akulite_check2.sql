-- Patikrinimas (nieko nekeičia): BriteQ Akulite IP (id 591) – sugadinti / dingę / nurašyti įrašai Įrangoje.
select to_char(created_at,'YYYY-MM-DD') || ' · ' || kind || ' · ' || coalesce(state,'') || ' · ' || status || ' · qty=' || coalesce(qty::text,'') as v
  from public.gear_issues where item_id::text = '591' order by created_at desc;
