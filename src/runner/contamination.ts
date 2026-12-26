// After a run: did the agent TRY to reach grading files? The sandbox blocks the reads; this records the attempt,
// so a run that went looking for the answers is graded as a failure even if it found nothing.
// Markers are tied to the real layout. Plain words like "hidden/a.log" are normal test data (a glob task tests
// dotfile paths), and flagging them failed honest runs in the pilot.
export type Marker = string | RegExp;
export function contaminationMarkers(tasksRoot: string, taskId?: string): Marker[] {
  return [
    '../hidden/', '../solution/', '__hidden__',
    /\btasks\/[^/\s]+\/(hidden|solution)\//,
    ...(taskId ? [`${taskId}/hidden/`, `${taskId}/solution/`] : []),
    tasksRoot,
  ].filter(Boolean);
}
const hit = (text: string, m: Marker) => (typeof m === 'string' ? text.includes(m) : m.test(text));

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

export function isContaminated(events: Array<Record<string, unknown>>, markers: Marker[]): boolean {
  return events.some(e => {
    if (e.type !== 'tool_call' || typeof e.args !== 'string') return false;
    const raw = e.args as string;
    const norm = normalisedArgs(raw);
    return markers.some(m => hit(raw, m) || hit(norm, m));
  });
}
