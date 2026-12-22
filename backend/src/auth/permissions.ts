/**
 * Permission vocabulary. Tools, endpoints and adapters declare the
 * permission they need; users/API keys are granted permissions directly or
 * through roles (client config: rolePermissions). Wildcards: "*", "erp.*".
 */
export const PERMISSIONS = {
  CHAT: 'ai.chat',
  DOCUMENTS_READ: 'ai.documents.read',
  DOCUMENTS_WRITE: 'ai.documents.write',
  REPORTS: 'ai.reports',
  PRODUCTION_READ: 'erp.production.read',
  PROCESSING_READ: 'erp.processing.read',
  INVENTORY_READ: 'erp.inventory.read',
  PURCHASE_READ: 'erp.purchase.read',
  SALES_READ: 'crm.sales.read',
  CUSTOMERS_READ: 'crm.customers.read',
  ACCOUNTS_READ: 'accounts.read',
  ACTIONS_APPROVE: 'ai.actions.approve',
  ACTIVITY_READ: 'ai.activity.read',
} as const;

export type KnownPermission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS: string[] = Object.values(PERMISSIONS);

/** Default role → permission sets; clients can override per role in config. */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ['*'],
  manager: ['ai.*', 'erp.*', 'crm.*', 'accounts.read'],
  production: ['ai.chat', 'ai.documents.read', 'ai.reports', 'erp.production.read', 'erp.processing.read', 'erp.inventory.read'],
  sales: ['ai.chat', 'ai.documents.read', 'ai.reports', 'crm.*'],
  accounts: ['ai.chat', 'ai.documents.read', 'ai.reports', 'accounts.read', 'crm.customers.read'],
  viewer: ['ai.chat', 'ai.documents.read'],
};

export function hasPermission(granted: Iterable<string>, required: string): boolean {
  for (const g of granted) {
    if (g === '*' || g === required) return true;
    if (g.endsWith('.*') && required.startsWith(g.slice(0, -1))) return true;
  }
  return false;
}

/** Intersect two grant sets (each may contain wildcards). */
export function intersectPermissions(a: Iterable<string>, b: Iterable<string>): Set<string> {
  const listA = [...a];
  const listB = [...b];
  const result = new Set<string>();
  for (const p of ALL_PERMISSIONS) {
    if (hasPermission(listA, p) && hasPermission(listB, p)) result.add(p);
  }
  return result;
}

/** Expand roles + direct permissions into a concrete permission set. */
export function expandPermissions(
  direct: string[],
  roles: string[],
  rolePermissions: Record<string, string[]> = {},
): Set<string> {
  const grants = [...direct];
  for (const role of roles) {
    grants.push(...(rolePermissions[role] ?? DEFAULT_ROLE_PERMISSIONS[role] ?? []));
  }
  const result = new Set<string>();
  for (const p of ALL_PERMISSIONS) if (hasPermission(grants, p)) result.add(p);
  return result;
}
