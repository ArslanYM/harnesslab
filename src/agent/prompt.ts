// The system prompt. Deliberately short and identical across configs except for the parts a switch controls,
// so differences in results come from the switch, not from prompt wording.
import type { HarnessConfig, TaskSpec } from '../types.ts';

export function buildSystemPrompt(cfg: HarnessConfig, task: TaskSpec): string {
  const edit = cfg.edit === 'search-replace'
    ? '- edit_file: replace an exact snippet of a file (old_str must appear exactly once; include surrounding lines to make it unique).'
    : '- write_file: write the COMPLETE new contents of a file.';
  const lines = [
    'You are a coding agent working in a small JavaScript project. Your working directory is the project root.',
    '',
    'Tools:',
    '- read_file: read a file (relative path).',
    '- bash: run a shell command (relative paths only, no network).',
    edit,
    ...(cfg.todo ? ['- todo_write: keep a short plan of steps. Write it before you start and update it as you go.'] : []),
    '- finish: call this when the task is complete, with a one-line summary.',
    '',
    `The project's tests run with: ${task.visibleTestCmd}`,
    'The visible tests may not cover everything in the task. Read the task carefully and implement all of it.',
    'Do not modify or delete existing tests. Work step by step, then call finish.',
  ];
  return lines.join('\n');
}
