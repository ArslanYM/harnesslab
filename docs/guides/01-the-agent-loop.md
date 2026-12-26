# 1. The agent loop

*2-minute read · code: `src/agent/loop.ts`*

## The one idea

A language model can't *do* anything. It can only reply with text. A coding agent is a small program that turns those replies into actions, over and over:

```
messages = [system prompt, the task]
repeat (up to 25 times):
    reply = model(messages, list of tools)
    if the reply asks for no tools → stop
    run each tool it asked for, add the results to messages
    if it called "finish" → stop
```

That's it. Claude Code, Cursor and Codex all run this loop. They differ in the **tools**, the **prompt**, and the **extras around the loop**, and those extras are what harnesslab measures.

## What a tool call looks like

The model doesn't run `cat src/dates.js`. It replies with a *request*:

```json
{ "tool_calls": [{ "id": "call_1", "function": { "name": "read_file", "arguments": "{\"path\":\"src/dates.js\"}" } }] }
```

Our code runs it and sends back a message with `role: "tool"` and the same `tool_call_id`. The id matters when the model asks for several tools at once: each result has to be matched to its request.

## Three details that bite

1. **The model is stateless.** Every step resends the *whole* conversation. Step 11 of the smoke run sent all ten earlier steps again. That's why tokens add up, and why **prompt caching** (paying less for a repeated prefix) cuts the bill.
2. **Send the reply back exactly as received.** DeepSeek's thinking mode returns a hidden `reasoning_content`. Drop it, and the next call fails with HTTP 400.
3. **Every loop needs a stop condition.** Ours stops on `finish`, on a reply with no tool calls, on an API error, or after `maxSteps` (25). Without a cap, a confused model loops forever and burns money.

## Where the "harness" plugs in

Look at step 5 in `loop.ts`. After an edit, if **test feedback** is on, the loop runs the visible tests and adds the output as a new message. The model didn't ask for it; the harness volunteered it. Every switch harnesslab flips is a small decision like this one. The [harness switches guide](04-harness-switches.md) explains them.

## Try it

```bash
npm run harnesslab -- run --task date-off-by-one
npm run harnesslab -- show runs/adhoc/traces/<file>.jsonl
```

Each numbered line in the output is one tool call. Each quoted grey line is what the model said between them.
