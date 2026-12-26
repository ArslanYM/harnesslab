// Turn the winning harness config for a model into an Aider config file (.aider.conf.yml).
// Only switches Aider actually has are mapped; the rest are listed as comments so nothing is silently dropped.
import type { HarnessConfig, ModelSpec, ReportRow } from '../types.ts';

export interface AiderExportInput {
  model: ModelSpec;
  config: HarnessConfig;
  row: ReportRow;
  /** Command Aider should run after each edit when test feedback helped. */
  testCmd: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A "#   - item" comment, wrapped so every line stays within 78 columns. */
function wrapComment(text: string, width = 78): string[] {
  const out: string[] = [];
  let line = '#   -';
  for (const word of text.split(' ')) {
    if (line.length + 1 + word.length > width && line.trim() !== '#   -' && line.trim() !== '#') { out.push(line); line = '#    '; }
    line += ' ' + word;
  }
  out.push(line);
  return out;
}

export function toAiderYaml({ model, config, row, testCmd }: AiderExportInput): string {
  const lines = [
    `# harnesslab: best harness config for ${model.label} (${config.name})`,
    `# pass@1 ${pct(row.pass1.mean)} [${pct(row.pass1.lo)}–${pct(row.pass1.hi)}] over ${row.tasks} tasks × k, $${row.usdPerTask.toFixed(4)}/task`,
    `model: ${model.id.startsWith('deepseek') ? `deepseek/${model.id}` : model.id}`,
    `edit-format: ${config.edit === 'whole' ? 'whole' : 'diff'}`,
  ];
  if (config.testFeedback) lines.push('auto-test: true', `test-cmd: ${JSON.stringify(testCmd)}`);
  else lines.push('auto-test: false');
  const unmapped: string[] = [];
  const thinking = (model.extraBody?.thinking as { type?: string } | undefined)?.type;
  if (thinking === 'enabled') unmapped.push(`thinking mode ON (${model.label} sends extra_body.thinking): enable the model's reasoning mode in Aider's model settings`);
  if (config.todo) unmapped.push('todo (a plan/checklist tool): no Aider equivalent; ask for a plan in your first message');
  if (config.toolRepair) unmapped.push('toolRepair (fixing malformed tool-call JSON): Aider does not use tool calls for edits');
  unmapped.push(`maxSteps ${config.maxSteps}: no Aider equivalent`);
  lines.push('', '# Not mappable to Aider:', ...unmapped.flatMap(u => wrapComment(u)));
  return lines.join('\n') + '\n';
}
