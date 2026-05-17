# One Prompt, Whole Company

A Slack-native AI agent organization toolkit. Type one prompt in Slack — your AI company handles the rest.

```
/agent-org build me a landing page for my SaaS
```

An orchestrator agent reads your request, selects the right specialists, runs them in parallel, and posts back structured results — all inside Slack.

---

## How it works

1. You type `/agent-org <your request>` in any Slack channel
2. The CEO agent classifies your task and selects 1-4 specialists
3. Each specialist agent (Researcher, Coder, Designer, etc.) works in parallel
4. Results appear in Slack as each agent finishes
5. The CEO posts a final executive summary with next steps

---

## Prerequisites (5 minutes)

You need accounts and keys from three services:

| Service | What you need | Where to get it |
|---------|--------------|-----------------|
| **Slack** | Bot Token + Signing Secret | [api.slack.com](https://api.slack.com/apps) → Create App |
| **Anthropic** | API Key | [console.anthropic.com](https://console.anthropic.com) |
| **Cloudflare** | Account (free tier works) + Wrangler CLI | [dash.cloudflare.com](https://dash.cloudflare.com) |

**Install Wrangler:**
```bash
npm install -g wrangler
wrangler login
```

---

## Install in 3 steps

### Step 1 — Clone and run the installer

```bash
git clone <this-repo>
cd one-prompt-company
./install.sh
```

The installer will:
- Check your prerequisites
- Ask for your API keys
- Create a Cloudflare D1 database
- Deploy the Worker to Cloudflare
- Print your Worker URL

### Step 2 — Add to Slack

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → your app
2. Navigate to **Slash Commands** in the sidebar
3. Click **Create New Command** and fill in:
   - **Command:** `/agent-org`
   - **Request URL:** `https://one-prompt-company.<your-subdomain>.workers.dev/slack/events`
   - **Description:** `Run your AI agent organization on any task`
   - **Usage Hint:** `[your request]`
4. Save, then reinstall the app to your workspace

**Required Slack OAuth scopes** (set under OAuth & Permissions):
- `commands` — to receive slash commands
- `chat:write` — to post messages (if using chat.postMessage instead of response_url)

### Step 3 — Test it

```
/agent-org hello world
```

You should see an immediate acknowledgment, then agent results appearing in your channel over the next 30-90 seconds depending on which agents are selected.

**More test prompts:**
```
/agent-org research our top 5 SaaS competitors
/agent-org write a cold email sequence for B2B outreach
/agent-org build a TypeScript function that validates email addresses
/agent-org design a dashboard for a SaaS analytics product
/agent-org create a deployment plan for a Next.js app on Vercel
```

---

## The 8 agents

| Agent | Model | What it does |
|-------|-------|-------------|
| **CEO** | claude-sonnet-4-6 | Orchestrates — classifies tasks, assigns agents, synthesizes |
| **Researcher** | claude-opus-4-7 | Deep research, competitive analysis, market intelligence |
| **Coder** | claude-sonnet-4-6 | Writes production-ready code in any language |
| **Designer** | claude-sonnet-4-6 | UI/UX recommendations, design systems, accessibility |
| **Reviewer** | claude-haiku-4-5 | QA, code review, proofreading |
| **Copywriter** | claude-sonnet-4-6 | Marketing copy, emails, social content |
| **Deployer** | claude-haiku-4-5 | Deployment plans, CI/CD configs, infrastructure |
| **Analyst** | claude-sonnet-4-6 | Data analysis, metrics, business recommendations |

The CEO selects 1-4 agents per request based on what your prompt needs. It never runs all 8 at once — that would be expensive and slow.

---

## How to customize agents

Each agent is defined in `agents/<name>.yaml`. Edit the YAML, then redeploy.

**Example — make the Copywriter more formal:**

```yaml
# agents/copywriter.yaml
system_prompt: |
  You are a senior B2B copywriter specializing in enterprise SaaS.
  Tone: professional, data-driven, no slang.
  ...
```

Then redeploy:
```bash
npm run deploy
```

**What you can change per agent:**
- `system_prompt` — the agent's instructions and personality
- `model` — swap to a cheaper/faster/better model (see Anthropic docs)
- `max_tokens` — response length limit
- `trigger_keywords` — hints to the CEO for when to select this agent

**What you cannot change** (without TypeScript edits):
- Adding entirely new agent types requires editing `src/agents.ts` and `src/types.ts`

---

## How to add a new agent

1. Create `agents/myagent.yaml` following the same format as existing agents
2. Add the definition to `src/agents.ts` in the `AGENTS` object:

```typescript
myagent: {
  id: 'myagent',
  name: 'My Agent',
  role: 'What this agent does',
  model: 'claude-sonnet-4-6',
  systemPrompt: `Your system prompt here.`,
  tools: [],
  triggerKeywords: ['keyword1', 'keyword2'],
  maxTokens: 4096,
},
```

3. Redeploy: `npm run deploy`

The CEO will automatically consider your new agent when classifying tasks.

---

## Cost estimates

Costs depend entirely on how often you use it and which agents run. Here are realistic scenarios:

### Light usage (5 runs/day, avg 2 agents/run)

| Model | Tokens/run | Cost/run | Monthly |
|-------|-----------|----------|---------|
| claude-sonnet-4-6 | ~3,000 | ~$0.009 | ~$1.35 |
| claude-opus-4-7 | ~5,000 | ~$0.075 | ~$11.25 |
| claude-haiku-4-5 | ~2,000 | ~$0.0006 | ~$0.09 |

**Estimated total: ~$5-15/month** for light usage.

### Heavy usage (50 runs/day)

**Estimated total: ~$50-150/month** — still far cheaper than hiring.

### Cloudflare costs

- **Workers:** Free tier covers 100,000 requests/day. You'll never hit it.
- **D1:** Free tier covers 5 million reads/day. You'll never hit it.
- **Paid plan:** $5/month if you exceed free limits (unlikely).

### How to reduce costs

1. **Use lighter models for simple tasks** — edit reviewer and deployer to use `claude-haiku-4-5-20251001`
2. **Reduce `max_tokens`** in agent definitions for shorter tasks
3. **Restrict which agents run** by tightening `trigger_keywords`

---

## Troubleshooting

### `/agent-org` responds with "Invalid signature"

Your `SLACK_SIGNING_SECRET` in `wrangler.toml` doesn't match your Slack app. Get it from:
api.slack.com → Your App → Basic Information → Signing Secret

Redeploy after fixing: `npm run deploy`

### No response after the initial acknowledgment

The orchestration is running but failing silently. Check logs:

```bash
wrangler tail --name one-prompt-company
```

Common causes:
- `ANTHROPIC_API_KEY` is invalid or over quota
- D1 database wasn't created or schema not applied (run `schema.sql` manually)
- Claude model name is wrong (check [Anthropic docs](https://docs.anthropic.com/en/docs/models-overview) for current model IDs)

### Slack shows "This URL did not respond" during setup

Your Worker URL is wrong in the slash command config, or the Worker isn't deployed. Test it:

```bash
curl https://one-prompt-company.<your-subdomain>.workers.dev/health
# Should return: {"status":"ok","service":"one-prompt-company",...}
```

### "D1_ERROR: no such table: runs"

The schema wasn't applied. Run:
```bash
wrangler d1 execute agent-org-db --remote --file=schema.sql
```

### Agent results are truncated in Slack

Slack has a 3,000 character limit per block. Long outputs are automatically truncated at 2,900 chars. This is by design. If you need full output, the complete text is stored in D1 and can be queried:

```bash
wrangler d1 execute agent-org-db --remote \
  --command "SELECT output FROM agent_results WHERE run_id = 'run_XXXXX' AND agent_id = 'coder'"
```

---

## Development

### Run locally

```bash
npm run dev
```

Wrangler will start a local server at `http://localhost:8787`. Use [ngrok](https://ngrok.com) or [cloudflared tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/) to expose it to Slack for local testing.

### Type-check without deploying

```bash
npm run type-check
```

### Deploy dry-run (build only, no upload)

```bash
npm run dry-run
```

### Test a single agent directly

```bash
curl -X POST https://one-prompt-company.<your-subdomain>.workers.dev/agent/run \
  -H "Authorization: Bearer <your-anthropic-api-key>" \
  -H "Content-Type: application/json" \
  -d '{"agentId": "coder", "prompt": "write a TypeScript function to validate email addresses"}'
```

### Query run history

```bash
# List recent runs
wrangler d1 execute agent-org-db --remote \
  --command "SELECT id, prompt, status, agents_used, created_at FROM runs ORDER BY created_at DESC LIMIT 10"

# Get agent results for a specific run
wrangler d1 execute agent-org-db --remote \
  --command "SELECT agent_id, tokens_used, duration_ms FROM agent_results WHERE run_id = 'run_XXXXX'"
```

---

## File structure

```
one-prompt-company/
├── src/
│   ├── index.ts          ← Cloudflare Worker entry point (Hono router)
│   ├── orchestrator.ts   ← Task classification + parallel agent execution
│   ├── agents.ts         ← Agent definitions + runAgent() function
│   ├── slack.ts          ← Slack Block Kit formatter + API calls
│   └── types.ts          ← Shared TypeScript interfaces
├── agents/               ← Customizable agent personas (edit these)
│   ├── ceo.yaml
│   ├── researcher.yaml
│   ├── coder.yaml
│   ├── designer.yaml
│   ├── reviewer.yaml
│   ├── copywriter.yaml
│   ├── deployer.yaml
│   └── analyst.yaml
├── schema.sql            ← D1 database schema
├── install.sh            ← One-command setup script
├── wrangler.toml         ← Cloudflare Worker config (generated by installer)
├── package.json
└── tsconfig.json
```

---

## Support

- Check logs: `wrangler tail --name one-prompt-company`
- Anthropic status: [status.anthropic.com](https://status.anthropic.com)
- Cloudflare Workers docs: [developers.cloudflare.com/workers](https://developers.cloudflare.com/workers)
- Slack API docs: [api.slack.com](https://api.slack.com)
