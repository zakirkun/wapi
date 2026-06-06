#!/usr/bin/env bash
set -euo pipefail
: "${WAPI_BASE_URL:=http://localhost:3000}"
SESSION_ID=$(jq -r .id < examples/.session)
API_KEY=$(jq -r .apiKey < examples/.session)

curl -fsS -X POST "$WAPI_BASE_URL/v1/sessions/$SESSION_ID/start" \
  -H "Authorization: Bearer $API_KEY"
echo
