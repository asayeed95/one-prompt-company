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

/** All agents except CEO — these can be selected as sub-agents */
export const SUB_AGENTS: Record<string, AgentDefinition> = Object.fromEntries(
  Object.entries(AGENTS).filter(([id]) => id !== 'ceo'),
);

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

  // Extract artifact URLs from output text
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
  const urlRegex = /https?:\/\/[^\s)>"]+/g;
  const matches = text.match(urlRegex) ?? [];
  // Deduplicate
  return [...new Set(matches)];
}
