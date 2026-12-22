import { ModelOutputFilter, stripThinking } from './stream-filter';

describe('ModelOutputFilter', () => {
  it('removes <think> blocks split across chunks', () => {
    const f = new ModelOutputFilter();
    const out = ['Hel', 'lo <th', 'ink>secret reasoning</th', 'ink> world'].map((c) => f.push(c)).join('') + f.flush();
    expect(out).toBe('Hello  world');
  });

  it('captures inline <tool_call> JSON', () => {
    const f = new ModelOutputFilter();
    const out = f.push('<tool_call>{"name": "get_low_stock_materials", "arguments": {"category": "RM"}}</tool_call>') + f.flush();
    expect(out).toBe('');
    expect(f.toolCalls).toEqual([{ name: 'get_low_stock_materials', arguments: { category: 'RM' } }]);
  });

  it('keeps ordinary angle brackets', () => {
    expect(stripThinking('a < b and <b>bold</b>')).toBe('a < b and <b>bold</b>');
  });
});
