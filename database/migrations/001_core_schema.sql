-- ERP Personal AI - core engine schema
-- Requires PostgreSQL 15+ with the pgvector extension (Supabase has it built in).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Clients (tenants). One row per client ERP/CRM portal.
-- config holds adapter mappings; secrets are referenced by env var NAME only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_clients (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,62}$'),
  name        text NOT NULL,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- API keys used by client portal backends (server-to-server). Only a SHA-256
-- hash is stored; the plain key is shown once at creation.
CREATE TABLE IF NOT EXISTS ai_client_api_keys (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  name          text NOT NULL,
  key_prefix    text NOT NULL,
  key_hash      text NOT NULL UNIQUE,
  permissions   text[] NOT NULL DEFAULT ARRAY['ai.chat']::text[],
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS idx_api_keys_client ON ai_client_api_keys(client_id);

-- Which Supabase users may use which client, with what role/permissions.
CREATE TABLE IF NOT EXISTS ai_client_users (
  client_id    uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL,
  email        text,
  role         text NOT NULL DEFAULT 'viewer',
  permissions  text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_client_users_user ON ai_client_users(user_id);

-- ---------------------------------------------------------------------------
-- Conversations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  user_id     text NOT NULL,
  title       text NOT NULL DEFAULT 'New conversation',
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_conversations_owner ON ai_conversations(client_id, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  client_id        uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content          text NOT NULL,
  attachments      jsonb NOT NULL DEFAULT '{}'::jsonb,
  model            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON ai_messages(conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Documents + RAG chunks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  uploaded_by  text,
  filename     text NOT NULL,
  title        text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   integer NOT NULL,
  sha256       text NOT NULL,
  category     text NOT NULL DEFAULT 'general',
  tags         text[] NOT NULL DEFAULT ARRAY[]::text[],
  status       text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
  error        text,
  text_content text,
  page_count   integer,
  chunk_count  integer NOT NULL DEFAULT 0,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_documents_client ON ai_documents(client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_sha ON ai_documents(client_id, sha256);

-- NOTE: vector(768) matches nomic-embed-text. If you change
-- OLLAMA_EMBEDDING_MODEL to a model with a different dimension, add a
-- migration that alters this column and re-embed documents.
CREATE TABLE IF NOT EXISTS ai_document_chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id  uuid NOT NULL REFERENCES ai_documents(id) ON DELETE CASCADE,
  client_id    uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  chunk_index  integer NOT NULL,
  content      text NOT NULL,
  embedding    vector(768),
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chunks_document ON ai_document_chunks(document_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_chunks_client ON ai_document_chunks(client_id);
CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON ai_document_chunks USING gin(tsv);
CREATE INDEX IF NOT EXISTS idx_chunks_embedding ON ai_document_chunks USING hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Generated reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  user_id     text,
  report_type text NOT NULL,
  format      text NOT NULL CHECK (format IN ('pdf', 'xlsx')),
  title       text NOT NULL,
  filename    text NOT NULL,
  file_path   text NOT NULL,
  params      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reports_client ON ai_reports(client_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- AI activity log (every request + tool call)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_activity_logs (
  id             bigserial PRIMARY KEY,
  client_id      uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  user_id        text,
  request_id     text,
  action         text NOT NULL,
  tool           text,
  input          jsonb NOT NULL DEFAULT '{}'::jsonb,
  output_summary text,
  status         text NOT NULL CHECK (status IN ('ok', 'error', 'denied')),
  duration_ms    integer,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_client ON ai_activity_logs(client_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Proposed write actions. The engine is read-only; any future write is
-- recorded here and only executed after a human approves it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_pending_actions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES ai_clients(id) ON DELETE CASCADE,
  requested_by  text,
  action_type   text NOT NULL,
  description   text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'failed')),
  decided_by    text,
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pending_actions_client ON ai_pending_actions(client_id, status, created_at DESC);
