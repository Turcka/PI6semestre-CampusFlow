-- =============================================================================
-- 0022_chatbot_audience_professor.sql
-- Novo valor de audiência. Fica isolado: o Postgres não permite usar um valor
-- de enum adicionado na mesma transação.
-- =============================================================================

alter type public.chatbot_audience add value if not exists 'professor';
