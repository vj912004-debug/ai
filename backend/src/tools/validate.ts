import { JsonSchema } from '../models/llm.types';

interface PropSchema {
  type?: string | string[];
  enum?: unknown[];
  format?: string;
  items?: PropSchema;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  default?: unknown;
}

export class ToolArgumentError extends Error {}

/**
 * Validates and coerces model-produced tool arguments against the tool's
 * JSON schema. Small models often send numbers as strings or omit optional
 * fields; we coerce where it is unambiguous and reject everything else.
 * Unknown properties are dropped - arguments can never smuggle extra input.
 */
export function validateArgs(schema: JsonSchema, raw: unknown): Record<string, unknown> {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const props = (schema.properties ?? {}) as Record<string, PropSchema>;
  const out: Record<string, unknown> = {};

  for (const [key, prop] of Object.entries(props)) {
    let value = input[key];
    if (value === undefined || value === null || value === '') {
      if (prop.default !== undefined) out[key] = prop.default;
      continue;
    }
    value = coerce(key, prop, value);
    if (value !== undefined) out[key] = value;
  }
  for (const req of schema.required ?? []) {
    if (out[req] === undefined) throw new ToolArgumentError(`Missing required argument "${req}"`);
  }
  return out;
}

function coerce(key: string, prop: PropSchema, value: unknown): unknown {
  const type = Array.isArray(prop.type) ? prop.type.find((t) => t !== 'null') : prop.type;
  switch (type) {
    case 'string': {
      const s = String(value).trim();
      if (prop.enum && !prop.enum.includes(s)) {
        const lowered = s.toLowerCase().replace(/[\s-]+/g, '_');
        if (prop.enum.includes(lowered)) return lowered;
        throw new ToolArgumentError(`Argument "${key}" must be one of: ${prop.enum.join(', ')}`);
      }
      if (prop.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        throw new ToolArgumentError(`Argument "${key}" must be a date in YYYY-MM-DD format`);
      }
      return s.slice(0, prop.maxLength ?? 500);
    }
    case 'integer':
    case 'number': {
      const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
      if (!Number.isFinite(n)) throw new ToolArgumentError(`Argument "${key}" must be a number`);
      let v = type === 'integer' ? Math.round(n) : n;
      if (prop.minimum !== undefined) v = Math.max(prop.minimum, v);
      if (prop.maximum !== undefined) v = Math.min(prop.maximum, v);
      return v;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      return ['true', '1', 'yes'].includes(String(value).toLowerCase());
    case 'array': {
      const arr = Array.isArray(value) ? value : String(value).split(',').map((s) => s.trim()).filter(Boolean);
      return arr.slice(0, 100).map((v, i) => (prop.items ? coerce(`${key}[${i}]`, prop.items, v) : v));
    }
    default:
      return value;
  }
}
