# 4. The harness switches

*2-minute read · code: `harnesslab.config.ts`, `src/agent/tools/`, `src/agent/execute.ts`*

## Model vs. harness

Same model, different harness, different results. The **harness** is everything around the model: which tools it gets, how edits work, what feedback it sees, what happens when it makes a mistake. Frontier models tolerate a sloppy harness. Cheap models often don't, which is why harnesslab exists.

## The four switches

| switch | on | off | why it might matter for cheap models |
|---|---|---|---|
| **edit** | `search-replace` | `whole` file | Exact snippets are cheap but brittle; rewriting the whole file is robust but costs more and drifts. ([guide 2](02-search-replace-edits.md)) |
| **testFeedback** | tests run after each edit, output shown | model must think to run them | Weaker models often "finish" without checking. Free feedback catches it. |
| **todo** | `todo_write` planning tool | no planning tool | A written plan can keep a model on track, or just burn tokens. |
| **toolRepair** | broken tool-call JSON is repaired | model gets a plain "invalid JSON" error | Cheap models often send JSON with trailing commas, code fences or single quotes. Repair saves the step. |

## The six configs

Testing every combination (2⁴ = 16 configs) costs too much. Instead we run **ablations**: start from everything on, and turn off one thing at a time.

- `full`: everything on
- `no-feedback`, `no-todo`, `no-repair`, `whole-edit`: one switch flipped each
- `baseline`: everything off (the bare loop)

Each config is compared with `full` on the same tasks ([paired delta, guide 3](03-confidence-intervals.md)). If `no-feedback` is clearly worse, test feedback is pulling its weight *for that model*.

## Tool repair, concretely

The model sends:

````
```json
{'path': 'src/a.js',}
```
````

With repair on, `src/agent/execute.ts` strips the fence, swaps the quotes, and drops the trailing comma, so the call works. With repair off, the model gets an error and has to try again. The trace records `repaired: true`, so the report can count how often it happened.

## What harnesslab gives you at the end

The best config per model, with error bars and $/task, plus `export --format aider` to carry those settings into a tool you use every day.
