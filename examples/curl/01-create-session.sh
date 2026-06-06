#!/usr/bin/env bash
# Create a new session (master key required).
# Stores resulting api key into examples/.session for downstream scripts.
set -euo pipefail

: "${WAPI_BASE_URL:=http://localhost:3000}"
: "${WAPI_MASTER_KEY:?set WAPI_MASTER_KEY env var}"

NAME="${1:-demo}"

curl -fsS -X POST "$WAPI_BASE_URL/v1/sessions" \
  -H "Authorization: Bearer $WAPI_MASTER_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"$NAME\"}" | tee examples/.session
echo
