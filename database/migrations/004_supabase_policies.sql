-- Optional: when this database IS a Supabase project, let signed-in users read
-- their own conversations directly via supabase-js (PostgREST). Skipped on
-- plain PostgreSQL where the auth schema does not exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'auth')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'DROP POLICY IF EXISTS own_conversations_read ON ai_conversations';
    EXECUTE $p$CREATE POLICY own_conversations_read ON ai_conversations FOR SELECT TO authenticated
             USING (user_id = auth.uid()::text)$p$;
    EXECUTE 'DROP POLICY IF EXISTS own_messages_read ON ai_messages';
    EXECUTE $p$CREATE POLICY own_messages_read ON ai_messages FOR SELECT TO authenticated
             USING (conversation_id IN (SELECT id FROM ai_conversations WHERE user_id = auth.uid()::text))$p$;
    EXECUTE 'GRANT SELECT ON ai_conversations, ai_messages TO authenticated';
  ELSE
    RAISE NOTICE 'Supabase auth schema not found - skipping Supabase user policies';
  END IF;
END $$;
