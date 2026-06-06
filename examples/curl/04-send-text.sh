#!/usr/bin/env bash
set -euo pipefail
: "${WAPI_BASE_URL:=http://localhost:3000}"
API_KEY=$(jq -r .apiKey < examples/.session)
TO="${1:?usage: 04-send-text.sh <to-jid> [body]}"
BODY="${2:-hello from wapi}"

curl -fsS -X POST "$WAPI_BASE_URL/v1/messages/text" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"to\":\"$TO\",\"body\":\"$BODY\"}"
echo
