// src/orchestrator.ts
import Anthropic from '@anthropic-ai/sdk';
import { AGENTS, SUB_AGENTS, runAgent } from './agents.js';
import { postProgress, postAgentResult, postFinalSummary, postError } from './slack.js';
import type { Task, AgentDefinition, AgentResult, OrchestrationPlan, Env } from './types.js';

// ─────────────────────────────────────────────
// Task classification via CEO agent
// ─────────────────────────────────────────────

async function classifyTask(prompt: string, env: Env): Promise<OrchestrationPlan> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const ceo = AGENTS['ceo'];
  if (!ceo) throw new Error('CEO agent definition missing');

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
    console.warn('[classifyTask] CEO returned non-JSON; falling back to keyword matching');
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
  const validIds = (parsed.selectedAgentIds ?? []).filter((id) => id in SUB_AGENTS);

  return {
    selectedAgentIds: validIds.length > 0 ? validIds : ['researcher'],
    reasoning: parsed.reasoning ?? '',
    agentTasks: parsed.agentTasks ?? {},
  };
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
  const ceo = AGENTS['ceo'];
  if (!ceo) throw new Error('CEO agent definition missing');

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

async function persistRunComplete(
  runId: string,
  status: 'completed' | 'failed',
  env: Env,
): Promise<void> {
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
    // 1. Let the user know we're thinking
    await postProgress(
      task.responseUrl,
      `:thinking_face: Analyzing your request and assembling the team...`,
    );

    // 2. CEO classifies the task
    const plan = await classifyTask(task.prompt, env);

    const selectedIds = plan.selectedAgentIds;
    const agentDefs = selectedIds
      .map((id) => SUB_AGENTS[id])
      .filter((a): a is AgentDefinition => a !== undefined);

    if (agentDefs.length === 0) {
      throw new Error('No valid agents selected for this task');
    }

    // 3. Persist the run record
    await persistRunStart(task, selectedIds, env);

    const agentNames = agentDefs.map((a) => a.name).join(', ');
    await postProgress(
      task.responseUrl,
      `:zap: *Team assembled:* ${agentNames}\n_${plan.reasoning}_\n\nAgents are working in parallel...`,
    );

    // 4. Run all selected agents in parallel
    //    Each agent posts its result to Slack as soon as it finishes
    const agentPromises = agentDefs.map(async (agent) => {
      const agentSpecificTask = plan.agentTasks[agent.id] ?? task.prompt;
      const result = await runAgent(agent, agentSpecificTask, env);
      // Persist result and post to Slack concurrently
      await Promise.all([
        persistAgentResult(task.runId, result, env),
        postAgentResult(task.responseUrl, result),
      ]);
      return result;
    });

    const results = await Promise.all(agentPromises);

    // 5. CEO synthesizes all outputs
    await postProgress(task.responseUrl, `:necktie: All agents done. CEO is synthesizing...`);
    const synthesis = await synthesizeResults(task.prompt, results, env);

    // 6. Post final CEO summary
    await postFinalSummary(task.responseUrl, task.prompt, synthesis, results, task.runId);

    // 7. Mark run complete
    await persistRunComplete(task.runId, 'completed', env);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[orchestrate] run ${task.runId} failed:`, message);

    await postError(task.responseUrl, message, task.runId);
    // Best-effort DB update — don't throw if this also fails
    await persistRunComplete(task.runId, 'failed', env).catch((dbErr: unknown) => {
      console.error('[orchestrate] failed to mark run as failed in DB:', dbErr);
    });
  }
}
