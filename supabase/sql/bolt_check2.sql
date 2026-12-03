-- read-only: the answer of bolt_check.sql
select id, status_code, left(content::text, 6000) as content from net._http_response order by id desc limit 1;
