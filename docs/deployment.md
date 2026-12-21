# Deployment

There are three modes, all using the same code. A deployment carries its own database, models
and storage, so once it is running the client never depends on your laptop.

| | 1. Development | 2. Client local | 3. Cloud |
|---|---|---|---|
| Runs on | Your laptop | A server or PC at the client's site | A VPS/VM you or the client rent |
| Start | `npm run dev` | `docker compose up -d --build` | `docker compose -f docker-compose.yml -f docker-compose.cloud.yml up -d --build` |
| Env template | `.env.example` | `deploy/production.env.example` | `deploy/production.env.example` (+ `DOMAIN`) |
| Auth | `dev` (no login) | `mixed` | `mixed` |
| TLS | none | the client's proxy, or LAN HTTP | automatic (Caddy + Let's Encrypt) |
| Data leaves site? | n/a | **never**; the internet is needed only to download models once | only to your cloud VM |

## Hardware sizing

| Load | Chat model | CPU / RAM | GPU | Typical answer time* |
|---|---|---|---|---|
| Pilot, 1–5 users | `qwen2.5:3b` | 4 cores / 8 GB | none | 5–15 s |
| Small team, 5–20 users | `qwen2.5:7b` (default) | 8 cores / 16 GB | none | 10–30 s |
| Department, 20–100 users | `qwen2.5:7b` or `qwen2.5:14b` | 8+ cores / 32 GB | 8–16 GB VRAM | 2–6 s |
| Larger | `qwen2.5:14b`/`32b` | 16 cores / 64 GB | 24 GB+ VRAM | 2–5 s |

\*These are rough figures for a question that uses one data lookup. Data lookups themselves take milliseconds.
Disk: about 5 GB for the 7B model plus the embedding model, the database, and uploaded documents.
With `AI_TOOL_ROUTER=prefetch` (the default), common ERP questions skip one model round-trip, which matters most on CPU.

Embeddings use `nomic-embed-text` (768 dimensions). Changing the embedding model to one with a
different dimension needs a migration of `ai_document_chunks.embedding` and a re-index.

## Mode 1: Development (laptop)

