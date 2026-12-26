# 5. Keeping the benchmark honest: hidden tests and the sandbox

*3-minute read · code: `src/tasks/tasks.ts`, `src/util/sandbox.ts`, `src/runner/contamination.ts`*

## Why hidden tests

Each task folder has three parts:

```
tasks/date-off-by-one/
  repo/       ← the agent gets a copy of this (with a few visible tests)
  hidden/     ← the real grading tests, never shown to the agent
  solution/   ← a reference fix, used only to check the task itself
```

If the agent could see the grading tests, it could write code that passes *those tests* instead of fixing the bug. It's like a student with the answer key. So grading happens **after** the run, on a separate copy, with tests the agent never saw.

`check-tasks` tests the tests: the hidden tests must **fail** on the untouched repo (otherwise the task is free) and **pass** on the solution (otherwise it's impossible).

## Why a sandbox

The agent runs real shell commands on your Mac. Our first defence was a **denylist**, which blocks commands containing `hidden/`, `curl`, `sudo` and so on. Reviewers broke it in minutes:

- `cd ../../../..` walks out of the run folder without any blocked word
- `hid""den/` is the same path to the shell, but a different string to us
- a symlink makes a "local" file point anywhere

Text filters can't win this game. The **operating system** can. On macOS every command runs under `sandbox-exec` with rules like:

```
deny  network
deny  reading/writing your home folder   (the repo, tasks/, .env, ~/.ssh)
deny  other harnesslab runs and grading folders
deny  looking at other processes          (`ps -E` would show environment variables)
allow this run's own folder
```

The kernel enforces these rules no matter how cleverly the command is written. The tests in `tests/sandbox.test.ts` try the real escapes and expect "Operation not permitted".

## Belt and braces

- **Exact test counts:** a pass needs exactly as many passing hidden tests as the solution gets. Otherwise `process.exit(0)` at the top of a file would "pass".
- **Contamination check:** if a tool call even *tries* to reach `hidden/` or `solution/`, the run is graded as a failure.
- **The API key never enters any process environment.** The CLI reads `.env` itself, so tool commands can't see it.

## Known limits

On Linux there's no sandbox yet, and `bench` refuses to run without one unless you opt out. An agent that deliberately rewrites Node's `assert` library could still fool the grader. Traces make that visible, but it isn't detected automatically.
