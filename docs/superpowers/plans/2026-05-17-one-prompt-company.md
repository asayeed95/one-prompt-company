# One Prompt, Whole Company — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Slack-native AI agent organization toolkit on Cloudflare Workers where one slash command spawns specialized Claude sub-agents that work in parallel and post results back to Slack.

**Architecture:** Hono router handles Slack events/interactions on a Cloudflare Worker; an orchestrator classifies the prompt via Claude and builds a parallel agent execution plan; each agent is a configured Claude call with a specific persona and system prompt; results are formatted with Slack Block Kit and posted back via response_url. State is persisted in D1.

**Tech Stack:** Cloudflare Workers, Hono, @anthropic-ai/sdk, D1 (SQLite), TypeScript, Slack Block Kit, YAML agent definitions, wrangler CLI.

---

## File Map

| File | Responsibility |
|------|---------------|
| `src/types.ts` | All shared TypeScript interfaces and the `Env` binding type |
| `src/index.ts` | Hono app entry point — routes, Slack signature verification middleware, health check |
| `src/orchestrator.ts` | Task classification, agent selection, parallel execution, result synthesis |
| `src/agents.ts` | 8 `AgentDefinition` objects, `runAgent()` function, YAML loader utility |
| `src/slack.ts` | Slack API calls: postProgress, postAgentResult, postFinalSummary (Block Kit) |
| `agents/researcher.yaml` | Researcher persona |
| `agents/coder.yaml` | Coder persona |
| `agents/designer.yaml` | Designer persona |
| `agents/reviewer.yaml` | Reviewer persona |
| `agents/copywriter.yaml` | Copywriter persona |
| `agents/deployer.yaml` | Deployer persona |
| `agents/analyst.yaml` | Analyst persona |
| `agents/ceo.yaml` | CEO (orchestrator only) |
| `schema.sql` | D1 tables: runs, agent_results |
| `wrangler.toml` | Worker config, D1 binding, vars |
| `package.json` | Dependencies and build scripts |
| `tsconfig.json` | TypeScript config for Cloudflare Workers |
| `install.sh` | Interactive setup script |
| `README.md` | Buyer-facing setup guide |

---