See the [README quick start](../README.md#quick-start-developer-laptop). In summary:

```bash
npm run setup && cp .env.example .env
npm run db:up                 # PostgreSQL + pgvector on 127.0.0.1:5432
ollama pull qwen2.5:7b && ollama pull nomic-embed-text
npm run db:migrate && npm run db:seed
npm run dev                   # UI http://localhost:5173 · API docs http://localhost:3000/api/docs
```

`npm run dev:mock` uses a built-in mock model instead of Ollama (for UI and integration work).

## Mode 2: Client local server

Requirements:

- Linux (Ubuntu 22.04+/Debian 12) or Windows/macOS with Docker Desktop.
- Docker Engine 24+ with Compose v2.24+.
- Internet access only for the first build and model download.

```bash
git clone <your repo> erp-personal-ai && cd erp-personal-ai
cp deploy/production.env.example .env
# Fill in: POSTGRES_PASSWORD, APP_DB_PASSWORD, ADMIN_API_KEY, DOWNLOAD_SIGNING_SECRET
#   openssl rand -base64 32
# Add the client's connection variables (e.g. ACME_ERP_DATABASE_URL=...) and BOOTSTRAP_CLIENT_FILE.
cp my-client.json database/clients/acme.client.json
docker compose up -d --build
docker compose logs -f ollama-init    # first run: downloads the models (~5 GB)
docker compose logs -f backend        # migrations, client registration, start-up
```

The UI and API are served on `http://127.0.0.1:8080`. To reach it from other machines on
the LAN, set `HTTP_BIND=0.0.0.0`, and put the client's existing reverse proxy or HTTPS
in front if they have one. Create an API key for the portal:

```bash
docker compose exec backend node dist/scripts/create-client.js --file /app/database/clients/acme.client.json \
  --key-name "acme portal" --permissions "ai.*,erp.*,crm.*,accounts.read"
SMOKE_URL=http://127.0.0.1:8080 SMOKE_API_KEY=erpai_… npm run smoke   # needs Node on the host, or run from any machine
```

**GPU (NVIDIA).** Install the NVIDIA Container Toolkit, then:

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

**Fully offline sites.** Build the images and pull the models on a connected machine, then move them across:

```bash
docker compose build && docker save erp-personal-ai-backend erp-personal-ai-frontend pgvector/pgvector:pg16 ollama/ollama | gzip > images.tgz
docker run --rm -v erp-personal-ai_ollama-models:/m -v "$PWD":/b alpine tar czf /b/models.tgz -C /m .
```

On the offline server, `docker load < images.tgz`, restore the volume with the reverse `tar`,
and set `OCR_LANG_PATH` if OCR is enabled.

## Mode 3: Cloud

On a VM with ports 80 and 443 open and a DNS `A` record pointing to it:

```bash
cp deploy/production.env.example .env   # also set DOMAIN=ai.example.com, ACME_EMAIL=ops@example.com, DEPLOYMENT_MODE=cloud
docker compose -f docker-compose.yml -f docker-compose.cloud.yml up -d --build
```

Caddy obtains and renews certificates automatically and streams SSE without buffering.
Only ports 80 and 443 are published. PostgreSQL, Ollama and the API stay on private networks.

- **One VM per client:** the strongest isolation, and the simplest for compliance.
- **One shared VM for several clients:** register each client separately. Engine data is isolated by RLS,
  and each client's ERP is reached through its own data-source config and credentials.

**Using Supabase (or another managed Postgres) for the engine database.** Enable `vector` and
`pgcrypto` in the project, then point the backend at it and stop using the bundled `db` service:

```bash
# .env
DATABASE_URL=postgresql://erp_ai_app.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
DATABASE_ADMIN_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
DATABASE_SSL=true
```

Then create the login once (in the SQL editor): `ALTER ROLE erp_ai_app WITH LOGIN PASSWORD '…';`.
Run this after the first migration has created the role. The backend's `environment:` block in
`docker-compose.yml` sets `DATABASE_URL` and `DATABASE_ADMIN_URL` to the bundled database, so
remove those two lines, or use a small override file, when you use a managed database.

## Operations

### Backups

```bash
# engine database
docker compose exec -T db pg_dump -U postgres -Fc erp_ai > backup/erp_ai_$(date +%F).dump
# uploaded documents + generated reports
docker run --rm -v erp-personal-ai_ai-storage:/s -v "$PWD/backup":/b alpine tar czf /b/storage_$(date +%F).tgz -C /s .
```

To restore: `docker compose exec -T db pg_restore -U postgres -d erp_ai --clean < file.dump`, and untar the storage volume.
The models do not need backing up, because they can be downloaded again.

### Upgrades

```bash
git pull
docker compose up -d --build     # migrations run automatically at start (advisory-locked, each applied once)
```

### Changing the model

Set `OLLAMA_CHAT_MODEL` in `.env`, then run `docker compose up -d ollama-init backend`.
`ollama-init` pulls the new model.

### Monitoring

- `GET /api/health`: liveness, for uptime monitors.
- `GET /api/ai/status`: model, database and data-source health (needs credentials).
- Container health checks are built in (`docker compose ps`).
- The **Activity log** page, or `GET /api/ai/activity`, records every AI action.

### Security notes

- Never publish Ollama's port 11434. None of the compose files do.
- Keep `ADMIN_API_KEY` off client machines, and rotate API keys with the admin API.
- Uploaded files and generated reports live in the `ai-storage` volume. Include it in the client's data-retention policy.
- `SEED_SAMPLE_DATA` and `docker-compose.dev.yml` are for demos only. The seed refuses to run with `NODE_ENV=production`.
