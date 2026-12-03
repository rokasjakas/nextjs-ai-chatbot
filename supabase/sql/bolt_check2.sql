-- read-only: the answer of bolt_check.sql (request 48628)
select id, status_code, error_msg, left(content::text, 8000) as content from net._http_response where id = 48628;
