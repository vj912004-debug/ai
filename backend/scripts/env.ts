import * as dotenv from 'dotenv';
import * as path from 'path';

/** Scripts load backend/.env then the repository root .env (first value wins). */
export function loadEnv(): void {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

export function findRepoDir(...segments: string[]): string {
  // Works from backend/scripts (ts-node) and backend/dist/scripts (compiled) and /app (Docker).
  const candidates = [
    path.resolve(__dirname, '../..', ...segments),
    path.resolve(__dirname, '../../..', ...segments),
    path.resolve(process.cwd(), ...segments),
    path.resolve(process.cwd(), '..', ...segments),
  ];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('fs') as typeof import('fs');
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error(`Cannot find ${segments.join('/')} (looked in ${candidates.join(', ')})`);
  return found;
}
