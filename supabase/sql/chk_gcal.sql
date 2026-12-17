-- read-only: Google account connection for meetings, and recent online meetings' calendar state
select 'auth' k, (email is not null)::text has_email, connected_at::text at, coalesce(scope,'(null)') scope from google_meet_auth where id=1;
select 'mtg' k, title, meet_date::text, online::text, coalesce(gcal::text,'(null)') gcal, created_at::text from meetings
 where meet_date >= current_date - 3 order by created_at desc limit 8;
