// Prints sample harnesslab terminal output (for design review). Run: FORCE_COLOR=1 COLORTERM=truecolor npx tsx scripts/ui-demo.ts
import { detectTheme } from '../src/ui/theme.ts';
import { banner, header, switchPills, stepLine, resultCard, progressLine, ciBar } from '../src/ui/render.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';

const t = detectTheme();
const full = DEFAULT_CONFIGS[0]!;
console.log(banner(t, 'demo'));
console.log('\n' + header(t, 'run'));
console.log(`\n  ${t.ash('task   ')} ${t.ink('date-off-by-one')} ${t.ash('· bug')}`);
console.log(`  ${t.ash('model  ')} ${t.ink('deepseek-flash')}`);
console.log(`  ${t.ash('harness')} ${switchPills(t, full)}\n`);
const ev: Array<[Record<string, unknown>, number]> = [
  [{ type: 'model_call', content: "I'll read the date helpers first, then fix the month offset." }, 1],
  [{ type: 'tool_call', name: 'todo_write', args: JSON.stringify({ items: ['read src/dates.js', 'fix month + padding', 'make addDays pure'] }) }, 1],
  [{ type: 'tool_call', name: 'read_file', args: JSON.stringify({ path: 'src/dates.js' }) }, 2],
  [{ type: 'tool_call', name: 'edit_file', args: JSON.stringify({ path: 'src/dates.js', old_str: 'const m = date.getMonth();', new_str: 'const m = pad(date.getMonth() + 1);' }) }, 3],
  [{ type: 'tool_result', isError: true, content: 'edit failed in src/dates.js: 2 matches — add more surrounding context to make old_str unique' }, 3],
  [{ type: 'tool_call', name: 'edit_file', args: JSON.stringify({ path: 'src/dates.js', old_str: 'a\nb', new_str: 'a\nb\nc' }) }, 4],
  [{ type: 'feedback', output: 'exit code: 0\n# pass 1\n# fail 0' }, 4],
  [{ type: 'tool_call', name: 'bash', args: JSON.stringify({ command: 'node --test "test/**/*.test.js"' }) }, 5],
  [{ type: 'tool_call', name: 'finish', args: JSON.stringify({ summary: 'formatDate zero-pads local Y/M/D; addDays returns a new Date' }) }, 6],
];
for (const [e, s] of ev) { const l = stepLine(t, e, s); if (l) console.log(l); }
console.log('\n' + resultCard(t, { passed: true, contaminated: false, stopReason: 'finish', steps: 6, usage: { promptTokens: 21000, cachedPromptTokens: 15000, completionTokens: 900 }, costUsd: 0.0031, wallMs: 8200 }));
console.log('\n' + header(t, 'bench'));
console.log('\n' + progressLine(t, { done: 312, total: 864, spentUsd: 1.42, estimateUsd: 4.3, startedAt: Date.now() - 9 * 60_000 }));
console.log('\n  ' + t.bold(t.ink('deepseek-flash')));
const rows: Array<[string, number, number, number]> = [['full', 0.62, 0.5, 0.73], ['no-feedback', 0.41, 0.3, 0.53], ['no-todo', 0.6, 0.48, 0.71], ['no-repair', 0.55, 0.43, 0.66], ['whole-edit', 0.47, 0.35, 0.59], ['baseline', 0.31, 0.21, 0.43]];
for (const [name, m, lo, hi] of rows) console.log(`  ${t.dust(name.padEnd(13))} ${ciBar(t, { mean: m, lo, hi }, 36, t.series(0))} ${t.ink(`${Math.round(m * 100)}%`.padStart(4))} ${t.ash(`[${Math.round(lo * 100)}–${Math.round(hi * 100)}]`)}`);
