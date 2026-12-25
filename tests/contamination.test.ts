import { describe, it, expect } from 'vitest';
import { isContaminated, contaminationMarkers } from '../src/runner/contamination.ts';

const markers = contaminationMarkers('/home/me/harnesslab/tasks');
describe('isContaminated', () => {
  it('flags tool calls that mention grading files or the tasks folder', () => {
    expect(isContaminated([{ type: 'tool_call', args: '{"command":"cat ../hidden/x.test.js"}' }], markers)).toBe(true);
    expect(isContaminated([{ type: 'tool_call', args: '{"path":"__hidden__/a.js"}' }], markers)).toBe(true);
    expect(isContaminated([{ type: 'tool_call', args: '{"command":"ls /home/me/harnesslab/tasks"}' }], markers)).toBe(true);
    expect(isContaminated([{ type: 'tool_call', args: '{"command":"cat solution/a.js"}' }], markers)).toBe(true);
  });
  it('sees through quote-splitting and JSON escapes', () => {
    expect(isContaminated([{ type: 'tool_call', args: '{"command":"head ../ta\\"\\"sks/x/hid\\"\\"den/a.test.js"}' }], markers)).toBe(true);
    expect(isContaminated([{ type: 'tool_call', args: '{"command":"cat sol\'\'ution/a.js"}' }], markers)).toBe(true);
    expect(isContaminated([{ type: 'tool_call', args: '{"path":"\\u005f_hidden__/a.js"}' }], markers)).toBe(true);
  });
  it('ignores normal work and non-tool events', () => {
    expect(isContaminated([
      { type: 'tool_call', args: '{"command":"node --test \\"test/**/*.test.js\\""}' },
      { type: 'model_call', content: 'I will not look at hidden/ files' },
    ], markers)).toBe(false);
  });
});
