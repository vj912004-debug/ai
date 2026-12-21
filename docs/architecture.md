# Architecture

## Request flow: "Which production jobs are delayed?"

1. **Auth guard** resolves a `RequestContext`: client, user, effective permissions and the raw user JWT, if any.
2. **Orchestrator** loads the conversation history (last `AI_HISTORY_MESSAGES`), persists the user message, and builds the system prompt. The prompt contains the grounding rules, the client's company, timezone, currency and `promptContext`, today's date, and the tool list filtered by permission.
3. **Intent router** (`AI_TOOL_ROUTER=prefetch`): for clear questions, it pre-runs the obvious tool so a small model does not have to decide.
4. **Tool-calling loop** (at most `AI_MAX_TOOL_ROUNDS` rounds) over Ollama `/api/chat`, streaming:
   - Native `tool_calls` and inline `<tool_call>` JSON are both accepted, and `<think>…</think>` is stripped (`ModelOutputFilter`).
   - Each call goes to the **Tool executor**: validate and coerce args (unknown keys dropped) → check permission → run → **audit log**. Identical calls are de-duplicated.
   - A tool returns `{ summary, data (for the model), tables, charts, sources[asOf], downloads }`. Only `summary` + `data` go back to the model. Tables and charts go straight to the UI, so displayed numbers never pass through the model.
5. **Answer** tokens stream to the client (SSE). If the model is unreachable, a deterministic summary is built from the tool results.
6. The assistant message is stored with its attachments (tables, charts, sources, downloads, tool calls).

## Data access layers

```
Tool (approved, typed args)
  └─ Domain adapter interface (ProductionAdapter, InventoryAdapter, …)
       ├─ Mapped*Adapter  ── uses the canonical model + client mapping
       │     └─ DataSource: PostgresDataSource · SupabaseDataSource · RestDataSource · MemoryDataSource (tests)
       │           └─ SqlBuilder / PostgREST query / GET request   (parameterized, read-only)
       ├─ Custom adapter (registered in code, referenced by config)
       └─ REST documents/reports adapters
```

- `AdapterFactoryService` builds and caches the adapters for each client, keyed by a hash of the config, so config changes apply without a restart.
- The mapped adapters run identical query and aggregate logic for every source type (shared in-memory semantics for REST, pushed down as SQL for Postgres). Filters, date ranges and status mapping therefore behave the same for every client.
- `SqlBuilder` only accepts canonical fields, which are mapped to identifiers validated by regex and quoted. Values are always `$n` parameters. Postgres queries run in `BEGIN READ ONLY` with `statement_timeout`, optionally after `SET LOCAL ROLE` + `request.jwt.claims` to apply Supabase RLS.

## Engine database

| Table | Purpose | RLS |
|---|---|---|
| `ai_clients`, `ai_client_api_keys`, `ai_client_users` | Tenants, hashed API keys, memberships | app role only |
| `ai_conversations`, `ai_messages` | Chat history (+ attachments JSON) | `client_id = app.client_id` (forced) |
| `ai_documents`, `ai_document_chunks` | Files, extracted text, chunks, `vector(768)` + HNSW index, generated `tsvector` | forced |
| `ai_reports` | Generated report files | forced |
| `ai_activity_logs` | Audit trail (insert/select only for the app) | forced |
| `ai_pending_actions` | Human-approval queue | forced |

`DatabaseService.withTenant(clientId, fn)` opens a transaction, runs
`set_config('app.client_id', …, true)`, and executes `fn`. The API's database role
(`erp_ai_app`) is not a superuser and has no `BYPASSRLS`, so a missing tenant context returns no rows.

## Documents and RAG

```
upload → SHA-256 dedupe → store original → extract
   PDF (text layer; scanned PDFs get a warning to upload page images for OCR) · XLSX/CSV (SheetJS → tables + text) · XML (no entity expansion) · text · images (tesseract.js)
→ chunk (~1,200 chars, 200 overlap, page markers) → embed (Ollama /api/embed) → pgvector
query → hybrid retrieval: vector cosine (HNSW) + keyword (to_tsquery over a generated tsvector) → merge/score → top K
     → prompt with [S1]… excerpts → answer that must cite [S#] → sources with page + score + excerpt
```

Invoices combine a JSON-schema extraction by the model with regex patterns for the
invoice number, dates, GSTIN, totals and similar fields. A validation step then flags
mismatches such as line items not adding up to the subtotal, or tax that does not reconcile.

## Reports

Report definitions (`reports/report-definitions.ts`) call the same tools as chat, so a
report and a chat answer always agree. `ReportSpec` (sections of KPIs, tables, charts and
sources) is rendered by:

- `pdf-renderer.ts`: pdfkit. Branded header, KPI tiles, native vector bar/line charts, paginated tables, and a footer with page numbers and the data timestamp.
- `excel-renderer.ts`: SheetJS. A Summary sheet plus one sheet per table, with typed numbers and dates.

Files are stored for each client and served by HMAC-signed links that expire (`DOWNLOAD_SIGNING_SECRET`).

## Frontend

- React 18 + Vite + Tailwind, with shadcn/ui-style components on Radix primitives.
- **TanStack Query** handles server state (status, conversations, documents, reports). **Zustand** handles the live chat stream and settings.
- `api/sse.ts` parses SSE from `fetch` (POST + headers). `stores/chat.ts` applies each event with a pure reducer (`applyChatEvent`).
- Tables: sort, filter, pagination, CSV export with formula-injection protection. Charts: Recharts with a validated categorical palette, plus a table view for accessibility.
- PWA: installable, and the app shell is cached. **API responses are never cached**, so business data is always live.
- Embedding: `lib/embed.ts` accepts `erp-ai:auth` / `erp-ai:theme` messages only from `VITE_EMBED_ALLOWED_ORIGINS`.

## Extension points

| Need | Where |
|---|---|
| New client | `database/clients/<slug>.client.json` (no code) |
| System a mapping cannot describe | `backend/src/adapters/custom/` + `registerCustomAdapter` |
| New tool | `backend/src/tools/*.tools.ts`: define the schema, permission and `execute`, and return a `ToolResult` |
| New report | `backend/src/reports/report-definitions.ts` |
| Another model runtime | Implement `LlmProvider` (`backend/src/models/llm.types.ts`) |
| Write-back of approved actions (future) | Consume `ai_pending_actions` with status `approved` in a client-specific, audited worker |
