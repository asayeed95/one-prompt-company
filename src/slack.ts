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

// Slack block text limit is 3000 chars; stay safely under
const MAX_TEXT_LENGTH = 2900;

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
// Progress update (ephemeral to triggering user only)
// ─────────────────────────────────────────────

export async function postProgress(responseUrl: string, message: string): Promise<void> {
  await postToSlack(responseUrl, {
    response_type: 'ephemeral',
    text: message,
  });
}

// ─────────────────────────────────────────────
// Individual agent result as a Block Kit message
// ─────────────────────────────────────────────

export async function postAgentResult(
  responseUrl: string,
  result: AgentResult,
): Promise<void> {
  const emoji = AGENT_EMOJI[result.agentId] ?? ':robot_face:';
  const truncated = result.output.length > MAX_TEXT_LENGTH;
  const displayText = truncated
    ? result.output.slice(0, MAX_TEXT_LENGTH) + '\n\n_... output truncated_'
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
    // Fallback text for notifications
    text: `${emoji} ${result.agentName} completed`,
  });
}

// ─────────────────────────────────────────────
// Final CEO synthesis summary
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
  const agentList = results
    .map((r) => `${AGENT_EMOJI[r.agentId] ?? ':robot_face:'} ${r.agentName}`)
    .join('  ');

  const truncatedSynthesis =
    synthesis.length > MAX_TEXT_LENGTH
      ? synthesis.slice(0, MAX_TEXT_LENGTH) + '\n\n_... truncated_'
      : synthesis;

  // Truncate prompt display if very long
  const displayPrompt =
    prompt.length > 200 ? prompt.slice(0, 200) + '...' : prompt;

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
        text: `*Original prompt:*\n>${displayPrompt}`,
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
          text: `Agents: ${agentList}  |  Total: ${totalTokens.toLocaleString()} tokens • ${(totalDuration / 1000).toFixed(1)}s  |  Run \`${runId}\``,
        },
      ],
    },
    { type: 'divider' },
  ];

  await postToSlack(responseUrl, {
    response_type: 'in_channel',
    blocks,
    text: `:necktie: CEO Summary — ${displayPrompt}`,
  });
}

// ─────────────────────────────────────────────
// Error notification (ephemeral)
// ─────────────────────────────────────────────

export async function postError(
  responseUrl: string,
  error: string,
  runId: string,
): Promise<void> {
  await postToSlack(responseUrl, {
    response_type: 'ephemeral',
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `:warning: *Agent org run failed*\n>${error}\n\nRun ID: \`${runId}\`\n\nCheck your Cloudflare Worker logs for details.`,
        },
      },
    ],
    text: `Agent org run failed: ${error}`,
  });
}
