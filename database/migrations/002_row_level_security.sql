-- Row Level Security: every tenant table is isolated by app.client_id, which
-- the backend sets per transaction (DatabaseService.withTenant).
-- FORCE makes the policies apply to the table owner too. Note: superusers and
-- roles with BYPASSRLS always bypass RLS - run the backend as the
-- non-superuser role created in 003 for full enforcement.

CREATE OR REPLACE FUNCTION ai_current_client_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.client_id', true), '')::uuid
$$;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ai_conversations', 'ai_messages', 'ai_documents', 'ai_document_chunks',
    'ai_reports', 'ai_activity_logs', 'ai_pending_actions'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (client_id = ai_current_client_id()) WITH CHECK (client_id = ai_current_client_id())',
      t
    );
  END LOOP;
END $$;

-- Engine-level tables: never exposed to end users. Enable RLS without
-- policies so Supabase's anon/authenticated roles cannot read them through
-- PostgREST; the backend (owner, not forced) still can.
ALTER TABLE ai_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_client_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_client_users ENABLE ROW LEVEL SECURITY;
