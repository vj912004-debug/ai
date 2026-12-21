import { addDays, daysBetween, previousRange, resolvePeriod, todayInTz } from './dates';

describe('dates', () => {
  const now = new Date('2026-03-18T20:00:00Z'); // 19 March in Asia/Kolkata (UTC+5:30)

  it('computes today in the client timezone', () => {
    expect(todayInTz('Asia/Kolkata', now)).toBe('2026-03-19');
    expect(todayInTz('UTC', now)).toBe('2026-03-18');
  });

  it('resolves relative periods', () => {
    expect(resolvePeriod('today', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-03-18', to: '2026-03-18' });
    expect(resolvePeriod('this_month', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-03-01', to: '2026-03-18' });
    expect(resolvePeriod('last_month', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
    // 2026-03-18 is a Wednesday -> week starts Monday 16th
    expect(resolvePeriod('this_week', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-03-16', to: '2026-03-18' });
    expect(resolvePeriod('last_week', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-03-09', to: '2026-03-15' });
    expect(resolvePeriod('this_quarter', 'UTC', undefined, undefined, now)).toMatchObject({ from: '2026-01-01' });
  });

  it('accepts explicit ranges and rejects invalid ones', () => {
    expect(resolvePeriod(undefined, 'UTC', '2026-01-05', '2026-01-10')).toMatchObject({ from: '2026-01-05', to: '2026-01-10' });
    expect(() => resolvePeriod(undefined, 'UTC', '2026-02-10', '2026-01-10')).toThrow();
    expect(() => resolvePeriod(undefined, 'UTC', 'yesterday', undefined)).toThrow();
  });

  it('computes previous ranges', () => {
    expect(previousRange({ from: '2026-03-01', to: '2026-03-18', label: '' }, 'this_month')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousRange({ from: '2026-03-10', to: '2026-03-16', label: '' })).toMatchObject({ from: '2026-03-03', to: '2026-03-09' });
  });

  it('adds days across month boundaries', () => {
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
  });
});
