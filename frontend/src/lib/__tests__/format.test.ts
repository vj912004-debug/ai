import { compareValues, formatCell, formatCurrency, formatRelative, statusTone, toCsv } from '../format';

describe('format helpers', () => {
  it('formats currency with the client currency', () => {
    expect(formatCurrency(150000, 'INR')).toMatch(/1,50,000/);
    expect(formatCurrency(1234.5, 'USD')).toBe('$1,234.50');
  });

  it('formats cells by column type and shows a dash for missing values', () => {
    expect(formatCell(null, 'number')).toBe('—');
    expect(formatCell(12.345, 'percent')).toBe('12.3%');
    expect(formatCell('2026-01-05', 'date')).toMatch(/2026/);
    expect(formatCell('abc', 'currency')).toBe('abc');
  });

  it('sorts numbers numerically and empty values last', () => {
    const values = [10, null, 2, 33];
    expect([...values].sort(compareValues)).toEqual([2, 10, 33, null]);
    expect(['J-10', 'J-2'].sort(compareValues)).toEqual(['J-2', 'J-10']);
  });

  it('maps statuses to tones', () => {
    expect(statusTone('Completed')).toBe('success');
    expect(statusTone('DELAYED')).toBe('destructive');
    expect(statusTone('in progress')).toBe('warning');
    expect(statusTone('foo')).toBe('secondary');
  });

  it('exports CSV with quoting and formula-injection protection', () => {
    const csv = toCsv(
      [
        { key: 'a', label: 'Name' },
        { key: 'b', label: 'Value' },
      ],
      [
        { a: 'Acme, Inc', b: -5 },
        { a: '=HYPERLINK("x")', b: 'say "hi"' },
      ],
    );
    expect(csv.split('\r\n')).toEqual(['Name,Value', '"Acme, Inc",-5', `"'=HYPERLINK(""x"")","say ""hi"""`]);
  });

  it('formats relative times', () => {
    const now = new Date('2026-01-10T12:00:00Z');
    expect(formatRelative('2026-01-10T11:59:30Z', now)).toBe('just now');
    expect(formatRelative('2026-01-10T10:00:00Z', now)).toBe('2h ago');
  });
});
