// Shared types. Every other file speaks this vocabulary.
import type OpenAI from 'openai';

export type Msg = OpenAI.Chat.ChatCompletionMessageParam;
export type ToolDef = OpenAI.Chat.ChatCompletionTool;

/** Who produced a message. Kept for traces and (later) trust labels; never sent to the API. */
export type Source = 'system' | 'user' | 'harness' | `tool:${string}`;
export interface AgentMessage { source: Source; message: Msg }

/** One combination of harness switches. */
export interface HarnessConfig {
  name: string;
  edit: 'whole' | 'search-replace';
  testFeedback: boolean;
  todo: boolean;
  toolRepair: boolean;
  maxSteps: number;
}

/** USD per 1M tokens. */
export interface Price { inputHit: number; inputMiss: number; output: number }

export interface ModelSpec {
  /** Our row label, e.g. "deepseek-flash-think". */
  label: string;
  /** The provider's model id, e.g. "deepseek-flash". */
  id: string;
  baseURL: string;
  temperature?: number;
  /** Extra request fields, e.g. { thinking: { type: 'disabled' } }. */
  extraBody?: Record<string, unknown>;
  price: Price;
}

export interface Usage { promptTokens: number; cachedPromptTokens: number; completionTokens: number }
export interface ToolCall { id: string; name: string; argsJson: string }

export interface ModelResponse {
  content: string | null;
  toolCalls: ToolCall[];
  reasoningContent?: string;
  /** The assistant message exactly as received; push this back verbatim (DeepSeek requires reasoning_content to be echoed). */
  assistantMessage: Msg;
  usage: Usage;
  latencyMs: number;
}

export interface ModelClient {
  chat(req: { messages: Msg[]; tools: ToolDef[]; temperature?: number }): Promise<ModelResponse>;
}

export interface TaskSpec {
  id: string;
  category: 'bug' | 'feature' | 'refactor' | 'spec';
  prompt: string;
  visibleTestCmd: string;
  hiddenTestCmd: string;
  /** How many hidden tests the reference solution passes. Grading requires exactly this many passes (stops exit-0 tricks). */
  hiddenTestCount?: number;
  /** Absolute path of tasks/<id>. */
  dir: string;
}

export interface ToolContext { runDir: string; tasksRoot: string; todo: string[] }
export interface ToolResult { content: string; isError: boolean; finished?: { summary: string } }
export interface Tool {
  name: string;
  definition: ToolDef;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

export type Decision = { kind: 'allow' } | { kind: 'deny'; reason: string };
export interface Hooks {
  beforeModelCall?(messages: AgentMessage[]): AgentMessage[];
  beforeToolCall?(call: ToolCall, ctx: ToolContext): Decision;
  afterToolResult?(call: ToolCall, result: ToolResult, ctx: ToolContext): ToolResult;
}

export type StopReason = 'finish' | 'no_tool_call' | 'max_steps' | 'error';
export interface RunOutcome { stopReason: StopReason; steps: number; usage: Usage; editsViaTool: number; editsViaBash: number }

export interface RunRecord {
  benchId: string; runId: string; taskId: string; model: string; config: string; trial: number;
  passed: boolean; contaminated: boolean; stopReason: StopReason; steps: number;
  usage: Usage; costUsd: number; wallMs: number; editsViaTool: number; editsViaBash: number;
}

export interface Interval { mean: number; lo: number; hi: number }
export interface ReportRow {
  model: string; config: string; n: number; tasks: number;
  pass1: Interval; pass1Wilson: Interval; passHatK: number; deltaVsFull: Interval | null;
  usdPerTask: number; meanSteps: number; meanTokens: number; p50WallMs: number;
  bashEditRate: number; contaminated: number; stopReasons: Record<StopReason, number>;
}
export interface ReportData {
  generatedAt: string;
  k: number;
  rows: ReportRow[];
  /** perTask[taskId]["model/config"] = pass rate */
  perTask: Record<string, Record<string, number>>;
  /** perTaskCounts[taskId]["model/config"] = trials passed / trials scored (error runs excluded) */
  perTaskCounts: Record<string, Record<string, { passed: number; n: number }>>;
  /** Runs left out because they ended in an infrastructure error. */
  errorRuns?: number;
}
