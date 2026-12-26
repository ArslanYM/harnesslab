// The agent loop: the heart of every coding agent (Claude Code, Cursor, Codex…).
// Guide: docs/guides/01-the-agent-loop.md
//
//   messages = [system, user(task)]
//   repeat up to maxSteps:
//       reply = model.chat(messages, tools)
//       no tool calls?            → stop ("no_tool_call")
//       add the reply to messages EXACTLY as received
//       run each tool call, add each result to messages
//       files changed + feedback? → add visible test results to messages
//       finish called?            → stop ("finish")

import type { AgentMessage, HarnessConfig, Hooks, ModelClient, ModelResponse, RunOutcome, StopReason, TaskSpec, Tool, ToolContext, Usage } from '../types.ts';
import type { Tracer } from '../trace/tracer.ts';
import { executeToolCall } from './execute.ts';
import { buildSystemPrompt } from './prompt.ts';
import { changedFiles, snapshotDir } from './snapshot.ts';

export interface RunAgentOptions {
  task: TaskSpec;
  runDir: string;
  config: HarnessConfig;
  model: ModelClient;
  tools: Tool[];
  tracer: Tracer;
  hooks?: Hooks;
  temperature?: number;
  /** Runs the task's visible tests and returns their output (used for test feedback). */
  runVisibleTests: () => Promise<string>;
  /** Absolute path of the tasks/ folder, so the bash guard can block peeking at grading files. */
  tasksRoot?: string;
}

const EDIT_TOOLS = new Set(['edit_file', 'write_file']);

export async function runAgent(opts: RunAgentOptions): Promise<RunOutcome> {
  const { task, runDir, config, model, tools, tracer } = opts;
  const hooks = opts.hooks ?? {};
  const ctx: ToolContext = { runDir, tasksRoot: opts.tasksRoot ?? '', todo: [] };

  // Each message carries a `source` (who wrote it) for traces. The API only ever sees `.message`.
  const messages: AgentMessage[] = [
    { source: 'system', message: { role: 'system', content: buildSystemPrompt(config, task) } },
    { source: 'user', message: { role: 'user', content: task.prompt } },
  ];

  const usage: Usage = { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 };
  let steps = 0, editsViaTool = 0, editsViaBash = 0;
  let stopReason: StopReason = 'max_steps';

  while (steps < config.maxSteps) {
    steps++;

    // 1. Ask the model. A hook may rewrite what it sees (Day 3's security work), never our own record.
    const visible = hooks.beforeModelCall ? hooks.beforeModelCall(messages) : messages;
    let reply: ModelResponse;
    try {
      reply = await model.chat({ messages: visible.map(m => m.message), tools: tools.map(t => t.definition), temperature: opts.temperature });
    } catch {
      stopReason = 'error'; // retries already happened inside the client; this is an infrastructure failure
      break;
    }
    usage.promptTokens += reply.usage.promptTokens;
    usage.cachedPromptTokens += reply.usage.cachedPromptTokens;
    usage.completionTokens += reply.usage.completionTokens;
    tracer.event('model_call', { step: steps, usage: reply.usage, latencyMs: reply.latencyMs, content: reply.content, toolCalls: reply.toolCalls });

    // 2. No tool calls means the model is done talking (or gave up).
    if (reply.toolCalls.length === 0) { stopReason = 'no_tool_call'; break; }

    // 3. Keep the reply exactly as received: DeepSeek needs its reasoning_content echoed back.
    messages.push({ source: 'harness', message: reply.assistantMessage });

    // 4. Run every tool call. Each result is tied to its request by tool_call_id.
    const before = await snapshotDir(runDir);
    let finished = false;
    for (const call of reply.toolCalls) {
      const result = await executeToolCall(call, tools, ctx, hooks, tracer, { toolRepair: config.toolRepair });
      messages.push({ source: `tool:${call.name}`, message: { role: 'tool', tool_call_id: call.id, content: result.content } });
      if (result.finished) finished = true;
    }

    // 5. Did this step change files? Count how (edit tool vs. bash), and give test feedback if it's on.
    const after = await snapshotDir(runDir);
    if (changedFiles(before, after).length > 0) {
      if (reply.toolCalls.some(c => EDIT_TOOLS.has(c.name))) editsViaTool++;
      else editsViaBash++;
      if (config.testFeedback && !finished) {
        const output = await opts.runVisibleTests();
        messages.push({ source: 'harness', message: { role: 'user', content: `Test results after your edit:\n${output}` } });
        tracer.event('feedback', { step: steps, output });
      }
    }

    // 6. Finish comes last, so the step's tool results are recorded before we stop.
    if (finished) { stopReason = 'finish'; break; }
  }

  return { stopReason, steps, usage, editsViaTool, editsViaBash };
}
