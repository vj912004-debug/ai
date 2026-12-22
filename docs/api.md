# API reference

Base URL: `http(s)://<host>/api`. All bodies are JSON unless noted.

An interactive OpenAPI (Swagger) UI is served at **`/api/docs`**, and the raw spec at `/api/docs-json`.
Ready-to-run examples are in [examples/curl.sh](examples/curl.sh) and [examples/requests.http](examples/requests.http).

- [Authentication](#authentication)
- [Errors](#errors)
- [Chat](#chat): `POST /ai/chat`, `POST /ai/chat/stream`, conversations
- [Status](#status): `GET /ai/status`, `GET /health`
- [Documents](#documents): upload, query, list, download, analyse, invoices
- [Reports](#reports): generate, list, types, download
- [Approvals](#approvals), [Activity log](#activity-log)
- [Admin API](#admin-api): clients, API keys, members, health
- [Permissions](#permissions)

---

## Authentication

Every endpoint except `GET /health` and signed report downloads needs credentials.
The server's `AUTH_MODE` decides which credential types it accepts:

| Pattern | Headers | Typical caller |
|---|---|---|
| **Integration key** | `x-api-key: erpai_…` | A client portal's backend (server-to-server). Permissions = the key's scope |
| **Key + end-user token** | `x-api-key` + `Authorization: Bearer <user JWT>` | Portal backend acting for a signed-in employee. The JWT is verified with the client's `jwt` config, and permissions = key scope ∩ user roles/claims. The token is forwarded to Supabase/REST sources so the client's RLS applies |
| **Key + asserted user** | `x-api-key` + `x-user-id` (+ `x-user-roles`, `x-user-permissions`) | Trusted backend without JWTs. Permissions = key scope ∩ the listed roles/permissions |
| **Client IdP token** | `Authorization: Bearer <JWT>` + `x-client-id: <slug or id>` | Browser or embedded UI where the client has a `jwt` config. Permissions come from the token's roles/claims |
| **Engine Supabase token** | `Authorization: Bearer <JWT>` (+ `x-client-id`) | Users of the engine's own Supabase project who are members (`ai_client_users`) |
| **Dev** | none | `AUTH_MODE=dev` on a laptop only (refused when `NODE_ENV=production`) |

`AUTH_MODE` values: `dev`, `api_key`, `supabase`, `mixed` (keys + JWTs; recommended for production).

The admin API uses its own header: `x-admin-key: <ADMIN_API_KEY>`.

## Errors

```json
{ "statusCode": 403, "message": "Missing permission: erp.inventory.read", "error": "Forbidden", "path": "/api/ai/chat", "timestamp": "2026-12-21T10:00:00.000Z" }
```

| Code | Meaning |
|---|---|
| 400 | Validation failed (unknown fields are stripped, so wrong types are rejected) |
| 401 | Missing or invalid credentials |
| 403 | Authenticated but not allowed (permission, membership, inactive client) |
| 404 | Not found, or belongs to another client or user |
| 413 | Upload larger than `MAX_UPLOAD_MB` (an unsupported file type returns 400) |
| 429 | Rate limit (`RATE_LIMIT_MAX` requests per `RATE_LIMIT_TTL_SECONDS`) |

---

## Chat

### `POST /ai/chat`

Ask a question and wait for the complete answer. Requires `ai.chat`, plus the permission of each data domain used.

```json
{
  "message": "Which materials are below minimum stock?",
  "conversationId": "optional - continue an existing conversation",
  "attachmentIds": ["optional uploaded document ids (max 5)"]
}
```

Response (shortened):

```json
{
  "conversationId": "43569cae-c15e-4b3b-b7e8-ac1f6c3a27a5",
  "messageId": "a351ce0e-553e-4e28-add3-0453b7992b14",
  "answer": "6 materials are at or below their reorder level; Cast Iron Blank is out of stock …",
  "attachments": {
    "tables": [{
      "title": "Low stock materials",
      "columns": [{ "key": "sku", "label": "SKU" }, { "key": "quantity", "label": "In Stock", "type": "number" },
                  { "key": "severity", "label": "Severity", "type": "status" }],
      "rows": [{ "sku": "RM-005", "name": "Cast Iron Blank", "quantity": 0, "reorder_level": 150, "severity": "critical",
                 "open_pos": "PO-0027 (exp. 2026-12-25)" }],
      "totalRows": 6
    }],
    "charts": [{ "type": "bar", "title": "Stock vs reorder level", "xKey": "name",
                 "series": [{ "key": "quantity", "label": "In stock" }, { "key": "reorder_level", "label": "Reorder level" }],
                 "data": [{ "name": "Cast Iron Blank", "quantity": 0, "reorder_level": 150 }] }],
    "sources": [
      { "type": "erp", "name": "Demo ERP (PostgreSQL) › inventory_items", "detail": "quantity ≤ reorder level", "asOf": "2026-12-21T17:26:56.079Z" },
      { "type": "erp", "name": "Demo ERP (PostgreSQL) › purchase_orders + … › purchase_order_items", "detail": "open purchase order lines", "asOf": "2026-12-21T17:26:56.080Z" }
    ],
    "downloads": [],
    "toolCalls": [{ "name": "get_low_stock_materials", "args": {}, "ok": true, "durationMs": 9 }]
  },
  "tools": [{ "name": "get_low_stock_materials", "ok": true, "summary": "6 materials at or below reorder level (1 out of stock)" }],
  "model": "qwen2.5:7b",
  "durationMs": 4210
}
```

Column `type` values are `string`, `number`, `currency`, `date`, `percent` and `status`.
Chart `type` values are `bar`, `line`, `area` and `pie`.
`downloads[].url` is a relative, signed, expiring link (see [Reports](#reports)).

### `POST /ai/chat/stream`

The same request body, answered as **Server-Sent Events** over the POST response
(`Content-Type: text/event-stream`). Every event is `event: <type>` + `data: <json>`,
and comment lines (`: ping`) are heartbeats sent every 15 seconds.

| Event | Data |
|---|---|
| `start` | `{ conversationId, userMessageId, model }` |
| `tool_start` | `{ name, args }`: a data lookup has started |
| `attachments` | `{ attachments: { tables, charts, sources, downloads } }`: tool results, sent before the text |
| `tool_end` | `{ name, ok, summary?, error?, durationMs }` |
| `token` | `{ text }`: a piece of the answer (`<think>` blocks are already removed) |
| `done` | `{ conversationId, messageId, content, attachments, model, durationMs }`: the final, persisted answer |
| `error` | `{ message }` |

```bash
curl -N -X POST "$BASE/api/ai/chat/stream" -H "x-api-key: $KEY" -H "Content-Type: application/json" \
  -d '{"message":"Which production jobs are delayed?"}'
```

```
event: start
data: {"type":"start","conversationId":"…","userMessageId":"…","model":"qwen2.5:7b"}

event: tool_start
data: {"type":"tool_start","name":"get_delayed_production_jobs","args":{}}

event: attachments
data: {"type":"attachments","attachments":{"tables":[…],"sources":[…]}}

event: tool_end
data: {"type":"tool_end","name":"get_delayed_production_jobs","ok":true,"summary":"24 delayed jobs","durationMs":11}

event: token
data: {"type":"token","text":"There are **24** delayed jobs"}

event: done
data: {"type":"done","conversationId":"…","messageId":"…","content":"…","attachments":{…},"model":"qwen2.5:7b","durationMs":3810}
```

Closing the connection cancels generation. Browser code must use `fetch` and read the
body stream, because `EventSource` cannot POST or send headers. A ready-made parser is in
`frontend/src/api/sse.ts`. Reverse proxies must not buffer `/api`: use nginx
`proxy_buffering off` or Caddy `flush_interval -1`.

### Conversations

Conversations belong to one user (or one API key when no user is given) inside one client.

| Method | Path | Notes |
|---|---|---|
| GET | `/ai/conversations?limit=50&offset=0&search=stock` | `[{ id, title, created_at, updated_at, message_count, last_message }]` |
| GET | `/ai/conversations/:id` | `{ id, title, created_at, updated_at, messages: [{ id, role, content, attachments, model, created_at }] }` |
| PATCH | `/ai/conversations/:id` | `{ "title": "New name" }` |
| DELETE | `/ai/conversations/:id` | `{ "deleted": true }` |

---

## Status

### `GET /health` (public)

`{ "status": "ok", "time": "…" }`: liveness only, with no details.

### `GET /ai/status`

```json
{
  "status": "ready",
  "deploymentMode": "client_local",
  "model": {
    "provider": "ollama", "reachable": true, "version": "0.6.x",
    "chatModel": { "name": "qwen2.5:7b", "available": true, "loaded": true },
    "embeddingModel": { "name": "nomic-embed-text", "available": true },
    "installedModels": ["qwen2.5:7b", "nomic-embed-text:latest"]
  },
  "database": { "ok": true },
  "client": {
    "id": "…", "slug": "acme", "name": "ACME Industries", "timezone": "Asia/Kolkata", "currency": "INR",
    "domains": ["production", "processing", "inventory", "purchase", "sales", "customers", "accounts"],
    "dataSources": { "erp": { "ok": true, "kind": "postgres" } },
    "configErrors": []
  },
  "user": { "id": "emp-42", "email": "emp@acme.example", "authMethod": "jwt", "permissions": ["ai.chat", "erp.production.read"] },
  "tools": [{ "name": "get_delayed_production_jobs", "description": "…" }],
  "suggestedQuestions": ["Show today's pending processing sheets", "…"],
  "checkedAt": "…"
}
```

`status` is `ready` (model and database OK), `degraded` (model not installed) or
`offline` (Ollama or the database is unreachable). While the model is offline, the chat still
answers with data-only summaries. `tools` lists only the tools this user may use.

---

## Documents

Supported types:

- **Documents:** PDF (text layer), XLSX/XLS, CSV.
- **Text:** XML, TXT, MD, JSON.
- **Images (OCR):** PNG, JPG, TIFF, WEBP.

The default size limit is `MAX_UPLOAD_MB=25`. Identical files are de-duplicated by SHA-256.

### `POST /ai/documents` (`ai.documents.write`)

`multipart/form-data` fields:

- `file`: required.
- `title`, `category`, `tags` (comma-separated): optional.
- `wait=false`: return immediately and index in the background.

```bash
curl -X POST "$BASE/api/ai/documents" -H "x-api-key: $KEY" \
  -F file=@tests/fixtures/sop-quality-inspection.md -F category=sop -F tags=quality,iso9001
```

```json
{ "id": "5999…", "filename": "sop-quality-inspection.md", "title": "sop-quality-inspection", "mime_type": "text/markdown",
  "size_bytes": 912, "category": "sop", "tags": ["quality", "iso9001"], "status": "ready", "error": null,
  "page_count": null, "chunk_count": 1, "metadata": {}, "created_at": "…", "uploaded_by": "…", "warnings": [] }
```

`status` is `processing`, `ready` or `failed`. `warnings` explains partial results, e.g.
embeddings unavailable, so the document is searchable by keywords only (use re-index later).
`duplicate: true` means the same file was already indexed.

### `POST /ai/documents/query` (`ai.documents.read`)

```json
{ "question": "What is the inspection procedure?", "topK": 5, "documentIds": ["optional"] }
```

```json
{
  "answer": "Inspect the first five pieces of every batch … [S1]",
  "sources": [{
    "type": "document", "name": "[S1] sop-quality-inspection",
    "detail": "sop-quality-inspection.md · hybrid match 0.82", "asOf": "…",
    "documentId": "5999…", "page": null, "score": 0.82,
    "excerpt": "# SOP-QA-007: Final Quality Inspection of Machined Parts …"
  }],
  "retrieval": "hybrid"
}
```

`retrieval` is `hybrid` (vector + keyword) or `keyword` (embedding model unavailable).
If nothing relevant is found, the answer says so and no source is cited.

### Other document endpoints

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/ai/documents?search=&category=` | documents.read | List |
| GET | `/ai/documents/:id` | documents.read | Metadata |
| GET | `/ai/documents/:id/download` | documents.read | Original file |
| POST | `/ai/documents/:id/analyze` | documents.read | `{ "question"?: "…" }` → summary and table profiles (Excel/CSV: columns, types, totals) |
| POST | `/ai/documents/:id/extract-invoice` | documents.read | Invoice number, dates, parties, GSTIN/VAT, line items, totals, plus validation warnings (e.g. the lines do not add up to the total) |
| POST | `/ai/documents/:id/reindex` | documents.write | Re-extract and re-embed |
| DELETE | `/ai/documents/:id` | documents.write | Delete the file, its chunks and its vectors |

---

## Reports

### `POST /ai/reports` (`ai.reports`)

```json
{ "type": "production_monthly", "format": "pdf", "period": "last_month", "includeAiSummary": true }
```

| Field | Values |
|---|---|
| `type` | `production_daily`, `production_weekly`, `production_monthly`, `sales_summary`, `inventory_status`, `outstanding_payments`, `crm_followups` (see `GET /ai/reports/types`) |
| `format` | `pdf` or `xlsx` |
| `period` | `today`, `yesterday`, `this_week`, `last_week`, `this_month`, `last_month`, `this_quarter`, `this_year`, `last_7_days`, `last_30_days`, `custom` |
| `from`, `to` | `YYYY-MM-DD` (instead of `period`) |
| `includeAiSummary` | Adds an executive summary written by the local model from the report data only |

```json
{
  "id": "af8e2723-…", "report_type": "inventory_status", "format": "xlsx",
  "title": "Inventory & Material Shortage Report", "filename": "inventory_status_2026-12-21-17-26.xlsx",
  "params": { "type": "inventory_status", "format": "xlsx" }, "created_at": "…",
  "downloadUrl": "/api/ai/reports/af8e2723-…/download?token=eyJ…"
}
```

`downloadUrl` is HMAC-signed for this client and expires. It can be opened directly
(e.g. as a link in chat) without other credentials. The report content is built by the same
approved tools as chat, so every report lists its data sources and generation time.

| Method | Path | Purpose |
|---|---|---|
| GET | `/ai/reports` | Recent reports with fresh signed links |
| GET | `/ai/reports/types` | `[{ type, title, description, defaultPeriod }]` |
| GET | `/ai/reports/:id/download` | Accepts `?token=` or normal authentication |

---

## Approvals

The AI never writes to ERP/CRM systems. When a user asks for a change, the
`propose_data_change` tool, or this API, records a **pending action**. A different person with
`ai.actions.approve` must approve or reject it. Approved actions are applied by the client's own
processes, and every decision is logged.

| Method | Path | Permission | Body |
|---|---|---|---|
| GET | `/ai/actions?status=pending` | ai.chat | none |
| POST | `/ai/actions` | ai.chat | `{ "actionType": "update_po_date", "description": "Move PO-0027 to 28 Dec", "payload": { … } }` |
| POST | `/ai/actions/:id/approve` | ai.actions.approve | `{ "note": "optional" }` |
| POST | `/ai/actions/:id/reject` | ai.actions.approve | `{ "note": "optional" }` |

Approving your own request is refused with `400` ("A different person must approve this change").

## Activity log

`GET /ai/activity?limit=100&offset=0` (`ai.activity.read`) returns
`[{ id, user_id, request_id, action, tool, input, output_summary, status, duration_ms, created_at }]`.
Inputs are redacted: values under keys matching `password`, `secret`, `token`, `api_key` and `authorization` are masked.

---

## Admin API

Enabled only when `ADMIN_API_KEY` (24+ characters) is set. Send `x-admin-key`.
Use it from your own tooling or CI, never from a browser.

| Method | Path | Body / notes |
|---|---|---|
| GET | `/admin/clients` | List clients |
| POST | `/admin/clients` | `{ "slug": "acme", "name": "ACME Industries", "config": { … } }` |
| PUT | `/admin/clients/:id` | `{ "name"?, "status"?: "active"|"suspended", "config"? }` (the adapter cache refreshes automatically) |
| GET | `/admin/clients/:id/health` | Pings each data source and lists mapped domains and config errors |
| GET | `/admin/clients/:id/api-keys` | Key metadata (never the key) |
| POST | `/admin/clients/:id/api-keys` | `{ "name": "portal backend", "permissions": ["ai.*", "erp.*"], "expiresAt"?: "2027-12-31" }` → `{ "key": "erpai_…" }`, **shown once** |
| DELETE | `/admin/clients/:id/api-keys/:keyId` | Revoke |
| POST | `/admin/clients/:id/users` | `{ "userId": "<auth uid>", "role": "production", "permissions"?: [ … ], "email"? }`: membership for engine Supabase users |
| DELETE | `/admin/clients/:id/users/:userId` | Remove a member |

---

## Permissions

| Permission | Grants |
|---|---|
| `ai.chat` | Chat, own conversations, proposing changes |
| `ai.documents.read` / `ai.documents.write` | Search and read / upload, delete and re-index documents |
| `ai.reports` | Generate and download reports |
| `ai.actions.approve` | Approve or reject proposed changes |
| `ai.activity.read` | Read the AI activity log |
| `erp.production.read` | Production jobs, summaries, engineer and machine performance |
| `erp.processing.read` | Processing sheets |
| `erp.inventory.read` | Inventory, low stock |
| `erp.purchase.read` | Purchase orders |
| `crm.sales.read` | Sales orders, pipeline, leads, follow-ups |
| `crm.customers.read` | Customers, purchase history |
| `accounts.read` | Invoices and outstanding payments |

Wildcards are supported: `*`, `ai.*`, `erp.*`, `crm.*`.

Default roles (override per client with `rolePermissions`):

| Role | Permissions |
|---|---|
| `admin` | `*` |
| `manager` | `ai.*`, `erp.*`, `crm.*`, `accounts.read` |
| `production` | chat, documents.read, reports, production, processing, inventory |
| `sales` | chat, documents.read, reports, `crm.*` |
| `accounts` | chat, documents.read, reports, `accounts.read`, `crm.customers.read` |
| `viewer` | chat, documents.read |
