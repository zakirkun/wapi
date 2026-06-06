#!/usr/bin/env bash
# Register webhook URL with selected events.
set -euo pipefail
: "${WAPI_BASE_URL:=http://localhost:3000}"
API_KEY=$(jq -r .apiKey < examples/.session)
URL="${1:?usage: 05-register-webhook.sh <url>}"

curl -fsS -X POST "$WAPI_BASE_URL/v1/webhooks" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"url\":\"$URL\",\"events\":[\"message.received\",\"message.ack\",\"campaign.target.update\"]}"
echo
