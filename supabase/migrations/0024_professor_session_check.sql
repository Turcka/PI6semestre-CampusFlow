-- =============================================================================
-- 0024_professor_session_check.sql
-- A sessão do professor tem profile_id, mas o check antigo só aceitava
-- candidato (com candidate_id) ou promotor. O insert falhava e a API
-- respondia 500 ao abrir o questionário.
-- =============================================================================

alter table public.chatbot_sessions drop constraint if exists chatbot_sessions_subject_check;

alter table public.chatbot_sessions add constraint chatbot_sessions_subject_check check (
  (audience = 'candidato' and candidate_id is not null)
  or (audience = 'promotor' and profile_id is not null)
  or (audience = 'professor' and profile_id is not null)
);
