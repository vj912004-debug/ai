import { expandPermissions, hasPermission, intersectPermissions } from './permissions';

describe('permissions', () => {
  it('supports exact and wildcard grants', () => {
    expect(hasPermission(['erp.*'], 'erp.production.read')).toBe(true);
    expect(hasPermission(['erp.*'], 'crm.sales.read')).toBe(false);
    expect(hasPermission(['*'], 'anything')).toBe(true);
    expect(hasPermission([], 'ai.chat')).toBe(false);
  });

  it('expands roles with client overrides', () => {
    const p = expandPermissions([], ['production']);
    expect(p.has('erp.production.read')).toBe(true);
    expect(p.has('accounts.read')).toBe(false);
    const custom = expandPermissions(['accounts.read'], ['planner'], { planner: ['ai.chat'] });
    expect([...custom].sort()).toEqual(['accounts.read', 'ai.chat']);
  });

  it('intersects API key scope with user permissions', () => {
    const p = intersectPermissions(['ai.chat', 'erp.*'], ['*']);
    expect(p.has('erp.inventory.read')).toBe(true);
    expect(p.has('accounts.read')).toBe(false);
  });
});
