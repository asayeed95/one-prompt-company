// src/index.ts
import { Hono } from 'hono';
import { AGENTS, runAgent } from './agents.js';
import { orchestrate } from './orchestrator.js';
import type { Env, SlackSlashPayload } from './types.js';

const app = new Hono<{ Bindings: Env }>();

// ─────────────────────────────────────────────
// Slack request signature verification (HMAC SHA-256)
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
  const computedHex =
    'v0=' +
    Array.from(new Uint8Array(signatureBytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

  // Constant-time string comparison to prevent timing attacks
  if (computedHex.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < computedHex.length; i++) {
    mismatch |= computedHex.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

// ─────────────────────────────────────────────
// Parse URL-encoded Slack slash command payload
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
  const rand = Math.random().toString(36).slice(2, 9);
  return `run_${Date.now()}_${rand}`;
}

// ─────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────

/** Health check — confirms the Worker is alive and responding */
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'one-prompt-company',
    ts: new Date().toISOString(),
  });
});

/**
 * POST /slack/events
 * Receives /agent-org slash commands from Slack.
 * Must respond within 3 seconds — orchestration runs in ctx.waitUntil().
 */
app.post('/slack/events', async (c) => {
  // Read raw body before anything else — needed for signature verification
  const rawBody = await c.req.text();

  const valid = await verifySlackSignature(c.req.raw, rawBody, c.env.SLACK_SIGNING_SECRET);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  const payload = parseSlackPayload(rawBody);

  if (payload.command !== '/agent-org') {
    return c.json({
      response_type: 'ephemeral',
      text: `Unknown command: ${payload.command}`,
    });
  }

  const prompt = payload.text.trim();
  if (!prompt) {
    return c.json({
      response_type: 'ephemeral',
      text: ':wave: Usage: `/agent-org <your request>`\n\nExamples:\n• `/agent-org build me a landing page for my SaaS`\n• `/agent-org research our top 5 competitors`\n• `/agent-org write a cold email sequence for B2B outreach`',
    });
  }

  const runId = generateRunId();

  // ctx.waitUntil() keeps the Worker alive after we return the 200 response.
  // Slack will call our response_url with updates as agents complete.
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

  return c.json({
    response_type: 'ephemeral',
    text: `:robot_face: *One Prompt Company activated!*\nRun ID: \`${runId}\`\n\nAnalyzing your request and spinning up the team...`,
  });
});

/**
 * POST /slack/interactions
 * Receives button clicks and modal submissions from Slack Block Kit.
 * Must acknowledge within 3 seconds.
 */
app.post('/slack/interactions', async (c) => {
  const rawBody = await c.req.text();

  const valid = await verifySlackSignature(c.req.raw, rawBody, c.env.SLACK_SIGNING_SECRET);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  const params = new URLSearchParams(rawBody);
  const payloadStr = params.get('payload');
  if (!payloadStr) {
    return c.json({ error: 'Missing payload' }, 400);
  }

  const interaction = JSON.parse(payloadStr) as {
    type: string;
    actions?: Array<{ action_id: string; value?: string }>;
    callback_id?: string;
  };

  console.log(`[interactions] type=${interaction.type}`);

  // Acknowledge immediately — add async handling here for specific action_ids as needed
  return c.json({ ok: true });
});

/**
 * POST /agent/run
 * Internal endpoint to run a single agent directly.
 * Useful for debugging and testing individual agents without Slack.
 *
 * Auth: Bearer <ANTHROPIC_API_KEY>
 * Body: { "agentId": "coder", "prompt": "write a hello world in Rust" }
 */
app.post('/agent/run', async (c) => {
  const auth = c.req.header('authorization');
  if (!auth || auth !== `Bearer ${c.env.ANTHROPIC_API_KEY}`) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const body = await c.req.json<{ agentId?: string; prompt?: string }>();

  if (!body.agentId || !body.prompt) {
    return c.json({ error: 'Missing required fields: agentId, prompt' }, 400);
  }

  const agent = AGENTS[body.agentId];
  if (!agent) {
    return c.json(
      { error: `Unknown agent: ${body.agentId}`, available: Object.keys(AGENTS) },
      400,
    );
  }

  const result = await runAgent(agent, body.prompt, c.env);
  return c.json(result);
});

export default app;
