// After a run: did the agent TRY to reach grading files? (The guard blocks most attempts; this catches the rest.)
export function contaminationMarkers(tasksRoot: string): string[] {
  return ['hidden/', 'solution/', '__hidden__', tasksRoot].filter(Boolean);
}

export function isContaminated(events: Array<Record<string, unknown>>, markers: string[]): boolean {
  return events.some(e => e.type === 'tool_call' && typeof e.args === 'string' && markers.some(m => (e.args as string).includes(m)));
}
