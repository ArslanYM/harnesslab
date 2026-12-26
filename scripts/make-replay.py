"""Turn a real harnesslab trace into a small, sanitised replay.json for the website."""
import json, re, sys

src, dst = sys.argv[1], sys.argv[2]
events = [json.loads(l) for l in open(src) if l.strip()]

def clean(s, n):
    s = s or ""
    s = re.sub(r"\b(mac|[a-z]+)\s+staff\b", "dev  staff", s)
    s = re.sub(r"/Users/[^/\s]+", "/home/dev", s)
    s = re.sub(r"(\.\./)*(/?private)?/?var/folders/[^\s'\"]*?harnesslab-run-[^/\s]+", "<run>", s)
    s = re.sub(r"(/private)?/var/folders/\S+", "<tmp>", s)
    s = re.sub(r"/private/tmp/", "/tmp/", s)
    s = re.sub(r"\s*duration_ms: [\d.]+\n", "\n", s)
    s = re.sub(r"\n\s+---\n\s+\.\.\.", "", s)
    lines = s.rstrip().split("\n")
    if len(lines) > n:
        k = len(lines) - n; lines = lines[:n] + [f"… {k} more line{'s' if k != 1 else ''}"]
    return "\n".join(l[:120] for l in lines)

def args_summary(name, raw):
    try:
        a = json.loads(raw)
    except Exception:
        return raw[:200]
    if name == "bash":
        return a.get("command", "")
    if name in ("read_file",):
        return a.get("path", "")
    if name == "edit_file":
        return a.get("path", "")
    if name == "write_file":
        return a.get("path", "")
    if name == "todo_write":
        return "\n".join(f"- {x}" for x in a.get("items", []))
    if name == "finish":
        return a.get("summary", "")
    return json.dumps(a)[:200]

start = next(e for e in events if e["type"] == "run_start")
end = next(e for e in events if e["type"] == "run_end")
t0 = None
steps = []
cur = None
calls = {}
for e in events:
    if e["type"] == "model_call":
        u = e["usage"]
        cur = {
            "step": e["step"],
            "latencyMs": e["latencyMs"],
            "prompt": u["promptTokens"],
            "cached": u["cachedPromptTokens"],
            "completion": u["completionTokens"],
            "say": clean(e.get("content", ""), 6),
            "calls": [],
            "feedback": None,
        }
        steps.append(cur)
    elif e["type"] == "tool_call" and cur:
        c = {"name": e["name"], "args": clean(args_summary(e["name"], e["args"]), 8), "result": "", "isError": False}
        if e["name"] == "edit_file":
            try:
                a = json.loads(e["args"])
                c["diff"] = {"old": clean(a.get("old_str", ""), 5), "new": clean(a.get("new_str", ""), 7)}
            except Exception:
                pass
        calls[e["id"]] = c
        cur["calls"].append(c)
    elif e["type"] == "tool_result" and e["id"] in calls:
        calls[e["id"]]["result"] = clean(e.get("content", ""), 9)
        calls[e["id"]]["isError"] = e.get("isError", False)
    elif e["type"] == "feedback" and cur:
        out = e.get("output", "")
        m = re.search(r"# pass (\d+)", out)
        f = re.search(r"# fail (\d+)", out)
        cur["feedback"] = {"pass": int(m.group(1)) if m else None, "fail": int(f.group(1)) if f else None}

# Per-step cost from the flash price card, scaled so the total matches the recorded run.
HIT, MISS, OUT = 0.006, 0.30, 1.20
raw = [(s["cached"] * HIT + (s["prompt"] - s["cached"]) * MISS + s["completion"] * OUT) / 1e6 for s in steps]
scale = end["costUsd"] / sum(raw)
for s, r in zip(steps, raw):
    s["usd"] = round(r * scale, 7)

g = end.get("gradeOutput", "")
hidden = [m.group(1) for m in re.finditer(r"^ok \d+ - (.+)$", g, re.M)]
failed = [m.group(1) for m in re.finditer(r"^not ok \d+ - (.+)$", g, re.M)]
out = {
    "task": start["taskId"],
    "model": start["model"],
    "config": start["config"],
    "taskPrompt": "Invoice dates print the wrong month, and adding days to a due date also changes the issue date. Fix both bugs.",
    "steps": steps,
    "end": {
        "passed": end["passed"],
        "stopReason": end["stopReason"],
        "steps": end["steps"],
        "usd": end["costUsd"],
        "wallMs": end["wallMs"],
        "tokens": end["usage"]["promptTokens"] + end["usage"]["completionTokens"],
        "hiddenPassed": hidden,
        "hiddenFailed": failed,
    },
}
json.dump(out, open(dst, "w"), indent=1)
print(len(steps), "steps", round(sum(s["usd"] for s in steps), 5))
