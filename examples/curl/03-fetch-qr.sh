#!/usr/bin/env bash
# Fetch QR PNG. Re-run until pairing completes.
set -euo pipefail
: "${WAPI_BASE_URL:=http://localhost:3000}"
SESSION_ID=$(jq -r .id < examples/.session)
API_KEY=$(jq -r .apiKey < examples/.session)
mkdir -p examples/tmp
curl -fsS "$WAPI_BASE_URL/v1/sessions/$SESSION_ID/qr" \
  -H "Authorization: Bearer $API_KEY" \
  -o examples/tmp/qr.png
echo "wrote examples/tmp/qr.png"
