#!/usr/bin/env bash
# Create a draft campaign with two targets and start it.
set -euo pipefail
: "${WAPI_BASE_URL:=http://localhost:3000}"
API_KEY=$(jq -r .apiKey < examples/.session)
TO1="${1:?usage: 06-create-campaign.sh <jid1> [jid2]}"
TO2="${2:-}"

TARGETS="[{\"toJid\":\"$TO1\",\"vars\":{\"name\":\"A\"}}"
if [ -n "$TO2" ]; then
  TARGETS="$TARGETS,{\"toJid\":\"$TO2\",\"vars\":{\"name\":\"B\"}}"
fi
TARGETS="$TARGETS]"

CAMPAIGN=$(curl -fsS -X POST "$WAPI_BASE_URL/v1/campaigns" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"demo\",\"inlineBody\":\"Hi {{name}}\",\"inlineType\":\"TEXT\",\"targets\":$TARGETS}")

CAMPAIGN_ID=$(echo "$CAMPAIGN" | jq -r .id)
echo "campaign $CAMPAIGN_ID created"

curl -fsS -X POST "$WAPI_BASE_URL/v1/campaigns/$CAMPAIGN_ID/start" \
  -H "Authorization: Bearer $API_KEY"
echo
