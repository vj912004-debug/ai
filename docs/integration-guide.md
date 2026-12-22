# Integration guide: onboarding a client

This guide takes a new client from nothing to a working assistant inside their ERP/CRM
portal. The core engine is never edited: everything client-specific is a **config**, some
**environment variables** and, rarely, a **custom adapter**.

1. [How the engine sees data](#1-how-the-engine-sees-data)
2. [Choose a data source](#2-choose-a-data-source)
3. [Map entities to the client's tables](#3-map-entities-to-the-clients-tables)
4. [Enable domains](#4-enable-domains)
5. [Register the client and test](#5-register-the-client-and-test)
6. [Identity, permissions and RLS](#6-identity-permissions-and-rls)
7. [Connect the portal](#7-connect-the-portal): backend proxy, embedded iframe, direct UI
8. [Custom adapters](#8-custom-adapters)
9. [Go-live checklist](#9-go-live-checklist)

---

## 1. How the engine sees data

The AI only knows a **canonical model**: entities and fields with fixed names.
A client config maps each entity to a real table, view or API path, and each canonical
field to a real column.

| Entity | Canonical fields |
|---|---|
| `production_jobs` | id, job_no, product, customer_name, machine, engineer, quantity, completed_quantity, status, start_date, due_date, completed_at |
| `processing_sheets` | id, sheet_no, job_no, process, machine, engineer, status, sheet_date, planned_qty, processed_qty, remarks |
| `inventory_items` | id, sku, name, category, unit, quantity, reorder_level, location, unit_cost |
| `purchase_orders` | id, po_no, supplier, order_date, expected_date, status, total_amount |
| `purchase_order_items` | id, po_no, sku, quantity, received_quantity |
| `sales_orders` | id, order_no, customer_id, customer_name, order_date, status, total_amount |
| `opportunities` | id, title, customer_name, stage, value, probability, expected_close, owner |
| `leads` | id, name, company, source, status, owner, created_at, next_follow_up, notes |
| `customers` | id, code, name, email, phone, city, segment, owner, created_at |
| `invoices` | id, invoice_no, customer_id, customer_name, invoice_date, due_date, amount, paid_amount, status |
| `follow_ups` | id, customer_name, subject, due_date, status, owner |

Canonical **status** values:

| Entity | Statuses |
|---|---|
| production_jobs | `pending`, `in_progress`, `completed`, `on_hold`, `cancelled` |
| processing_sheets | `pending`, `in_progress`, `completed`, `cancelled` |
| purchase_orders | `draft`, `open`, `partially_received`, `received`, `cancelled` |
| sales_orders | `open`, `confirmed`, `dispatched`, `delivered`, `cancelled` |
| invoices | `unpaid`, `partially_paid`, `paid`, `cancelled` |
| leads | `new`, `contacted`, `qualified`, `lost`, `converted` |
| follow_ups | `open`, `done` |

**Tip:** if the client's schema is very different, ask them, or their DBA, to create
read-only **views** that already look canonical. The mapping then becomes almost empty.

## 2. Choose a data source

Put connection details in `config.dataSources`. Secrets are always referenced by
environment variable name and never written into the config, which is stored in the engine database.

| Type | Use when | Key settings |
|---|---|---|
| `postgres` | You get a read-only DB user (PostgreSQL, or Supabase direct connection) | `connectionStringEnv`, `schema`, `statementTimeoutMs`, `ssl`, `rls: { role, requireUserJwt }` |
| `supabase` | The portal is built on Supabase and you want its RLS to apply per employee | `urlEnv`, `anonKeyEnv`, `schema`, `forwardUserJwt` (default true) |
| `rest` | The ERP has an HTTP API | `baseUrl`, `headers` (values may be `{ "env": "NAME" }`), `forwardUserJwt`, `timeoutMs` |

Every source is **read-only**:

- **postgres:** `BEGIN READ ONLY` transactions, a statement timeout, and validated identifiers with `$n` parameters.
- **supabase:** PostgREST `select` only, with the anon key plus the user's token. Never the service-role key.
- **rest:** GET only.

Create a dedicated read-only database user for the engine, for example:

```sql
CREATE ROLE erp_ai_reader LOGIN PASSWORD '…';
GRANT USAGE ON SCHEMA erp TO erp_ai_reader;
GRANT SELECT ON erp.work_orders, erp.stock_view, erp.customers TO erp_ai_reader;  -- only what is mapped
ALTER ROLE erp_ai_reader SET default_transaction_read_only = on;
```

## 3. Map entities to the client's tables

```json
"entities": {
  "production_jobs": {
    "table": "work_orders",
    "columns": {
      "job_no": "wo_number",
      "product": "item_name",
      "engineer": "assigned_to",
      "quantity": "qty",
      "completed_quantity": "qty_done",
      "start_date": "planned_start",
      "due_date": "planned_end",
      "completed_at": "closed_on",
      "machine": null
    },
    "values": {
      "status": { "pending": ["Open", "New"], "in_progress": ["WIP"], "completed": ["Closed"], "on_hold": ["Hold"], "cancelled": ["Cancelled"] }
    },
    "filter": [{ "column": "plant_code", "value": "PUNE-1" }]
  }
}
```

| Key | Meaning |
|---|---|
| `table` | Table or view, optionally `schema.table`. For SQL sources |
| `path`, `dataPath` | API path and the JSON path to the row array. For REST sources |
| `filterParams` | REST only: pushes date filters down as query parameters, e.g. `{ "order_date:gte": "fromDate" }` |
| `columns` | canonical → physical. Unlisted fields use the canonical name. **`null` means "this system does not have it"**, and the AI then says the information is unavailable instead of guessing |
| `values` | canonical status → the client's codes (one-to-many) |
| `filter` | Static equality filters always applied, e.g. a plant or company code |

Identifiers are validated against `^[A-Za-z_][A-Za-z0-9_$]*$`, and mapping errors are
reported in `GET /api/admin/clients/:id/health` and `GET /api/ai/status → client.configErrors`.

## 4. Enable domains

Each domain powers a group of tools. Enable only what the client has.

```json
"domains": {
  "production": { "type": "mapped", "dataSource": "erp" },
  "processing": { "type": "mapped", "dataSource": "erp" },
  "inventory":  { "type": "mapped", "dataSource": "erp" },
  "purchase":   { "type": "mapped", "dataSource": "erp" },
  "sales":      { "type": "mapped", "dataSource": "crm" },
  "customers":  { "type": "mapped", "dataSource": "crm" },
  "accounts":   { "type": "mapped", "dataSource": "erp" },
  "documents":  { "type": "rest", "baseUrl": "https://dms.client.com/api", "listPath": "/documents", "downloadPath": "/documents/{id}/file" }
}
```

| Domain | Needs entity (+ optional) | Tools |
|---|---|---|
| production | production_jobs (+ processing_sheets) | get_production_jobs, get_delayed_production_jobs, get_production_summary, compare_production_periods, get_engineer_performance, get_machine_performance |
| processing | processing_sheets | get_pending_processing_sheets |
| inventory | inventory_items | get_low_stock_materials, search_inventory |
| purchase | purchase_orders (+ purchase_order_items) | get_purchase_orders (also adds open POs to low-stock answers) |
| sales | sales_orders (+ opportunities, leads) | get_sales_summary, get_sales_pipeline, get_leads |
| customers | customers (+ sales_orders, follow_ups) | search_customers, get_customer_purchase_history, get_follow_up_recommendations |
| accounts | invoices | get_outstanding_payments |

Uploaded documents (`search_documents`, `analyze_document`, `analyze_invoice`, `list_documents`),
reports (`generate_report`) and `propose_data_change` are always available, subject to permissions.
To hide specific tools, use `"disabledTools": ["get_machine_performance"]`.

Other useful settings:

```json
"companyName": "ACME Industries Pvt Ltd",
"timezone": "Asia/Kolkata",
"currency": "INR",
"promptContext": "Job shop. 'WO' = work order. Shifts: A 06-14, B 14-22. Quantities in pieces.",
"suggestedQuestions": ["Which WOs are late?", "Show shortages for tomorrow's plan"]
```

## 5. Register the client and test

```bash
# laptop
npm --prefix backend run client:create -- --file database/clients/acme.client.json --key-name "acme portal" --permissions "ai.*,erp.*,crm.*,accounts.read"

# docker
docker compose exec backend node dist/scripts/create-client.js --file /app/database/clients/acme.client.json --key-name "acme portal" --permissions "ai.*,erp.*,crm.*,accounts.read"
```

The API key is printed **once**. Store it in the portal's secret store. You can also set
`BOOTSTRAP_CLIENT_FILE=/app/database/clients/acme.client.json` so the config is re-applied on
every start, with no key printed, and manage keys through the admin API.

Verify the setup:

```bash
curl -s -H "x-admin-key: $ADMIN_API_KEY" $BASE/api/admin/clients/<id>/health | jq
SMOKE_URL=$BASE SMOKE_API_KEY=erpai_… npm run smoke
```

Then ask the suggested questions and compare a few answers with the ERP screens. Every
answer lists its source table and timestamp, which makes this quick.

## 6. Identity, permissions and RLS

**Effective permissions** are the intersection of:

1. the credential's scope (API key permissions, or the user's membership/role), and
2. the end user's roles or claims (when a user is identified).

Roles map to permissions through defaults (see [api.md → Permissions](api.md#permissions)),
which you can override per client:

```json
"rolePermissions": {
  "supervisor": ["ai.chat", "ai.reports", "erp.production.read", "erp.inventory.read"],
  "accounts_head": ["ai.*", "accounts.read", "crm.customers.read"]
}
```

For JWT users, the role and permission claims are read from configurable paths:

```json
"jwt": {
  "secretEnv": "ACME_SUPABASE_JWT_SECRET",
  "jwksUrl": "https://acme.supabase.co/auth/v1/.well-known/jwks.json",
  "issuer": "https://acme.supabase.co/auth/v1",
  "permissionsClaim": "app_metadata.ai_permissions",
  "roleClaim": "app_metadata.role"
}
```

Use either `secretEnv` (HS256) or `jwksUrl` (RS256/ES256, recommended for new Supabase projects).
A token with no role gets `viewer`.

**Preserving the client's Row Level Security**

- With a `supabase` data source, queries run with the employee's own token, so the client's
  existing RLS policies decide which rows that person sees. A sales rep sees only their customers
  if that is what the portal enforces.
- With a direct `postgres` source to a Supabase database, set `"rls": { "role": "authenticated", "requireUserJwt": true }`.
  The engine then runs `SET LOCAL ROLE authenticated` and sets `request.jwt.claims` from the verified token,
  so `auth.uid()`-based policies keep working.
- Without user tokens (an API key only), data access is limited to what the read-only DB user
  can see. Keep that user's grants narrow.

**Engine-side isolation** is separate from all of the above. Conversations, documents,
vectors, reports and logs are protected by forced RLS on `client_id` in the engine database.

## 7. Connect the portal

### Pattern A: portal backend calls the API (recommended)

The portal's server keeps the API key and calls the engine for the signed-in employee.
Pass the user's token so permissions and RLS follow the person:

```ts
// Express / Next.js route in the client's portal
app.post('/assistant/stream', requireLogin, async (req, res) => {
  const upstream = await fetch(`${process.env.ERP_AI_URL}/api/ai/chat/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ERP_AI_KEY!,          // never sent to the browser
      Authorization: `Bearer ${req.session.accessToken}`, // employee's JWT (verified by the engine)
      // or, without JWTs:  'x-user-id': req.user.id, 'x-user-roles': req.user.role
    },
    body: JSON.stringify(req.body),
  });
  res.status(upstream.status);
  res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  res.end();
});
```

A complete proxy example is in [examples/portal-proxy.ts](examples/portal-proxy.ts).

### Pattern B: embed the bundled UI in an iframe

1. Build or deploy the UI with `VITE_EMBED_ALLOWED_ORIGINS=https://erp.client.com`, and set
   `FRAME_ANCESTORS=https://erp.client.com` so the browser allows the frame.
2. Give the client config a `jwt` section (see above) so the engine can verify the portal's tokens.
3. In the portal page:

```html
<iframe id="erp-ai" src="https://ai.example.com/?embed=1&client=acme" style="width:100%;height:80vh;border:0" allow="clipboard-write"></iframe>
<script>
  const frame = document.getElementById('erp-ai');
  const AI_ORIGIN = 'https://ai.example.com';
  async function sendAuth() {
    const token = await getCurrentUserAccessToken();   // the portal's own session token
    frame.contentWindow.postMessage({ type: 'erp-ai:auth', accessToken: token, clientId: 'acme' }, AI_ORIGIN);
  }
  window.addEventListener('message', (e) => {
    if (e.origin === AI_ORIGIN && e.data?.type === 'erp-ai:ready') sendAuth();
  });
  // Call sendAuth() again whenever the portal refreshes its token.
</script>
```

The token travels only by `postMessage` to the exact origin, never in the URL. It is held in
memory, not localStorage. The UI then calls the API with `Authorization: Bearer` + `x-client-id`.
To match the portal's theme, post `{ type: 'erp-ai:theme', theme: 'dark' }`.
See [examples/embed.html](examples/embed.html).

### Pattern C: users open the AI site directly

- **Engine Supabase project:** set `SUPABASE_JWT_SECRET` or `SUPABASE_JWKS_URL`, build the UI with
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and add members:
  `POST /api/admin/clients/:id/users { "userId": "<auth uid>", "role": "manager" }`.
  Users sign in under **Settings**.
- **Internal kiosk or trusted device:** paste a narrowly scoped API key in **Settings**. Never publish a
  bundle that contains a key.

## 8. Custom adapters

When a mapping cannot describe the system (stored procedures, SOAP, nightly file drops,
multiple databases), write a small adapter that implements the domain interface in
`backend/src/adapters/interfaces/*.adapter.ts`, then register it in
`backend/src/adapters/custom/index.ts`:

```ts
registerCustomAdapter('acme-production', (options, env) => new AcmeProductionAdapter(options, env));
```

```json
"domains": { "production": { "type": "custom", "adapter": "acme-production", "options": { "dsnEnv": "ACME_SQLSERVER_DSN" } } }
```

A working example ships with the engine: **`csv-inventory`**, which reads stock from a CSV or Excel
export. Its "as of" time is the file's modification time, so stale exports are obvious to users.
See `backend/src/adapters/custom/csv-inventory.adapter.ts` and its spec.

Rules: read-only, parameterized, secrets from env, honest `asOf` and `source`. Tools, permissions,
audit logging, charts and reports work automatically on top of any adapter.

## 9. Go-live checklist

- [ ] `NODE_ENV=production`, `AUTH_MODE=mixed` (or `api_key`/`supabase`). The dev mode is refused in production.
- [ ] The engine DB uses `erp_ai_app` for `DATABASE_URL` (RLS enforced), and the admin URL is used only for migrations.
- [ ] The client data source uses a dedicated **read-only** user with only the mapped tables granted.
- [ ] Strong random `ADMIN_API_KEY` and `DOWNLOAD_SIGNING_SECRET`. API keys are scoped and stored server-side.
- [ ] Ollama is not reachable from outside (no published port, firewall checked).
- [ ] HTTPS in front of the UI/API (cloud compose override, or the client's reverse proxy with buffering off for `/api`).
- [ ] `CORS_ORIGINS` and `FRAME_ANCESTORS` list only the client's portal origins.
- [ ] No sample data: `SEED_SAMPLE_DATA` is unset and the demo client is not registered.
- [ ] Backups are scheduled (`pg_dump` of the engine DB plus the `ai-storage` volume). See [deployment.md](deployment.md#backups).
- [ ] The smoke test passes, and a few answers were compared with the ERP screens.
