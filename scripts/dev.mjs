#!/usr/bin/env node
// Starts the API (watch mode) and the web UI together for laptop development.
//   npm run dev          -> uses the real local Ollama (OLLAMA_BASE_URL, default http://localhost:11434)
//   npm run dev:mock     -> uses the built-in mock model on :11435 (no Ollama needed; UI/testing only)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mock = process.argv.includes('--mock');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = [];

function run(name, color, args, env = {}) {
  const child = spawn(npm, args, { cwd: root, env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) =>
    stream.on('data', (d) => out.write(d.toString().split(/\r?\n/).filter(Boolean).map((l) => prefix + l).join('\n') + '\n'));
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}exited with ${code}`);
    shutdown(code ?? 0);
  });
  children.push(child);
}

function shutdown(code) {
  for (const c of children) if (!c.killed) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const apiEnv = {};
if (mock) {
  run('mock-ai', '35', ['--prefix', 'backend', 'run', 'mock:ollama', '--', '11435']);
  apiEnv.OLLAMA_BASE_URL = 'http://127.0.0.1:11435';
}
run('api', '36', ['--prefix', 'backend', 'run', 'start:dev'], apiEnv);
run('web', '32', ['--prefix', 'frontend', 'run', 'dev']);
console.log('\nUI  → http://localhost:5173\nAPI → http://localhost:3000/api/docs\n');
