#!/usr/bin/env bash
# Example calls against a running ERP Personal AI API.
#   BASE=http://localhost:3000 KEY=erpai_... bash docs/examples/curl.sh
# In AUTH_MODE=dev (laptop) KEY may be left empty.
set -euo pipefail
BASE=${BASE:-http://localhost:3000}
AUTH=()
[ -n "${KEY:-}" ] && AUTH=(-H "x-api-key: $KEY")
ROOT=$(cd "$(dirname "$0")/../.." && pwd)

echo "== status"
curl -s "${AUTH[@]}" "$BASE/api/ai/status" | head -c 400; echo

echo "== chat (complete answer)"
curl -s "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "$BASE/api/ai/chat" \
  -d '{"message":"Which materials are below minimum stock?"}' | head -c 600; echo

echo "== chat (streaming SSE)"
curl -sN "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "$BASE/api/ai/chat/stream" \
  -d '{"message":"Which production jobs are delayed?"}' | grep '^event:' | sort | uniq -c

echo "== upload a document"
DOC=$(curl -s "${AUTH[@]}" -X POST "$BASE/api/ai/documents" \
  -F "file=@$ROOT/tests/fixtures/sop-quality-inspection.md" -F category=sop -F tags=quality)
echo "$DOC" | head -c 300; echo

echo "== ask the documents"
curl -s "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "$BASE/api/ai/documents/query" \
  -d '{"question":"How many pieces are inspected per batch?"}' | head -c 500; echo

echo "== conversations"
curl -s "${AUTH[@]}" "$BASE/api/ai/conversations?limit=3" | head -c 400; echo

echo "== report (PDF) and download"
URL=$(curl -s "${AUTH[@]}" -H 'Content-Type: application/json' -X POST "$BASE/api/ai/reports" \
  -d '{"type":"production_monthly","format":"pdf","period":"this_month"}' | sed -E 's/.*"downloadUrl":"([^"]+)".*/\1/')
curl -s -o /tmp/production_monthly.pdf "$BASE$URL" && echo "saved /tmp/production_monthly.pdf"
