import { ToolArgumentError, validateArgs } from './validate';

const schema = {
  type: 'object',
  properties: {
    period: { type: 'string', enum: ['today', 'this_month'] },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    from: { type: 'string', format: 'date' },
    flag: { type: 'boolean', default: true },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['period'],
};

describe('validateArgs', () => {
  it('coerces model output and drops unknown keys', () => {
    expect(validateArgs(schema, { period: 'This Month', limit: '500', tags: 'a, b', sql: 'DROP' })).toEqual({
      period: 'this_month',
      limit: 100,
      flag: true,
      tags: ['a', 'b'],
    });
  });

  it('rejects invalid values', () => {
    expect(() => validateArgs(schema, {})).toThrow(ToolArgumentError);
    expect(() => validateArgs(schema, { period: 'forever' })).toThrow(/one of/);
    expect(() => validateArgs(schema, { period: 'today', from: '03/12/2026' })).toThrow(/YYYY-MM-DD/);
    expect(() => validateArgs(schema, { period: 'today', limit: 'many' })).toThrow(/number/);
  });
});
