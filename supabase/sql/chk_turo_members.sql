-- read-only: does „TURO MEETAS“ invite every member (counts only)
select cardinality(m.attendees) attendees, scope,
  (select count(*) from profiles where role in ('admin','pm','office','tech','freelance','runner')) approved,
  (select count(*) from profiles p where p.role in ('admin','pm','office','tech','freelance','runner') and not (p.id = any(m.attendees) or p.id = m.created_by)) not_invited,
  (select string_agg(distinct p.role, ',') from profiles p where p.role in ('admin','pm','office','tech','freelance','runner') and not (p.id = any(m.attendees) or p.id = m.created_by)) roles_not_invited
from meetings m where title = 'TURO MEETAS' and meet_date = '2026-12-22';
