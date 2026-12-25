# Learning log

## 1. What a tool call actually is (Task 1 spike)
- The model never runs anything. It **replies with a request**: `tool_calls: [{ id, function: { name: "get_weather", arguments: "{\"city\":\"Srinagar\"}" } }]`. `arguments` is a JSON **string**, which our code must parse. Cheap models sometimes send broken JSON here, and that is why `--tool-repair` exists.
- **Our code** runs the tool and sends the result back as a message with `role: "tool"` and the same `tool_call_id`. That id ties each result to the request that asked for it, which matters when the model asks for several tools at once.
- The model is **stateless**. Every turn, we resend the *whole* conversation. That's why tokens add up, and why **prompt caching** matters: DeepSeek charged $0.006/M for the cached prefix vs. $0.30/M uncached on deepseek-flash, which is 50x cheaper.
- **Thinking models** return `reasoning_content` (their private scratchpad). DeepSeek requires us to send it back on later turns when tools are involved, or it returns a 400 error.
- An agent is just this cycle in a loop: model → tool call → our code runs it → result → model … until it says "done".

### Quiz
1. Who executes a tool, the model or our code? What does the model actually return?
2. Why does every tool result carry a `tool_call_id`?
3. The model is stateless. What does that imply about cost as a conversation gets longer, and what reduces it?
4. What happens if we drop `reasoning_content` when talking to a DeepSeek thinking model with tools?

## 2. Talking to the model (Task 2)
- `src/model.ts` handles **transport only**: send messages and tools, normalise the response, retry. It holds no agent logic. Keeping each file to one job makes each piece testable on its own.
- **Retries:** 429 (rate limited), 5xx (server trouble) and network errors are *transient*, so we wait 0.5s, 1s, 2s… (exponential backoff) and try again. A 400 means *our request is wrong*, and retrying would just fail again.
- **Dependency injection:** `createModelClient` accepts a fake `client` and a fake `sleep`. Tests run in milliseconds with no network and no spend.

### Quiz
5. Why retry a 429 but not a 400?
6. Why does `createModelClient` accept an optional `client` and `sleep`? What would testing look like without them?
