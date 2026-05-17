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
  /** Per-agent task descriptions from CEO classification */
  agentTasks: Record<string, string>;
}

export interface SlackSlashPayload {
  command: string;
  text: string;
  user_id: string;
  channel_id: string;
  response_url: string;
  team_id: string;
}
