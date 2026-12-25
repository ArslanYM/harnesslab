// ─────────────────────────────────────────────────────────────────────────────
// AUTHOR TASK 7: THE AGENT LOOP. You write this. It's about 50–60 lines, and
// it's the heart of every coding agent (Claude Code, Cursor, Codex…).
//
// Run after each STEP:   npx vitest run tests/loop.test.ts
// Test names say which STEP they check.
//
// The whole idea, in one picture:
//
//   messages = [system, user(task)]
//   repeat up to maxSteps:
//       reply = model.chat(messages, tools)
//       add reply to messages
//       no tool calls? → stop
//       run each tool call, add each result to messages
//       finish called? → stop
//       files changed? (and feedback on) → add test results to messages
//
// async/await refresher:
//   const reply = await model.chat({...});   // wait for the promise to finish
//   for (const call of reply.toolCalls) { const r = await something(call); }
//   A function marked `async` always returns a Promise.
//
// Everything you need is imported below. You shouldn't need anything else.
// ─────────────────────────────────────────────────────────────────────────────

import type { AgentMessage, HarnessConfig, Hooks, ModelClient, RunOutcome, StopReason, TaskSpec, Tool, ToolContext, Usage } from '../types.ts';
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

export async function runAgent(opts: RunAgentOptions): Promise<RunOutcome> {
  const { task, runDir, config, model, tools, tracer } = opts;
  const hooks = opts.hooks ?? {};
  const ctx: ToolContext = { runDir, tasksRoot: opts.tasksRoot ?? '', todo: [] };

  // STEP 1: build the starting conversation as AgentMessage[].
  //   Each item is { source, message }, e.g.
  //     { source: 'system', message: { role: 'system', content: buildSystemPrompt(config, task) } }
  //     { source: 'user',   message: { role: 'user',   content: task.prompt } }
  //   We keep `source` for traces (and for Day 3's security work), but the API must
  //   NOT see it. That's why the message sits inside, not alongside.

  // Running totals you'll return at the end:
  const usage: Usage = { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 };
  let editsViaTool = 0;
  let editsViaBash = 0;
  let steps = 0;
  let stopReason: StopReason = 'max_steps';

  // STEP 2: loop while steps < config.maxSteps. Increment `steps` at the top of each turn.
  //   Leaving the loop without stopping early means stopReason stays 'max_steps'.

    // STEP 3: ask the model.
    //   a) let the hook adjust the history first (if there is one):
    //        const history = hooks.beforeModelCall ? hooks.beforeModelCall(messages) : messages;
    //   b) strip `source` → plain API messages:  history.map(m => m.message)
    //   c) call it inside try/catch:
    //        const reply = await model.chat({ messages: ..., tools: tools.map(t => t.definition), temperature: opts.temperature });
    //      If it throws: stopReason = 'error' and break.
    //   d) add reply.usage into `usage` (all three numbers).
    //   e) tracer.event('model_call', { step: steps, usage: reply.usage, latencyMs: reply.latencyMs, content: reply.content, toolCalls: reply.toolCalls });
    //   If reply.toolCalls is empty → stopReason = 'no_tool_call' and break.

    // STEP 4: add the assistant's reply to the conversation EXACTLY as received.
    //   Push { source: 'harness', message: reply.assistantMessage }.
    //   (Our Source type has no 'assistant'. 'harness' means "part of the loop's own bookkeeping".)
    //   (assistantMessage already contains tool_calls and reasoning_content.)

    // STEP 5: before running tools, take a snapshot:  const before = await snapshotDir(runDir);
    //   Then for EACH call in reply.toolCalls (in order):
    //     const result = await executeToolCall(call, tools, ctx, hooks, tracer, { toolRepair: config.toolRepair });
    //     push { source: `tool:${call.name}`, message: { role: 'tool', tool_call_id: call.id, content: result.content } }
    //     remember if result.finished was set (don't break yet: every call needs its tool message).

    // STEP 6: if any call finished → stopReason = 'finish' and break.
    //   (Check after STEP 7 if you prefer. Either passes the tests. Think about which is better.)

    // STEP 7: did this step change any files?
    //     const after = await snapshotDir(runDir);
    //     if (changedFiles(before, after).length > 0) { ... }
    //   If yes:
    //     - if any call this step was edit_file or write_file → editsViaTool++, otherwise editsViaBash++
    //     - if config.testFeedback is on:
    //         const output = await opts.runVisibleTests();
    //         push { source: 'harness', message: { role: 'user', content: 'Test results after your edit:\n' + output } }
    //         tracer.event('feedback', { step: steps, output });

  // (end of loop)

  return { stopReason, steps, usage, editsViaTool, editsViaBash };
}
