# ERP Personal AI

A reusable, private AI assistant that you plug into many clients' ERP/CRM portals.
You build it once. Each client gets a small configuration file that maps the engine
onto their own database or API.

- **Private and local:** the model runs on [Ollama](https://ollama.com) (Qwen 2.5 by default), and embeddings, OCR and reports are generated on your own server.
- **Grounded in live data:** answers come from approved, read-only, parameterized backend functions. The model never writes SQL. Every answer shows its sources and an "as of" timestamp.
- **Multi-tenant:** each client's data is kept apart by PostgreSQL Row Level Security. Employee permissions are enforced on every data lookup.
- **No mandatory software cost:** every required component is open source.

| Chat with live tables and charts | Dark mode | Mobile |
|---|---|---|
| ![Chat answer](docs/images/chat-answer.png) | ![Dark mode](docs/images/chat-dark.png) | ![Mobile](docs/images/mobile.png) |

> The screenshots use the **fictional sample ERP** that ships for development.
> Production deployments never load sample data: the seed script refuses to run when `NODE_ENV=production`.

---

## Contents

1. [What it does](#what-it-does)
2. [Architecture](#architecture)
3. [Quick start (developer laptop)](#quick-start-developer-laptop)
4. [Deployment modes](#deployment-modes)
5. [Connecting a client's ERP/CRM](#connecting-a-clients-erpcrm)
6. [API](#api)
7. [Security model](#security-model)
8. [Testing](#testing)
9. [Cost](#cost)
10. [Project structure](#project-structure)
11. [Build phases](#build-phases)
12. [Troubleshooting](#troubleshooting)
13. [Known limitations](#known-limitations)

Detailed guides:

- [docs/api.md](docs/api.md): every endpoint, with example requests and responses.
- [docs/integration-guide.md](docs/integration-guide.md): onboarding a new client (config, auth, embedding).
- [docs/deployment.md](docs/deployment.md): laptop, client server and cloud, with hardware sizing.
- [docs/architecture.md](docs/architecture.md): internals, data flow and extension points.
- [docs/examples/](docs/examples): curl scripts, a sample `.http` file, an embed page and a portal proxy.

---

## What it does

| Area | Examples of what users can ask or do |
|---|---|
| **ERP intelligence** | Pending processing sheets · production jobs · delayed jobs · production summary · period comparison · engineer and machine performance · low stock and shortages · inventory search · purchase orders · daily summaries |
| **CRM intelligence** | Sales summary · pipeline · leads · follow-up recommendations · customer search · purchase history · outstanding payments |
| **Document intelligence** | Upload PDF, Excel/CSV, XML, text and images (OCR) · search · Q&A with `[S1]` citations · invoice field extraction and validation · table profiling |
| **Reporting** | Daily, weekly and monthly production, sales, inventory, outstanding-payment and CRM follow-up reports, as branded **PDF** (charts and tables) or **Excel** |
| **Chat UI** | Sidebar and history · streaming answers · file upload · markdown · sortable and filterable tables with CSV export · charts with a table view · downloads · model status · suggested questions · dark/light mode · mobile · installable PWA |
| **Governance** | Activity log of every AI action · approval queue (a second person must approve) for proposed data changes · per-employee permissions |

When data is missing, the assistant says so. If a client has no connection for a
domain, or a lookup fails, it reports that rather than guessing.

## Architecture

```
 Client portal (any stack)          Browser (bundled React UI / embedded iframe)
        │  x-api-key (+ user JWT)              │  user JWT  (Supabase or client IdP)
        ▼                                      ▼
 ┌──────────────────────────── NestJS API (/api) ─────────────────────────────┐
 │ Auth guard → RequestContext {client, user, permissions}                    │
 │ Chat orchestrator ── tool-calling loop ──► Tool registry (approved tools)  │
 │        │                                     │ validate → permit → run →   │
 │        ▼                                     ▼ audit log                   │
 │  Ollama provider       RAG (pgvector)   Adapter layer (per client config)  │
 │  (private network)     + keyword        ├─ Postgres (read-only txn, RLS)   │
 │                        hybrid search    ├─ Supabase (PostgREST, user JWT)  │
 │                                         ├─ REST (GET only)                 │
 │  Reports (pdfkit / SheetJS) · Documents (PDF/Excel/CSV/XML/OCR)            │
 └────────────────────────────────────────────────────────────────────────────┘
        │                                        │
   Engine DB: PostgreSQL + pgvector        Client ERP/CRM systems
   (conversations, documents, logs; RLS)   (never modified by the AI)
```

- **Canonical data model.** The engine knows generic entities such as `production_jobs`, `inventory_items`, `customers` and `invoices`. A client config maps them to real tables or API paths, including column renames and status code values. No client table names exist in the core.
- **Tools, not SQL.** The model can only call registered tools with validated arguments. Each tool calls a domain adapter, which builds parameterized queries over validated identifiers inside a read-only transaction.
- **Small-model friendly.** An intent router pre-fetches data for clear questions, inline `<tool_call>` output is parsed, and `<think>` blocks are stripped. If Ollama is down, a deterministic answer is built from the data alone.

## Quick start (developer laptop)

**Prerequisites**

- Node.js 20 or later (22 recommended).
- PostgreSQL 16 with pgvector. The easiest route is Docker (`npm run db:up`).
- [Ollama](https://ollama.com/download).

```bash
# 1. Install dependencies
npm run setup

# 2. Configure (the defaults work for local development)
cp .env.example .env

# 3. Start PostgreSQL + pgvector on localhost:5432 (or point DATABASE_URL at your own)
npm run db:up

# 4. Download the local models (one time, about 5 GB)
ollama pull qwen2.5:7b
ollama pull nomic-embed-text

# 5. Create tables and load the FICTIONAL sample ERP (development only)
npm run db:migrate
npm run db:seed

# 6. Run API + UI
npm run dev
```

Open **http://localhost:5173**. The interactive API docs are at **http://localhost:3000/api/docs**.

**No Ollama yet?** Run `npm run dev:mock` instead. It starts a built-in mock model,
which is good for UI and integration work. Answers then read "(mock model)", but the
tables, charts, sources and reports are real data.

**Smaller laptop (8 GB RAM)?** Set `OLLAMA_CHAT_MODEL=qwen2.5:3b` in `.env` and pull that model instead.

## Deployment modes

| Mode | Where it runs | Command | Notes |
|---|---|---|---|
| **1. Development** | Your laptop | `npm run dev` | `AUTH_MODE=dev` (no login), sample data, Vite hot reload |
| **2. Client local** | A server or PC at the client's site | `docker compose up -d --build` | Data never leaves the premises. Works on a LAN with no internet after the first model download |
| **3. Cloud** | Your VPS/VM (one per client or shared) | `docker compose -f docker-compose.yml -f docker-compose.cloud.yml up -d --build` | Automatic HTTPS (Caddy). Only ports 80/443 are public |

Once deployed, clients never depend on your laptop. Each deployment carries its own
database, models and storage.

```bash
cp deploy/production.env.example .env    # fill in the REQUIRED values
docker compose up -d --build             # client-local: UI on http://<server>:8080
docker compose logs -f backend           # watch migrations + start-up
SMOKE_URL=http://localhost:8080 SMOKE_API_KEY=erpai_... npm run smoke
```

- **GPU host:** add `-f docker-compose.gpu.yml`.
- **Demo stack with sample data:** add `-f docker-compose.dev.yml`. Never use it in production.

Ollama has **no published port** in any compose file, so it is reachable only by the backend.
See [docs/deployment.md](docs/deployment.md) for hardware sizing, backups, upgrades and Supabase-hosted databases.

## Connecting a client's ERP/CRM

1. Write a client config, for example `database/clients/acme.client.json`, based on one of the examples:
   - `demo.client.json`: direct PostgreSQL with column and status mapping.
   - `example-supabase-client.json`: the client's Supabase project, queried *as the employee*, so their RLS applies.
   - `example-rest-client.json`: the client's existing REST API (GET only).
2. Put connection secrets in environment variables only, never in the config. The config references them by name (`connectionStringEnv`, `urlEnv`, `secretEnv`, `{ "env": "..." }`).
3. Register the client and issue an API key:
   ```bash
   npm --prefix backend run client:create -- --file database/clients/acme.client.json --key-name "portal backend" --permissions "ai.*,erp.*,crm.*,accounts.read"
   ```
   In Docker, use `docker compose exec backend node dist/scripts/create-client.js --file /app/database/clients/acme.client.json`, or the [admin API](docs/api.md#admin-api).
4. Connect the portal using one of these patterns:
   - **Server-to-server:** the portal backend calls the API with `x-api-key` and the user's token or `x-user-id` and roles.
   - **Embedded UI:** an iframe receives the employee's JWT through `postMessage`.
   - **Direct sign-in:** with Supabase Auth.

The [integration guide](docs/integration-guide.md) covers mapping, permissions, RLS
and embedding step by step, including custom adapters for systems a mapping cannot describe.

## API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/ai/chat` | Ask a question; returns the full answer with tables, charts, sources and downloads |
| POST | `/api/ai/chat/stream` | The same, streamed as Server-Sent Events |
| GET | `/api/ai/status` | Model, database, data sources, permissions, suggested questions |
| POST | `/api/ai/documents` | Upload and index a document (multipart) |
| POST | `/api/ai/documents/query` | Answer from documents, with citations |
| GET | `/api/ai/conversations` | The caller's conversation history |
| POST | `/api/ai/reports` | Generate a PDF or Excel report; returns a signed download link |

There are more endpoints for documents, reports, approvals, activity and admin. The full
reference is [docs/api.md](docs/api.md), and an OpenAPI/Swagger UI is served at `/api/docs`.

```bash
curl -N -X POST http://localhost:3000/api/ai/chat/stream \
  -H "x-api-key: $ERP_AI_KEY" -H "Content-Type: application/json" \
  -d '{"message":"Which production jobs are delayed?"}'
```

## Security model

| Requirement | How it is met |
|---|---|
| Client data kept separate | Every engine table has a `client_id` with **forced RLS** on `app.client_id`. The API runs as the non-superuser role `erp_ai_app`, and an e2e test checks that rows are hidden when no client context is set |
| Employee permissions | API key scope ∩ user roles/claims, checked for each tool. Tools the user may not use are never offered to the model |
| Supabase Auth and RLS | Supabase JWTs are verified (HS256 secret or JWKS). The client's Supabase data is read with the *employee's own token* and the anon key, never the service role. Direct Postgres sources can emulate Supabase RLS (`SET LOCAL ROLE` + `request.jwt.claims`) |
| Read-only, no AI SQL | Tools call adapters, which use validated identifiers, `$n` parameters and `BEGIN READ ONLY` with a statement timeout. REST sources are GET only |
| Human approval for changes | `propose_data_change` only queues a request. Approve/reject requires `ai.actions.approve`, and the requester cannot approve their own action |
| Activity logs | Every chat, tool call, upload, report and decision is logged with secrets redacted. Logs are append-only for the app role |
| No invented data | The system prompt rules plus tool-only data access. Every answer carries sources and timestamps, and unavailable data is stated plainly |
| Ollama not exposed | Private Docker network with no published port; `OLLAMA_BASE_URL` is internal |
| Other controls | Helmet, CORS allow-list, rate limiting, upload size and type limits, SHA-256-hashed API keys, HMAC-signed expiring download links, a `frame-ancestors` CSP for embedding, no raw HTML rendered from model output |

## Testing

| Suite | Command | Count | What it covers |
|---|---|---|---|
| Backend unit | `npm --prefix backend run test:unit` | 60 | SQL builder, mapping, in-memory engine, permissions, stream filter, chunker, validation, intent router, invoice extraction, extractors, renderers, config, custom adapter |
| Backend e2e | `TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/erp_ai_test npm run test:e2e` | 22 | Full API on a real PostgreSQL + pgvector with a mock Ollama: auth modes, tenant isolation, RLS, permissions, streaming, documents, invoices, reports, approvals, audit |
| Frontend | `npm --prefix frontend test` | 21 | SSE parser, formatting/CSV, stream reducer, tables (sort, filter, pages), messages, composer, full chat flow |
| Smoke | `SMOKE_URL=... SMOKE_API_KEY=... npm run smoke` | n/a | Any running deployment |

`npm test` runs the unit and frontend suites. The e2e database is dropped and recreated on each run, so use a dedicated test database.

## Cost

**Required components: ₹0 / $0 licence cost**

| Component | Licence |
|---|---|
| Ollama, Qwen 2.5, nomic-embed-text | MIT / Apache-2.0 (Qwen 2.5 7B/3B/14B: Apache-2.0) |
| PostgreSQL, pgvector | PostgreSQL licence |
| NestJS, React, Vite, Tailwind, Radix/shadcn, Recharts, TanStack Query, Zustand | MIT |
| pdfkit, pdf-parse, SheetJS CE, fast-xml-parser, tesseract.js | MIT / Apache-2.0 |
| Docker Engine, nginx, Caddy | Apache-2.0 / BSD |

**Optional paid services (none are required)**

| Service | When you might want it | Typical cost |
|---|---|---|
| Cloud VM / VPS | Cloud mode (8 vCPU / 16–32 GB RAM for 7B on CPU) | ~$20–80/month |
| GPU server or GPU cloud | Faster answers, larger models (14B+) | ~$0.3–1.5/hour, or the hardware cost |
| Supabase Pro | Managed Postgres + Auth with backups | from $25/month per project (the free tier works for small pilots) |
| Domain name | Cloud mode with HTTPS (certificates are free via Let's Encrypt) | ~$10/year |
| Off-site backup storage | S3-compatible storage for `pg_dump` and uploads | a few dollars/month |
| Hosted LLM API | Not used. Adding one would need a new `LlmProvider` and gives up the privacy guarantee | per token |

## Project structure

```
.
├── backend/                  NestJS API
│   ├── src/
│   │   ├── ai/               orchestrator, prompts, intent router, status
│   │   ├── chat/             chat + SSE endpoints, conversations
│   │   ├── models/           Ollama provider, output filter
│   │   ├── tools/            approved tools (ERP, CRM, documents), validation, executor
│   │   ├── documents/        upload pipeline, extractors (PDF/Excel/CSV/XML/OCR), invoices
│   │   ├── embeddings/       local embeddings
│   │   ├── rag/              chunker, hybrid vector + keyword search, citations
│   │   ├── adapters/         canonical model, data sources, domain adapters, custom registry
│   │   ├── reports/          report definitions, PDF + Excel renderers, signed downloads
│   │   ├── clients/          tenants, API keys, members, admin API
│   │   ├── auth/ audit/ actions/ database/ config/ common/
│   ├── scripts/              migrate, seed (dev), create-client, mock model
│   └── Dockerfile
├── frontend/                 React 18 + Vite + Tailwind + shadcn/ui PWA
│   ├── src/{api,components,pages,stores,hooks,lib}
│   ├── nginx.conf.template   SPA + /api proxy with SSE streaming
│   └── Dockerfile
├── database/
│   ├── migrations/           001 schema · 002 RLS · 003 app role · 004 Supabase policies
│   ├── seeds/                dev_sample_erp.sql (FICTIONAL, development only)
│   ├── clients/              per-client configs (demo + examples)
│   └── docker/               first-boot role creation
├── tests/
│   ├── e2e/                  API end-to-end suite
│   ├── mocks/                mock Ollama
│   ├── fixtures/             sample SOP, CSV, XML and PDF invoice
│   └── smoke/                deployment smoke test
├── deploy/                   production.env.example, Caddyfile
├── docs/                     API, integration, deployment, architecture, examples
├── docker-compose.yml        (+ .gpu / .cloud / .dev overrides; docker-compose.db.yml = dev database)
├── .env.example
└── package.json              convenience scripts
```

## Build phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Engine foundation: config, DB schema + RLS, auth, Ollama provider, status | ✅ Done |
| 2 | Chat: orchestrator, tool calling, streaming, conversations, React chat UI | ✅ Done |
| 3 | Adapter layer: canonical model, Postgres/Supabase/REST sources, per-client config | ✅ Done |
| 4 | ERP and CRM intelligence tools (17 tools) | ✅ Done |
| 5 | Documents + RAG: extraction, OCR, chunking, embeddings, hybrid search, invoices | ✅ Done |
| 6 | Reports: PDF and Excel with charts and tables, signed downloads | ✅ Done |
| 7 | Governance: activity log, approval queue, permissions UI | ✅ Done |
| 8 | Deployment: Docker (local/cloud/GPU), HTTPS, smoke tests, docs | ✅ Done |

Possible next steps: executing approved changes through client-specific write
adapters (still parameterized and audited), scheduled report e-mails, and fine-grained
per-row field masking.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Status shows **AI degraded** | Ollama is running but the chat model is missing: `ollama pull qwen2.5:7b` (Docker: `docker compose logs ollama-init`) |
| Status shows **Server offline** | The API is not reachable. Check `docker compose ps` and `docker compose logs backend` |
| `Missing credentials` (401) | Outside dev mode, send `x-api-key` or `Authorization: Bearer`. In the UI, use Settings |
| `You are not a member of this client` | Add the user: `POST /api/admin/clients/:id/users` |
| Answers are slow on CPU | Use `qwen2.5:3b`, lower `OLLAMA_NUM_CTX`, add a GPU, or keep `AI_TOOL_ROUTER=prefetch` |
| `No data connection` for a domain | Add the domain to the client config, set the referenced env var, then check `GET /api/admin/clients/:id/health` |
| Documents indexed keyword-only | The embedding model is missing: `ollama pull nomic-embed-text`, then use **Re-index** |
| Streaming arrives all at once | A proxy is buffering. Disable buffering for `/api` (the bundled nginx/Caddy configs already do) |

## Known limitations

- **SheetJS version.** npm only publishes SheetJS 0.18.5, which has known advisories for parsing untrusted files. The maintainers publish fixed builds on their CDN. For production, install the current build:
  `npm --prefix backend install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`.
  The engine also limits upload size and type and parses files server-side in a container without network access to the ERP.
- **Scanned PDFs.** PDFs are read from their text layer. For scanned PDFs the upload reports a warning, and the pages should be uploaded as images (PNG/JPG/TIFF), which are OCR'd when `OCR_ENABLED=true`.
- **OCR language data.** `tesseract.js` downloads its language data once on first use. For offline sites, set `OCR_LANG_PATH` to a folder with `eng.traineddata`.
- **Model quality.** Small local models can misread a question. The intent router and tool results keep the *data* correct, but always check the sources and timestamps on important decisions.
- **Writes.** By design, the assistant never changes ERP data. Approved actions are recorded for your own processes to apply.
