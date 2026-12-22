export * from './common';
export * from './production.adapter';
export * from './processing.adapter';
export * from './inventory.adapter';
export * from './purchase.adapter';
export * from './sales.adapter';
export * from './customers.adapter';
export * from './accounts.adapter';
export * from './documents.adapter';
export * from './reports.adapter';

import { AccountsAdapter } from './accounts.adapter';
import { CustomersAdapter } from './customers.adapter';
import { DocumentsAdapter } from './documents.adapter';
import { InventoryAdapter } from './inventory.adapter';
import { ProcessingSheetAdapter } from './processing.adapter';
import { ProductionAdapter } from './production.adapter';
import { PurchaseAdapter } from './purchase.adapter';
import { ReportsAdapter } from './reports.adapter';
import { SalesAdapter } from './sales.adapter';

/** The full set of domain adapters resolved for one client. Missing = not configured. */
export interface ClientAdapters {
  production?: ProductionAdapter;
  processing?: ProcessingSheetAdapter;
  inventory?: InventoryAdapter;
  purchase?: PurchaseAdapter;
  sales?: SalesAdapter;
  customers?: CustomersAdapter;
  accounts?: AccountsAdapter;
  documents?: DocumentsAdapter;
  reports?: ReportsAdapter;
}

export type DomainName = keyof ClientAdapters;
export const DOMAIN_NAMES: DomainName[] = [
  'production', 'processing', 'inventory', 'purchase', 'sales', 'customers', 'accounts', 'documents', 'reports',
];