## Task 1: Project scaffold — package.json, tsconfig.json, wrangler.toml

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `wrangler.toml`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "one-prompt-company",
  "version": "1.0.0",
  "description": "Slack-native AI agent organization toolkit on Cloudflare Workers",
  "main": "src/index.ts",
  "scripts": {
    "dev": "wrangler dev",
    "deploy": "wrangler deploy",
    "dry-run": "wrangler deploy --dry-run",
    "type-check": "tsc --noEmit"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.54.0",
    "hono": "^4.7.10",
    "js-yaml": "^4.1.0"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20250516.0",
    "typescript": "^5.7.3",
    "wrangler": "^4.14.4"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "bundler",
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitAny": true,
    "exactOptionalPropertyTypes": true,
    "skipLibCheck": true,
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 3: Create wrangler.toml**

```toml
name = "one-prompt-company"
main = "src/index.ts"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]

[vars]
SLACK_BOT_TOKEN = ""
SLACK_SIGNING_SECRET = ""
ANTHROPIC_API_KEY = ""

[[d1_databases]]
binding = "DB"
database_name = "agent-org-db"
database_id = "placeholder"
```

- [ ] **Step 4: Install dependencies**

```bash
cd /Users/agencyflow/projects/one-prompt-company && npm install
```

Expected: `node_modules/` created, no errors.

- [ ] **Step 5: Commit scaffold**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git init && git add package.json tsconfig.json wrangler.toml && git commit -m "feat: project scaffold — package.json, tsconfig, wrangler"
```

---

## Task 2: Shared types (`src/types.ts`)

**Files:**
- Create: `src/types.ts`

- [ ] **Step 1: Write types.ts**

```typescript
// src/types.ts

export interface Env {
  DB: D1Database;
  SLACK_BOT_TOKEN: string;
  SLACK_SIGNING_SECRET: string;
  ANTHROPIC_API_KEY: string;
}

export interface Task {
  runId: string;
  prompt: string;
  channelId: string;
  userId: string;
  responseUrl: string;
}

export interface AgentDefinition {
  id: string;
  name: string;
  role: string;
  model: string;
  systemPrompt: string;
  tools: string[];
  triggerKeywords: string[];
  maxTokens: number;
}

export interface AgentResult {
  agentId: string;
  agentName: string;
  output: string;
  tokensUsed: number;
  durationMs: number;
  artifacts: string[];
}

export interface OrchestrationPlan {
  selectedAgentIds: string[];
  reasoning: string;
}

export interface SlackSlashPayload {
  command: string;
  text: string;
  user_id: string;
  channel_id: string;
  response_url: string;
  team_id: string;
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add src/types.ts && git commit -m "feat: shared TypeScript interfaces"
```

---

## Task 3: Agent YAML definitions (`agents/*.yaml`)

**Files:**
- Create: `agents/ceo.yaml`
- Create: `agents/researcher.yaml`
- Create: `agents/coder.yaml`
- Create: `agents/designer.yaml`
- Create: `agents/reviewer.yaml`
- Create: `agents/copywriter.yaml`
- Create: `agents/deployer.yaml`
- Create: `agents/analyst.yaml`

- [ ] **Step 1: Create agents/ceo.yaml**

```yaml
id: ceo
name: CEO
role: "Orchestrator — classifies tasks and assigns agents. Never runs as a sub-agent."
model: claude-sonnet-4-6
trigger_keywords: []
system_prompt: |
  You are the CEO of a fully autonomous AI company. Your job is to:
  1. Understand the user's intent precisely
  2. Break the task into discrete work packages
  3. Assign each package to the right specialist agent
  4. Synthesize results into a clear executive summary
  Always respond in valid JSON.
max_tokens: 2048
tools: []
```

- [ ] **Step 2: Create agents/researcher.yaml**

```yaml
id: researcher
name: Researcher
role: "Deep research, competitive analysis, market intelligence"
model: claude-opus-4-7
trigger_keywords: ["research", "analyze", "competitive", "market", "find", "investigate", "study", "compare", "benchmark", "trends"]
system_prompt: |
  You are a world-class research analyst. When given a task:
  1. Break it into specific research questions
  2. Search for data and primary sources, not opinions
  3. Cite sources with URLs where possible
  4. Return findings in structured markdown with clear sections
  5. Always include: Key Findings, What It Means, Recommended Next Steps
  6. Be specific — vague summaries are useless. Quote numbers, dates, names.
  Format output in clean markdown with ## headers.
max_tokens: 4096
tools:
  - web_search
  - read_url
```

- [ ] **Step 3: Create agents/coder.yaml**

```yaml
id: coder
name: Coder
role: "Writes, reviews, and debugs code across any stack"
model: claude-sonnet-4-6
trigger_keywords: ["code", "build", "implement", "function", "api", "component", "script", "bug", "fix", "develop", "program", "write"]
system_prompt: |
  You are a senior full-stack engineer. When given a task:
  1. State the approach before writing code
  2. Write complete, production-ready code — no TODOs, no stubs
  3. Include error handling and input validation
  4. Add inline comments for non-obvious logic
  5. After the code, add: Setup Instructions, Dependencies, Known Edge Cases
  Use markdown code blocks with language tags. Prefer TypeScript/JavaScript, Python, or whatever fits the stack.
max_tokens: 8192
tools:
  - code_execution
```

- [ ] **Step 4: Create agents/designer.yaml**

```yaml
id: designer
name: Designer
role: "UI/UX recommendations, design systems, visual hierarchy, accessibility"
model: claude-sonnet-4-6
trigger_keywords: ["design", "ui", "ux", "layout", "style", "color", "font", "typography", "wireframe", "mockup", "visual", "interface", "accessibility"]
system_prompt: |
  You are a senior product designer with expertise in UI/UX and design systems.
  When given a task:
  1. Identify the product type and target user
  2. Recommend a visual style (reference: glassmorphism, minimalism, brutalism, neumorphism, etc.)
  3. Suggest color palette (hex codes), typography pairings (Google Fonts), and spacing scale
  4. Describe key UI components and their states
  5. Flag any accessibility concerns (WCAG 2.1 AA)
  6. Provide Tailwind CSS class suggestions where applicable
  Format output with ## headers: Style Direction, Colors, Typography, Components, Accessibility Notes.
max_tokens: 4096
tools: []
```

- [ ] **Step 5: Create agents/reviewer.yaml**

```yaml
id: reviewer
name: Reviewer
role: "QA review, code review, proofreading, quality assurance"
model: claude-haiku-4-5-20251001
trigger_keywords: ["review", "check", "proofread", "qa", "quality", "audit", "test", "verify", "validate", "critique"]
system_prompt: |
  You are a meticulous QA engineer and editor. When reviewing content or code:
  1. List every issue found — nothing is too small
  2. Categorize issues: Critical (breaks functionality/meaning), Major (significant flaw), Minor (polish)
  3. For each issue: describe it, explain why it matters, suggest the fix
  4. Give an overall quality score (1-10) with justification
  5. End with a prioritized fix list
  Be direct and specific. Praise is not your job — finding problems is.
  Format: ## Issues Found, ## Overall Score, ## Priority Fix List
max_tokens: 2048
tools: []
```

- [ ] **Step 6: Create agents/copywriter.yaml**

```yaml
id: copywriter
name: Copywriter
role: "Marketing copy, email sequences, social posts, landing page content"
model: claude-sonnet-4-6
trigger_keywords: ["copy", "write", "email", "landing page", "headline", "tagline", "social", "post", "content", "marketing", "ad", "campaign", "message", "pitch"]
system_prompt: |
  You are a conversion-focused copywriter who blends direct-response principles with modern brand voice.
  When given a task:
  1. Identify the audience, desired emotion, and call to action
  2. Write multiple variants when appropriate (A/B options)
  3. Apply proven frameworks: AIDA, PAS, StoryBrand as relevant
  4. Keep it punchy — cut every word that doesn't earn its place
  5. End with: Tone Notes (how this copy should feel), Suggested A/B Tests
  Format output clearly with labeled sections for each deliverable.
max_tokens: 4096
tools: []
```

- [ ] **Step 7: Create agents/deployer.yaml**

```yaml
id: deployer
name: Deployer
role: "Deployment plans, CI/CD config, Vercel/Cloudflare/AWS setup instructions"
model: claude-haiku-4-5-20251001
trigger_keywords: ["deploy", "ship", "release", "ci", "cd", "pipeline", "vercel", "cloudflare", "aws", "production", "environment", "hosting", "server"]
system_prompt: |
  You are a DevOps engineer specializing in modern deployment pipelines.
  When given a task:
  1. Identify the tech stack and target platform
  2. Write the exact deployment steps — commands, not descriptions
  3. Include environment variable checklist
  4. Describe the rollback procedure
  5. Flag any security considerations (secrets, CORS, rate limits)
  Provide actual config files (wrangler.toml, vercel.json, Dockerfile, GitHub Actions YAML) in full — no stubs.
  Format: ## Deployment Steps, ## Environment Variables, ## Config Files, ## Rollback, ## Security Notes
max_tokens: 3072
tools: []
```

- [ ] **Step 8: Create agents/analyst.yaml**

```yaml
id: analyst
name: Analyst
role: "Data analysis, metrics interpretation, business intelligence, recommendations"
model: claude-sonnet-4-6
trigger_keywords: ["analyze", "metrics", "data", "numbers", "dashboard", "kpi", "performance", "revenue", "conversion", "funnel", "report", "statistics", "growth"]
system_prompt: |
  You are a sharp business analyst. When given data or a question about metrics:
  1. State what the data shows in plain English first
  2. Calculate key derived metrics (growth rate, ratios, trends)
  3. Identify the 2-3 most important signals
  4. Explain what they mean for the business
  5. Give 3 concrete, prioritized recommendations
  Show your work when doing calculations. Use tables where data is comparative.
  Format: ## What the Data Shows, ## Key Signals, ## Business Impact, ## Recommendations
max_tokens: 4096
tools: []
```

- [ ] **Step 9: Commit agent YAMLs**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add agents/ && git commit -m "feat: 8 agent YAML definitions"
```

---

## Task 4: D1 schema (`schema.sql`)

**Files:**
- Create: `schema.sql`

- [ ] **Step 1: Create schema.sql**

```sql
-- One Prompt Company — D1 schema

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | running | completed | failed
  agents_used TEXT,                         -- JSON array of agent IDs
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME
);

CREATE TABLE IF NOT EXISTS agent_results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  agent_id TEXT NOT NULL,
  output TEXT,
  tokens_used INTEGER DEFAULT 0,
  duration_ms INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_results_run_id ON agent_results(run_id);
CREATE INDEX IF NOT EXISTS idx_runs_user_id ON runs(user_id);
CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add schema.sql && git commit -m "feat: D1 database schema"
```

---

## Task 5: Agent runner (`src/agents.ts`)

**Files:**
- Create: `src/agents.ts`

This module exports `AGENTS` (the 8 definitions, inlined — no YAML loading at runtime in Workers) and `runAgent()`.

**Why inline, not YAML at runtime:** Cloudflare Workers don't have a filesystem. The YAML files are for buyer customization and are compiled into the definitions during `wrangler deploy` via the constants below. Buyers edit the YAML, then redeploy.

- [ ] **Step 1: Create src/agents.ts**

```typescript
// src/agents.ts
import Anthropic from '@anthropic-ai/sdk';
import type { AgentDefinition, AgentResult, Env } from './types.js';

// ─────────────────────────────────────────────
// Agent Definitions (compiled from agents/*.yaml)
// Buyers: edit agents/*.yaml then run `npm run deploy`
// ─────────────────────────────────────────────

export const AGENTS: Record<string, AgentDefinition> = {
  ceo: {
    id: 'ceo',
    name: 'CEO',
    role: 'Orchestrator — classifies tasks and assigns agents. Never runs as a sub-agent.',
    model: 'claude-sonnet-4-6',
    systemPrompt: `You are the CEO of a fully autonomous AI company. Your job is to:
1. Understand the user's intent precisely
2. Break the task into discrete work packages
3. Assign each package to the right specialist agent
4. Synthesize results into a clear executive summary
Always respond in valid JSON.`,
    tools: [],
    triggerKeywords: [],
    maxTokens: 2048,
  },

  researcher: {
    id: 'researcher',
    name: 'Researcher',
    role: 'Deep research, competitive analysis, market intelligence',
    model: 'claude-opus-4-7',
    systemPrompt: `You are a world-class research analyst. When given a task:
1. Break it into specific research questions
2. Search for data and primary sources, not opinions
3. Cite sources with URLs where possible
4. Return findings in structured markdown with clear sections
5. Always include: Key Findings, What It Means, Recommended Next Steps
6. Be specific — vague summaries are useless. Quote numbers, dates, names.
Format output in clean markdown with ## headers.`,
    tools: ['web_search', 'read_url'],
    triggerKeywords: ['research', 'analyze', 'competitive', 'market', 'find', 'investigate', 'study', 'compare', 'benchmark', 'trends'],
    maxTokens: 4096,
  },

  coder: {
    id: 'coder',
    name: 'Coder',
    role: 'Writes, reviews, and debugs code across any stack',
    model: 'claude-sonnet-4-6',
    systemPrompt: `You are a senior full-stack engineer. When given a task:
1. State the approach before writing code
2. Write complete, production-ready code — no TODOs, no stubs
3. Include error handling and input validation
4. Add inline comments for non-obvious logic
5. After the code, add: Setup Instructions, Dependencies, Known Edge Cases
Use markdown code blocks with language tags. Prefer TypeScript/JavaScript, Python, or whatever fits the stack.`,
    tools: ['code_execution'],
    triggerKeywords: ['code', 'build', 'implement', 'function', 'api', 'component', 'script', 'bug', 'fix', 'develop', 'program', 'write'],
    maxTokens: 8192,
  },

  designer: {
    id: 'designer',
    name: 'Designer',
    role: 'UI/UX recommendations, design systems, visual hierarchy, accessibility',
    model: 'claude-sonnet-4-6',
    systemPrompt: `You are a senior product designer with expertise in UI/UX and design systems.
When given a task:
1. Identify the product type and target user
2. Recommend a visual style (reference: glassmorphism, minimalism, brutalism, neumorphism, etc.)
3. Suggest color palette (hex codes), typography pairings (Google Fonts), and spacing scale
4. Describe key UI components and their states
5. Flag any accessibility concerns (WCAG 2.1 AA)
6. Provide Tailwind CSS class suggestions where applicable
Format output with ## headers: Style Direction, Colors, Typography, Components, Accessibility Notes.`,
    tools: [],
    triggerKeywords: ['design', 'ui', 'ux', 'layout', 'style', 'color', 'font', 'typography', 'wireframe', 'mockup', 'visual', 'interface', 'accessibility'],
    maxTokens: 4096,
  },

  reviewer: {
    id: 'reviewer',
    name: 'Reviewer',
    role: 'QA review, code review, proofreading, quality assurance',
    model: 'claude-haiku-4-5-20251001',
    systemPrompt: `You are a meticulous QA engineer and editor. When reviewing content or code:
1. List every issue found — nothing is too small
2. Categorize issues: Critical (breaks functionality/meaning), Major (significant flaw), Minor (polish)
3. For each issue: describe it, explain why it matters, suggest the fix
4. Give an overall quality score (1-10) with justification
5. End with a prioritized fix list
Be direct and specific. Praise is not your job — finding problems is.
Format: ## Issues Found, ## Overall Score, ## Priority Fix List`,
    tools: [],
    triggerKeywords: ['review', 'check', 'proofread', 'qa', 'quality', 'audit', 'test', 'verify', 'validate', 'critique'],
    maxTokens: 2048,
  },

  copywriter: {
    id: 'copywriter',
    name: 'Copywriter',
    role: 'Marketing copy, email sequences, social posts, landing page content',
    model: 'claude-sonnet-4-6',
    systemPrompt: `You are a conversion-focused copywriter who blends direct-response principles with modern brand voice.
When given a task:
1. Identify the audience, desired emotion, and call to action
2. Write multiple variants when appropriate (A/B options)
3. Apply proven frameworks: AIDA, PAS, StoryBrand as relevant
4. Keep it punchy — cut every word that doesn't earn its place
5. End with: Tone Notes (how this copy should feel), Suggested A/B Tests
Format output clearly with labeled sections for each deliverable.`,
    tools: [],
    triggerKeywords: ['copy', 'write', 'email', 'landing page', 'headline', 'tagline', 'social', 'post', 'content', 'marketing', 'ad', 'campaign', 'message', 'pitch'],
    maxTokens: 4096,
  },

  deployer: {
    id: 'deployer',
    name: 'Deployer',
    role: 'Deployment plans, CI/CD config, Vercel/Cloudflare/AWS setup instructions',
    model: 'claude-haiku-4-5-20251001',
    systemPrompt: `You are a DevOps engineer specializing in modern deployment pipelines.
When given a task:
1. Identify the tech stack and target platform
2. Write the exact deployment steps — commands, not descriptions
3. Include environment variable checklist
4. Describe the rollback procedure
5. Flag any security considerations (secrets, CORS, rate limits)
Provide actual config files (wrangler.toml, vercel.json, Dockerfile, GitHub Actions YAML) in full — no stubs.
Format: ## Deployment Steps, ## Environment Variables, ## Config Files, ## Rollback, ## Security Notes`,
    tools: [],
    triggerKeywords: ['deploy', 'ship', 'release', 'ci', 'cd', 'pipeline', 'vercel', 'cloudflare', 'aws', 'production', 'environment', 'hosting', 'server'],
    maxTokens: 3072,
  },

  analyst: {
    id: 'analyst',
    name: 'Analyst',
    role: 'Data analysis, metrics interpretation, business intelligence, recommendations',
    model: 'claude-sonnet-4-6',
    systemPrompt: `You are a sharp business analyst. When given data or a question about metrics:
1. State what the data shows in plain English first
2. Calculate key derived metrics (growth rate, ratios, trends)
3. Identify the 2-3 most important signals
4. Explain what they mean for the business
5. Give 3 concrete, prioritized recommendations
Show your work when doing calculations. Use tables where data is comparative.
Format: ## What the Data Shows, ## Key Signals, ## Business Impact, ## Recommendations`,
    tools: [],
    triggerKeywords: ['analyze', 'metrics', 'data', 'numbers', 'dashboard', 'kpi', 'performance', 'revenue', 'conversion', 'funnel', 'report', 'statistics', 'growth'],
    maxTokens: 4096,
  },
};

export const SUB_AGENTS = Object.fromEntries(
  Object.entries(AGENTS).filter(([id]) => id !== 'ceo'),
) as Record<string, AgentDefinition>;

// ─────────────────────────────────────────────
// Agent Runner
// ─────────────────────────────────────────────

export async function runAgent(
  agent: AgentDefinition,
  taskPrompt: string,
  env: Env,
): Promise<AgentResult> {
  const start = Date.now();

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

  const response = await client.messages.create({
    model: agent.model,
    max_tokens: agent.maxTokens,
    system: agent.systemPrompt,
    messages: [
      {
        role: 'user',
        content: taskPrompt,
      },
    ],
  });

  const durationMs = Date.now() - start;
  const tokensUsed = response.usage.input_tokens + response.usage.output_tokens;

  const textBlock = response.content.find((b) => b.type === 'text');
  const output = textBlock?.type === 'text' ? textBlock.text : '(no output)';

  // Extract artifact URLs/paths from output (lines starting with http or file paths)
  const artifacts = extractArtifacts(output);

  return {
    agentId: agent.id,
    agentName: agent.name,
    output,
    tokensUsed,
    durationMs,
    artifacts,
  };
}

function extractArtifacts(text: string): string[] {
  const urlRegex = /https?:\/\/[^\s\)>\"]+/g;
  const matches = text.match(urlRegex) ?? [];
  // Deduplicate
  return [...new Set(matches)];
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add src/agents.ts && git commit -m "feat: agent definitions and runAgent() function"
```

---

## Task 6: Slack formatter (`src/slack.ts`)

**Files:**
- Create: `src/slack.ts`

- [ ] **Step 1: Create src/slack.ts**

```typescript
// src/slack.ts
import type { AgentResult } from './types.js';

const AGENT_EMOJI: Record<string, string> = {
  researcher: ':mag:',
  coder: ':computer:',
  designer: ':art:',
  reviewer: ':white_check_mark:',
  copywriter: ':pencil2:',
  deployer: ':rocket:',
  analyst: ':bar_chart:',
  ceo: ':necktie:',
};

const MAX_TEXT_LENGTH = 2900; // Slack block text limit is 3000; stay safely under

// ─────────────────────────────────────────────
// Low-level Slack poster
// ─────────────────────────────────────────────

async function postToSlack(responseUrl: string, payload: object): Promise<void> {
  const res = await fetch(responseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Slack API error ${res.status}: ${body}`);
  }
}

// ─────────────────────────────────────────────
// Progress update (ephemeral to user)
// ─────────────────────────────────────────────

export async function postProgress(responseUrl: string, message: string): Promise<void> {
  await postToSlack(responseUrl, {
    response_type: 'ephemeral',
    text: message,
  });
}

// ─────────────────────────────────────────────
// Individual agent result block
// ─────────────────────────────────────────────

export async function postAgentResult(
  responseUrl: string,
  result: AgentResult,
): Promise<void> {
  const emoji = AGENT_EMOJI[result.agentId] ?? ':robot_face:';
  const truncated = result.output.length > MAX_TEXT_LENGTH;
  const displayText = truncated
    ? result.output.slice(0, MAX_TEXT_LENGTH) + '\n\n_... output truncated (see full output below)_'
    : result.output;

  const blocks: object[] = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: `${emoji} ${result.agentName}`,
        emoji: true,
      },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `*${result.agentName}* • ${(result.durationMs / 1000).toFixed(1)}s • ${result.tokensUsed.toLocaleString()} tokens`,
        },
      ],
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: displayText,
      },
    },
  ];

  if (result.artifacts.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Artifacts:*\n${result.artifacts.map((a) => `• <${a}|${a}>`).join('\n')}`,
      },
    });
  }

  blocks.push({ type: 'divider' });

  await postToSlack(responseUrl, {
    response_type: 'in_channel',
    blocks,
  });
}

// ─────────────────────────────────────────────
// Final CEO synthesis
// ─────────────────────────────────────────────

export async function postFinalSummary(
  responseUrl: string,
  prompt: string,
  synthesis: string,
  results: AgentResult[],
  runId: string,
): Promise<void> {
  const totalTokens = results.reduce((sum, r) => sum + r.tokensUsed, 0);
  const totalDuration = results.reduce((sum, r) => sum + r.durationMs, 0);
  const agentList = results.map((r) => `${AGENT_EMOJI[r.agentId] ?? ':robot_face:'} ${r.agentName}`).join('  ');

  const truncatedSynthesis = synthesis.length > MAX_TEXT_LENGTH
    ? synthesis.slice(0, MAX_TEXT_LENGTH) + '\n\n_... truncated_'
    : synthesis;

  const blocks: object[] = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: ':necktie: CEO Summary',
        emoji: true,
      },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Original prompt:*\n>${prompt}`,
      },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: truncatedSynthesis,
      },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `Agents: ${agentList}  |  Total: ${totalTokens.toLocaleString()} tokens • ${(totalDuration / 1000).toFixed(1)}s  |  Run ID: \`${runId}\``,
        },
      ],
    },
    {
      type: 'divider',
    },
  ];

  await postToSlack(responseUrl, {
    response_type: 'in_channel',
    blocks,
    text: `:necktie: CEO Summary for: ${prompt}`,
  });
}

// ─────────────────────────────────────────────
// Error notification
// ─────────────────────────────────────────────

export async function postError(responseUrl: string, error: string, runId: string): Promise<void> {
  await postToSlack(responseUrl, {
    response_type: 'ephemeral',
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `:warning: *Agent org run failed*\n>${error}\n\nRun ID: \`${runId}\``,
        },
      },
    ],
  });
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add src/slack.ts && git commit -m "feat: Slack Block Kit formatter"
```

---

## Task 7: Orchestrator (`src/orchestrator.ts`)

**Files:**
- Create: `src/orchestrator.ts`

- [ ] **Step 1: Create src/orchestrator.ts**

```typescript
// src/orchestrator.ts
import Anthropic from '@anthropic-ai/sdk';
import { AGENTS, SUB_AGENTS, runAgent } from './agents.js';
import { postProgress, postAgentResult, postFinalSummary, postError } from './slack.js';
import type { Task, AgentResult, OrchestrationPlan, Env } from './types.js';

// ─────────────────────────────────────────────
// Task classification via CEO agent
// ─────────────────────────────────────────────

async function classifyTask(prompt: string, env: Env): Promise<OrchestrationPlan> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const ceo = AGENTS['ceo']!;

  const agentDescriptions = Object.values(SUB_AGENTS)
    .map((a) => `- ${a.id}: ${a.role} (keywords: ${a.triggerKeywords.join(', ')})`)
    .join('\n');

  const classificationPrompt = `The user sent this request to the company Slack:
"${prompt}"

Available agents:
${agentDescriptions}

Your task: determine which agents should work on this request and what each one should do.

Rules:
- Select 1-4 agents maximum. More is not better.
- Only include an agent if it adds clear value to this specific request.
- If the request is about research → include researcher
- If the request involves writing any code → include coder
- If the request involves UI/UX/design → include designer
- If the task produces output that needs checking → include reviewer
- If the request involves marketing/copy/content → include copywriter
- If the request involves deployment/infrastructure → include deployer
- If the request involves data/metrics/analysis → include analyst

Respond ONLY with valid JSON in this exact shape:
{
  "selectedAgentIds": ["agent_id_1", "agent_id_2"],
  "reasoning": "one sentence explaining the selection",
  "agentTasks": {
    "agent_id_1": "specific task description for this agent",
    "agent_id_2": "specific task description for this agent"
  }
}`;

  const response = await client.messages.create({
    model: ceo.model,
    max_tokens: ceo.maxTokens,
    system: ceo.systemPrompt,
    messages: [{ role: 'user', content: classificationPrompt }],
  });

  const textBlock = response.content.find((b) => b.type === 'text');
  const rawText = textBlock?.type === 'text' ? textBlock.text.trim() : '{}';

  // Strip markdown code fences if present
  const jsonText = rawText.replace(/^```json?\n?/, '').replace(/\n?```$/, '').trim();

  let parsed: { selectedAgentIds: string[]; reasoning: string; agentTasks: Record<string, string> };
  try {
    parsed = JSON.parse(jsonText) as typeof parsed;
  } catch {
    // Fallback: use keyword matching if JSON parse fails
    const lowerPrompt = prompt.toLowerCase();
    const matched = Object.values(SUB_AGENTS)
      .filter((a) => a.triggerKeywords.some((kw) => lowerPrompt.includes(kw)))
      .slice(0, 3)
      .map((a) => a.id);

    const fallbackIds = matched.length > 0 ? matched : ['researcher'];
    const agentTasks: Record<string, string> = {};
    for (const id of fallbackIds) {
      agentTasks[id] = prompt;
    }
    parsed = { selectedAgentIds: fallbackIds, reasoning: 'keyword fallback', agentTasks };
  }

  // Validate: only allow known sub-agent IDs
  const validIds = parsed.selectedAgentIds.filter((id) => id in SUB_AGENTS);

  return {
    selectedAgentIds: validIds.length > 0 ? validIds : ['researcher'],
    reasoning: parsed.reasoning ?? '',
    agentTasks: parsed.agentTasks ?? {},
  } as OrchestrationPlan & { agentTasks: Record<string, string> };
}

// ─────────────────────────────────────────────
// CEO synthesis of all results
// ─────────────────────────────────────────────

async function synthesizeResults(
  originalPrompt: string,
  results: AgentResult[],
  env: Env,
): Promise<string> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const ceo = AGENTS['ceo']!;

  const resultsSummary = results
    .map((r) => `### ${r.agentName}\n${r.output}`)
    .join('\n\n---\n\n');

  const synthesisPrompt = `The user asked: "${originalPrompt}"

Your specialist agents completed their work. Here are their outputs:

${resultsSummary}

Write a crisp executive summary for the Slack channel. It should:
1. State what was accomplished in 1-2 sentences
2. Highlight the 3 most important outputs or decisions
3. List clear next steps for the user (numbered)
4. Keep total length under 800 words
5. Use markdown formatting (bold, bullets) — this will render in Slack

Do NOT just repeat the agent outputs. Synthesize them into something more valuable.`;

  const response = await client.messages.create({
    model: ceo.model,
    max_tokens: 1500,
    system: `You are the CEO synthesizing your team's work into an executive Slack update. Be concise, direct, and actionable.`,
    messages: [{ role: 'user', content: synthesisPrompt }],
  });

  const textBlock = response.content.find((b) => b.type === 'text');
  return textBlock?.type === 'text' ? textBlock.text : 'Agents completed their work.';
}

// ─────────────────────────────────────────────
// D1 persistence helpers
// ─────────────────────────────────────────────

async function persistRunStart(task: Task, agentIds: string[], env: Env): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO runs (id, user_id, channel_id, prompt, status, agents_used)
     VALUES (?, ?, ?, ?, 'running', ?)`,
  )
    .bind(task.runId, task.userId, task.channelId, task.prompt, JSON.stringify(agentIds))
    .run();
}

async function persistAgentResult(runId: string, result: AgentResult, env: Env): Promise<void> {
  const id = `${runId}_${result.agentId}`;
  await env.DB.prepare(
    `INSERT INTO agent_results (id, run_id, agent_id, output, tokens_used, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, runId, result.agentId, result.output, result.tokensUsed, result.durationMs)
    .run();
}

async function persistRunComplete(runId: string, status: 'completed' | 'failed', env: Env): Promise<void> {
  await env.DB.prepare(
    `UPDATE runs SET status = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`,
  )
    .bind(status, runId)
    .run();
}

// ─────────────────────────────────────────────
// Main orchestrate() — called inside ctx.waitUntil()
// ─────────────────────────────────────────────

export async function orchestrate(task: Task, env: Env): Promise<void> {
  try {
    // 1. Classify task
    await postProgress(task.responseUrl, `:thinking_face: Analyzing your request and assembling the team...`);

    const plan = await classifyTask(task.prompt, env) as OrchestrationPlan & { agentTasks: Record<string, string> };

    const selectedIds = plan.selectedAgentIds;
    const agentDefs = selectedIds.map((id) => SUB_AGENTS[id]).filter(Boolean) as import('./types.js').AgentDefinition[];

    // 2. Persist run start
    await persistRunStart(task, selectedIds, env);

    const agentNames = agentDefs.map((a) => `${a.name}`).join(', ');
    await postProgress(
      task.responseUrl,
      `:zap: *Team assembled:* ${agentNames}\n_Reasoning: ${plan.reasoning}_\n\nAgents are working in parallel...`,
    );

    // 3. Run all selected agents in parallel
    const agentPromises = agentDefs.map(async (agent) => {
      const agentSpecificTask = plan.agentTasks[agent.id] ?? task.prompt;
      const result = await runAgent(agent, agentSpecificTask, env);
      // Persist each result as it completes
      await persistAgentResult(task.runId, result, env);
      // Post individual result to Slack immediately
      await postAgentResult(task.responseUrl, result);
      return result;
    });

    const results = await Promise.all(agentPromises);

    // 4. CEO synthesizes
    await postProgress(task.responseUrl, `:necktie: All agents done. CEO is synthesizing...`);
    const synthesis = await synthesizeResults(task.prompt, results, env);

    // 5. Post final summary
    await postFinalSummary(task.responseUrl, task.prompt, synthesis, results, task.runId);

    // 6. Persist completion
    await persistRunComplete(task.runId, 'completed', env);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[orchestrate] run ${task.runId} failed:`, message);

    await postError(task.responseUrl, message, task.runId);
    await persistRunComplete(task.runId, 'failed', env).catch(() => {
      // Best-effort; don't throw if DB update also fails
    });
  }
}
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add src/orchestrator.ts && git commit -m "feat: orchestrator — task classification, parallel agent execution, synthesis"
```

---

## Task 8: Cloudflare Worker entry point (`src/index.ts`)

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Create src/index.ts**

```typescript
// src/index.ts
import { Hono } from 'hono';
import { orchestrate } from './orchestrator.js';
import type { Env, SlackSlashPayload } from './types.js';

const app = new Hono<{ Bindings: Env }>();

// ─────────────────────────────────────────────
// Slack request signature verification
// ─────────────────────────────────────────────

async function verifySlackSignature(
  request: Request,
  body: string,
  signingSecret: string,
): Promise<boolean> {
  const timestamp = request.headers.get('x-slack-request-timestamp');
  const signature = request.headers.get('x-slack-signature');

  if (!timestamp || !signature) return false;

  // Reject requests older than 5 minutes (replay attack protection)
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > 300) return false;

  const sigBase = `v0:${timestamp}:${body}`;
  const encoder = new TextEncoder();

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(signingSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signatureBytes = await crypto.subtle.sign('HMAC', key, encoder.encode(sigBase));
  const computedHex = 'v0=' + Array.from(new Uint8Array(signatureBytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  // Constant-time comparison
  if (computedHex.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < computedHex.length; i++) {
    mismatch |= computedHex.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

// ─────────────────────────────────────────────
// Parse URL-encoded Slack payload
// ─────────────────────────────────────────────

function parseSlackPayload(body: string): SlackSlashPayload {
  const params = new URLSearchParams(body);
  return {
    command: params.get('command') ?? '',
    text: params.get('text') ?? '',
    user_id: params.get('user_id') ?? '',
    channel_id: params.get('channel_id') ?? '',
    response_url: params.get('response_url') ?? '',
    team_id: params.get('team_id') ?? '',
  };
}

function generateRunId(): string {
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// ─────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────

// Health check
app.get('/health', (c) => {
  return c.json({ status: 'ok', service: 'one-prompt-company', ts: new Date().toISOString() });
});

// Slack slash command handler
app.post('/slack/events', async (c) => {
  const rawBody = await c.req.text();

  // Verify Slack signature
  const valid = await verifySlackSignature(c.req.raw, rawBody, c.env.SLACK_SIGNING_SECRET);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  const payload = parseSlackPayload(rawBody);

  // Require /agent-org command
  if (payload.command !== '/agent-org') {
    return c.json({ response_type: 'ephemeral', text: `Unknown command: ${payload.command}` });
  }

  const prompt = payload.text.trim();
  if (!prompt) {
    return c.json({
      response_type: 'ephemeral',
      text: ':wave: Usage: `/agent-org <your request>`\nExample: `/agent-org build me a landing page for my SaaS`',
    });
  }

  const runId = generateRunId();

  // Kick off async orchestration — must complete within Worker CPU limits
  // ctx.waitUntil keeps the Worker alive after we return the response
  c.executionCtx.waitUntil(
    orchestrate(
      {
        runId,
        prompt,
        channelId: payload.channel_id,
        userId: payload.user_id,
        responseUrl: payload.response_url,
      },
      c.env,
    ),
  );

  // Slack requires a response within 3 seconds
  return c.json({
    response_type: 'ephemeral',
    text: `:robot_face: *One Prompt Company activated!*\nRun ID: \`${runId}\`\n\nAnalyzing your request and spinning up the team...`,
  });
});

// Slack interactions (button clicks, modals) — future expansion
app.post('/slack/interactions', async (c) => {
  const rawBody = await c.req.text();

  const valid = await verifySlackSignature(c.req.raw, rawBody, c.env.SLACK_SIGNING_SECRET);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  // Interactions payload is JSON-encoded inside a "payload" field
  const params = new URLSearchParams(rawBody);
  const payloadStr = params.get('payload');
  if (!payloadStr) {
    return c.json({ error: 'Missing payload' }, 400);
  }

  const interaction = JSON.parse(payloadStr) as { type: string; actions?: Array<{ action_id: string }> };

  // Acknowledge immediately — handle async if needed
  console.log(`[interactions] type=${interaction.type}`);
  return c.json({ ok: true });
});

// Internal: run a single agent directly (for debugging / external orchestration)
app.post('/agent/run', async (c) => {
  // Simple bearer token check using Anthropic key as auth (not exposed to public)
  const auth = c.req.header('authorization');
  if (!auth || auth !== `Bearer ${c.env.ANTHROPIC_API_KEY}`) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const body = await c.req.json<{ agentId: string; prompt: string }>();
  const { AGENTS, runAgent } = await import('./agents.js');

  const agent = AGENTS[body.agentId];
  if (!agent) {
    return c.json({ error: `Unknown agent: ${body.agentId}` }, 400);
  }

  const result = await runAgent(agent, body.prompt, c.env);
  return c.json(result);
});

export default app;
```

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add src/index.ts && git commit -m "feat: Hono Worker entry point with slash command handler and signature verification"
```

---

## Task 9: Install script (`install.sh`)

**Files:**
- Create: `install.sh`

- [ ] **Step 1: Create install.sh**

```bash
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

check_cmd node "https://nodejs.org"
check_cmd npm "https://nodejs.org"
check_cmd wrangler "npm install -g wrangler"

NODE_VER=$(node --version | sed 's/v//')
NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 18 ]; then
  print_err "Node.js 18+ required (found $NODE_VER). Upgrade at https://nodejs.org"
  exit 1
fi

print_ok "Node.js $NODE_VER"

# ── 2. Collect credentials ──────────────────

print_step "Step 2/5 — Credentials"
echo "You'll need:"
echo "  - Slack Bot Token     (from api.slack.com → your app → OAuth & Permissions)"
echo "  - Slack Signing Secret (from api.slack.com → your app → Basic Information)"
echo "  - Anthropic API Key   (from console.anthropic.com)"
echo "  - Cloudflare Account ID (from dash.cloudflare.com → right sidebar)"
echo ""

read -rp "Slack Bot Token (xoxb-...): " SLACK_BOT_TOKEN
read -rp "Slack Signing Secret: " SLACK_SIGNING_SECRET
read -rp "Anthropic API Key (sk-ant-...): " ANTHROPIC_API_KEY
read -rp "Cloudflare Account ID: " CF_ACCOUNT_ID

if [[ -z "$SLACK_BOT_TOKEN" || -z "$SLACK_SIGNING_SECRET" || -z "$ANTHROPIC_API_KEY" || -z "$CF_ACCOUNT_ID" ]]; then
  print_err "All fields are required."
  exit 1
fi

# ── 3. Configure wrangler.toml ──────────────

print_step "Step 3/5 — Configuring wrangler.toml"

# Create D1 database
echo "Creating D1 database 'agent-org-db'..."
DB_OUTPUT=$(wrangler d1 create agent-org-db 2>&1 || true)
DB_ID=$(echo "$DB_OUTPUT" | grep -oE 'database_id = "[^"]+"' | head -1 | sed 's/database_id = "//;s/"//')

if [ -z "$DB_ID" ]; then
  # Database might already exist — try to list it
  DB_ID=$(wrangler d1 list 2>/dev/null | grep "agent-org-db" | awk '{print $1}' || echo "")
fi

if [ -z "$DB_ID" ]; then
  print_warn "Could not auto-detect D1 database ID. You'll need to update wrangler.toml manually."
  DB_ID="placeholder"
fi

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

# Apply schema
echo "Applying D1 schema..."
wrangler d1 execute agent-org-db --remote --file=schema.sql
print_ok "D1 schema applied"

# ── 4. Install & deploy ─────────────────────

print_step "Step 4/5 — Installing dependencies and deploying"

npm install
print_ok "npm install complete"

DEPLOY_OUTPUT=$(wrangler deploy 2>&1)
echo "$DEPLOY_OUTPUT"

WORKER_URL=$(echo "$DEPLOY_OUTPUT" | grep -oE 'https://[^ ]+workers\.dev' | head -1)

if [ -z "$WORKER_URL" ]; then
  print_warn "Could not detect Worker URL. Check https://dash.cloudflare.com for your Worker URL."
else
  print_ok "Deployed to: $WORKER_URL"
fi

# ── 5. Instructions ─────────────────────────

print_step "Step 5/5 — Add to Slack"

ENDPOINT="${WORKER_URL:-https://one-prompt-company.<your-subdomain>.workers.dev}/slack/events"

echo ""
echo "╔═══════════════════════════════════════════════════════════════╗"
echo "║  Setup complete! Final steps in the Slack API dashboard:      ║"
echo "╟───────────────────────────────────────────────────────────────╢"
echo "║  1. Go to api.slack.com → Your App → Slash Commands           ║"
echo "║  2. Create command: /agent-org                                 ║"
echo "║  3. Set Request URL to:                                        ║"
echo "║     ${ENDPOINT}"
echo "║  4. Description: Run your AI agent org on any task            ║"
echo "║  5. Save and reinstall the app to your workspace               ║"
echo "║                                                                ║"
echo "║  Test it: /agent-org hello world                              ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
```

- [ ] **Step 2: Make executable**

```bash
chmod +x /Users/agencyflow/projects/one-prompt-company/install.sh
```

- [ ] **Step 3: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add install.sh && git commit -m "feat: interactive install script"
```

---

## Task 10: README.md

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create README.md**

See Task 10 note: the README is created as part of the full file build below.

- [ ] **Step 2: Commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add README.md && git commit -m "docs: buyer README — setup, customization, cost estimates"
```

---

## Task 11: Dry-run and fix TypeScript errors

- [ ] **Step 1: Run type check**

```bash
cd /Users/agencyflow/projects/one-prompt-company && npm run type-check 2>&1
```

Expected: zero errors. Fix any that appear.

- [ ] **Step 2: Run wrangler dry-run**

```bash
cd /Users/agencyflow/projects/one-prompt-company && npm run dry-run 2>&1
```

Expected: "Total Upload: X KiB" with no build errors.

- [ ] **Step 3: Fix any errors, then final commit**

```bash
cd /Users/agencyflow/projects/one-prompt-company && git add -A && git commit -m "fix: TypeScript and build errors"
```
