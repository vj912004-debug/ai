-- Least-privilege runtime role for the backend. Migrations run as an admin
-- (DATABASE_ADMIN_URL); the API runs as erp_ai_app (DATABASE_URL), which is
-- NOT a superuser, so Row Level Security is enforced.
-- Set its password once:  ALTER ROLE erp_ai_app WITH LOGIN PASSWORD '...';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_ai_app') THEN
    BEGIN
      CREATE ROLE erp_ai_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Skipping erp_ai_app role creation (insufficient privilege)';
    END;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_ai_app') THEN
    GRANT USAGE ON SCHEMA public TO erp_ai_app;
    -- Engine-level tables: written only through the admin API (ADMIN_API_KEY).
    GRANT SELECT, INSERT, UPDATE ON ai_clients, ai_client_api_keys TO erp_ai_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ai_client_users TO erp_ai_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      ai_conversations, ai_messages, ai_documents, ai_document_chunks,
      ai_reports, ai_pending_actions TO erp_ai_app;
    -- Activity logs are append-only for the application.
    GRANT SELECT, INSERT ON ai_activity_logs TO erp_ai_app;
    GRANT USAGE, SELECT ON SEQUENCE ai_activity_logs_id_seq TO erp_ai_app;
    GRANT EXECUTE ON FUNCTION ai_current_client_id() TO erp_ai_app;
    -- Engine-level tables have RLS enabled (to hide them from Supabase's
    -- anon/authenticated roles); the app role needs explicit policies.
    DROP POLICY IF EXISTS app_all ON ai_clients;
    CREATE POLICY app_all ON ai_clients FOR ALL TO erp_ai_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS app_all ON ai_client_users;
    CREATE POLICY app_all ON ai_client_users FOR ALL TO erp_ai_app USING (true) WITH CHECK (true);
    DROP POLICY IF EXISTS app_all ON ai_client_api_keys;
    CREATE POLICY app_all ON ai_client_api_keys FOR ALL TO erp_ai_app USING (true) WITH CHECK (true);
  END IF;
END $$;
