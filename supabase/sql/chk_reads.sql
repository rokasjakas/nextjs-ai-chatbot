-- read-only: are the members' read marks being written (counts only)
select 'reads' k, count(*) filter (where last_read_at > now() - interval '1 day') day1, count(*) filter (where last_read_at > now() - interval '1 hour') hour1, count(*) total from conversation_members;
select 'dm' k, count(*) filter (where cm.last_read_at > now() - interval '1 day') day1 from conversation_members cm join conversations c on c.id = cm.conversation_id where c.kind = 'direct';
