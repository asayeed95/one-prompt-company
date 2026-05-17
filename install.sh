#!/usr/bin/env bash
set -euo pipefail

# ──────────────────────────────────────────────
# One Prompt, Whole Company — Setup Script
# ──────────────────────────────────────────────

BOLD='\033[1m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_step() { echo -e "\n${BOLD}$1${NC}"; }
print_ok()   { echo -e "${GREEN}✓${NC} $1"; }
print_warn() { echo -e "${YELLOW}⚠${NC}  $1"; }
print_err()  { echo -e "${RED}✗${NC} $1"; }

echo ""
echo "╔═══════════════════════════════════════════╗"
echo "║   One Prompt, Whole Company — Setup       ║"
echo "╚═══════════════════════════════════════════╝"
echo ""

# ── 1. Check prerequisites ──────────────────

print_step "Step 1/5 — Checking prerequisites"

check_cmd() {
  if command -v "$1" &>/dev/null; then
    print_ok "$1 found ($(command -v "$1"))"
  else
    print_err "$1 not found. Install it first: $2"
    exit 1
  fi
}

check_cmd node   "https://nodejs.org"
check_cmd npm    "https://nodejs.org"
check_cmd wrangler "npm install -g wrangler  (then run: wrangler login)"

NODE_VER=$(node --version | sed 's/v//')
NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 18 ]; then
  print_err "Node.js 18+ required (found $NODE_VER). Upgrade at https://nodejs.org"
  exit 1
fi
print_ok "Node.js $NODE_VER"

# Check wrangler is authenticated
if ! wrangler whoami &>/dev/null; then
  print_err "Wrangler is not authenticated. Run: wrangler login"
  exit 1
fi
print_ok "Wrangler authenticated"

# ── 2. Collect credentials ──────────────────

print_step "Step 2/5 — Credentials"
echo "You'll need:"
echo "  - Slack Bot Token      (api.slack.com → Your App → OAuth & Permissions)"
echo "  - Slack Signing Secret (api.slack.com → Your App → Basic Information)"
echo "  - Anthropic API Key    (console.anthropic.com → API Keys)"
echo "  - Cloudflare Account ID (dash.cloudflare.com → right sidebar)"
echo ""

read -rp "Slack Bot Token (xoxb-...): "           SLACK_BOT_TOKEN
read -rp "Slack Signing Secret: "                  SLACK_SIGNING_SECRET
read -rp "Anthropic API Key (sk-ant-...): "        ANTHROPIC_API_KEY
read -rp "Cloudflare Account ID: "                 CF_ACCOUNT_ID

if [[ -z "$SLACK_BOT_TOKEN" || -z "$SLACK_SIGNING_SECRET" || -z "$ANTHROPIC_API_KEY" || -z "$CF_ACCOUNT_ID" ]]; then
  print_err "All fields are required."
  exit 1
fi

# Basic format checks
if [[ ! "$SLACK_BOT_TOKEN" == xoxb-* ]]; then
  print_warn "Slack Bot Token doesn't start with 'xoxb-' — double-check it"
fi
if [[ ! "$ANTHROPIC_API_KEY" == sk-ant-* ]]; then
  print_warn "Anthropic API Key doesn't start with 'sk-ant-' — double-check it"
fi

# ── 3. Configure wrangler.toml ──────────────

print_step "Step 3/5 — Creating D1 database and configuring wrangler.toml"

# Create D1 database (ignore "already exists" error)
echo "Creating D1 database 'agent-org-db'..."
DB_OUTPUT=$(wrangler d1 create agent-org-db 2>&1 || true)
echo "$DB_OUTPUT"

# Extract database_id from creation output
DB_ID=$(echo "$DB_OUTPUT" | grep -oE '"[0-9a-f-]{36}"' | head -1 | tr -d '"' || true)

if [ -z "$DB_ID" ]; then
  # Database already existed — fetch its ID from the list
  echo "Database may already exist — fetching from list..."
  DB_ID=$(wrangler d1 list 2>/dev/null | grep "agent-org-db" | grep -oE '[0-9a-f-]{36}' | head -1 || true)
fi

if [ -z "$DB_ID" ]; then
  print_warn "Could not auto-detect D1 database ID."
  read -rp "Please enter the database_id manually (from 'wrangler d1 list'): " DB_ID
fi

print_ok "D1 database ID: $DB_ID"

# Write wrangler.toml with all config populated
cat > wrangler.toml <<TOML
name = "one-prompt-company"
main = "src/index.ts"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]
account_id = "${CF_ACCOUNT_ID}"

[vars]
SLACK_BOT_TOKEN = "${SLACK_BOT_TOKEN}"
SLACK_SIGNING_SECRET = "${SLACK_SIGNING_SECRET}"
ANTHROPIC_API_KEY = "${ANTHROPIC_API_KEY}"

[[d1_databases]]
binding = "DB"
database_name = "agent-org-db"
database_id = "${DB_ID}"
TOML

print_ok "wrangler.toml written"

# Apply database schema
echo "Applying D1 schema..."
wrangler d1 execute agent-org-db --remote --file=schema.sql
print_ok "D1 schema applied"

# ── 4. Install & deploy ─────────────────────

print_step "Step 4/5 — Installing dependencies and deploying"

npm install
print_ok "npm install complete"

DEPLOY_OUTPUT=$(wrangler deploy 2>&1)
echo "$DEPLOY_OUTPUT"

WORKER_URL=$(echo "$DEPLOY_OUTPUT" | grep -oE 'https://[a-z0-9-]+\.workers\.dev' | head -1 || true)

if [ -z "$WORKER_URL" ]; then
  print_warn "Could not auto-detect Worker URL. Check https://dash.cloudflare.com"
  WORKER_URL="https://one-prompt-company.<your-subdomain>.workers.dev"
else
  print_ok "Deployed to: $WORKER_URL"

  # Quick health check
  echo "Running health check..."
  HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "${WORKER_URL}/health" || true)
  if [ "$HTTP_STATUS" = "200" ]; then
    print_ok "Health check passed (HTTP 200)"
  else
    print_warn "Health check returned HTTP $HTTP_STATUS — the Worker may still be propagating"
  fi
fi

# ── 5. Slack setup instructions ─────────────

print_step "Step 5/5 — Add to Slack"

SLACK_ENDPOINT="${WORKER_URL}/slack/events"

echo ""
echo "╔═══════════════════════════════════════════════════════════════════╗"
echo "║  Setup complete! Final steps in the Slack API dashboard:          ║"
echo "╟───────────────────────────────────────────────────────────────────╢"
echo "║  1. Go to: https://api.slack.com/apps → Your App                  ║"
echo "║  2. Click 'Slash Commands' in the left sidebar                    ║"
echo "║  3. Click 'Create New Command'                                    ║"
echo "║  4. Set:                                                           ║"
echo "║     Command:     /agent-org                                       ║"
echo "║     Request URL: ${SLACK_ENDPOINT}"
echo "║     Description: Run your AI agent organization on any task       ║"
echo "║     Usage Hint:  [your request]                                   ║"
echo "║  5. Save → reinstall app to your workspace                        ║"
echo "║                                                                    ║"
echo "║  Test it in Slack:                                                ║"
echo "║    /agent-org build me a landing page for my SaaS                ║"
echo "╚════════════════════════════════════════════════════════════════════╝"
echo ""
echo "Worker URL: ${WORKER_URL}"
echo "Health:     ${WORKER_URL}/health"
echo ""
