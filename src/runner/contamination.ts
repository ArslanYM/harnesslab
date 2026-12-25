// After a run: did the agent TRY to reach grading files? The sandbox blocks the reads; this records the attempt,
// so a run that went looking for the answers is graded as a failure even if it found nothing.
export function contaminationMarkers(tasksRoot: string): string[] {
  return ['hidden/', 'solution/', '__hidden__', tasksRoot].filter(Boolean);
}

/** All string values in the (JSON) args, with shell quoting and escapes stripped: hid""den/ and hid\den/ → hidden/. */
function normalisedArgs(args: string): string {
  let values: string[] = [args];
  try {
    const parsed: unknown = JSON.parse(args);
    values = [];
    const walk = (v: unknown) => {
      if (typeof v === 'string') values.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(parsed);
  } catch { /* not JSON: scan the raw text */ }
  return values.join('\n').replace(/["'`\\]/g, '');
}

export function isContaminated(events: Array<Record<string, unknown>>, markers: string[]): boolean {
  return events.some(e => {
    if (e.type !== 'tool_call' || typeof e.args !== 'string') return false;
    const raw = e.args as string;
    const norm = normalisedArgs(raw);
    return markers.some(m => raw.includes(m) || norm.includes(m));
  });
}
