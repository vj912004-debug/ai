import { types } from 'pg';

/**
 * Return DATE as 'YYYY-MM-DD' strings (no timezone shifting) and numeric /
 * bigint as JS numbers. ERP amounts and counts fit comfortably in a double.
 */
let installed = false;
export function installPgTypeParsers(): void {
  if (installed) return;
  installed = true;
  types.setTypeParser(1082, (v: string) => v); // date
  types.setTypeParser(1700, (v: string) => (v === null ? null : parseFloat(v))); // numeric
  types.setTypeParser(20, (v: string) => (v === null ? null : parseInt(v, 10))); // int8
}
installPgTypeParsers();
