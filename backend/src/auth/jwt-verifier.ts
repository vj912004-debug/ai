import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';

type Jwks = ReturnType<typeof createRemoteJWKSet>;
const jwksCache = new Map<string, Jwks>();

export interface JwtVerifyOptions {
  secret?: string;
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
}

/**
 * Verifies a Supabase (or any OIDC-style) access token. Supports the legacy
 * HS256 shared secret and asymmetric keys published at a JWKS URL.
 */
export async function verifyJwt(token: string, opts: JwtVerifyOptions): Promise<JWTPayload> {
  const verifyOpts = {
    issuer: opts.issuer,
    audience: opts.audience,
    clockTolerance: 30,
  };
  if (opts.jwksUrl) {
    let jwks = jwksCache.get(opts.jwksUrl);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(opts.jwksUrl));
      jwksCache.set(opts.jwksUrl, jwks);
    }
    try {
      return (await jwtVerify(token, jwks, verifyOpts)).payload;
    } catch (err) {
      if (!opts.secret) throw err;
    }
  }
  if (opts.secret) {
    const key = new TextEncoder().encode(opts.secret);
    return (await jwtVerify(token, key, { ...verifyOpts, algorithms: ['HS256'] })).payload;
  }
  throw new Error('No JWT verification key configured');
}

export function claimAt(claims: Record<string, unknown>, path: string | undefined): unknown {
  if (!path) return undefined;
  return path.split('.').reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), claims);
}

export function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === 'string' && v) return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}
