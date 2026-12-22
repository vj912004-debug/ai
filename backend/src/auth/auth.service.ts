import { Inject, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { Request } from 'express';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { ClientsService } from '../clients/clients.service';
import { ClientRecord } from '../clients/client-config';
import { RequestContext } from '../common/types';
import { ALL_PERMISSIONS, expandPermissions, intersectPermissions } from './permissions';
import { asStringArray, claimAt, verifyJwt } from './jwt-verifier';

/**
 * Resolves who is calling and on behalf of which client.
 *
 *  1. Client portal backend → `x-api-key` (+ optional end-user Bearer JWT or `x-user-id`)
 *  2. Signed-in user (our dashboard / a Supabase portal) → Bearer JWT + `x-client-id`
 *  3. Development only → no credentials, uses DEV_CLIENT_SLUG with full permissions
 */
@Injectable()
export class AuthService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clients: ClientsService,
  ) {}

  async authenticate(req: Request): Promise<RequestContext> {
    const mode = this.config.auth.mode;
    const requestId = (req.headers['x-request-id'] as string) || randomUUID();
    const apiKey = header(req, 'x-api-key');
    const bearer = extractBearer(req);

    if (apiKey) {
      if (mode === 'supabase') throw new UnauthorizedException('API key authentication is disabled (AUTH_MODE=supabase)');
      return this.fromApiKey(req, apiKey, bearer, requestId);
    }
    if (bearer) {
      if (mode === 'api_key') throw new UnauthorizedException('JWT authentication is disabled (AUTH_MODE=api_key)');
      return this.fromJwt(req, bearer, requestId);
    }
    if (mode === 'dev') return this.devContext(req, requestId);
    throw new UnauthorizedException('Missing credentials: send x-api-key or Authorization: Bearer <token>');
  }

  private async devContext(req: Request, requestId: string): Promise<RequestContext> {
    const slug = header(req, 'x-client-id') ?? this.config.auth.devClientSlug;
    const client = await this.clients.find(slug);
    if (!client) {
      throw new UnauthorizedException(
        `Dev client "${slug}" not found. Run "npm run db:seed" (development) or create a client with "npm run client:create".`,
      );
    }
    return {
      requestId,
      clientId: client.id,
      clientSlug: client.slug,
      clientName: client.name,
      userId: header(req, 'x-user-id') ?? this.config.auth.devUserId,
      permissions: new Set(ALL_PERMISSIONS),
      authMethod: 'dev',
    };
  }

  private async fromApiKey(req: Request, key: string, bearer: string | undefined, requestId: string): Promise<RequestContext> {
    const verified = await this.clients.verifyApiKey(key);
    if (!verified) throw new UnauthorizedException('Invalid, expired or revoked API key');
    const { client, apiKey } = verified;
    let permissions = expandPermissions(apiKey.permissions, []);
    let userId: string | null = null;
    let userJwt: string | undefined;
    let userClaims: Record<string, unknown> | undefined;
    let userEmail: string | undefined;

    if (bearer) {
      // End user token issued by the client's own auth (e.g. its Supabase project).
      const jwtCfg = client.config.jwt;
      const secret = jwtCfg?.secretEnv ? process.env[jwtCfg.secretEnv] : undefined;
      if (!secret && !jwtCfg?.jwksUrl) {
        throw new UnauthorizedException('This client has no JWT verification configured; send x-user-id instead');
      }
      const claims = await verifyJwt(bearer, { secret, jwksUrl: jwtCfg?.jwksUrl, issuer: jwtCfg?.issuer, audience: jwtCfg?.audience }).catch(() => {
        throw new UnauthorizedException('Invalid end-user token');
      });
      userClaims = claims as Record<string, unknown>;
      userId = String(claims.sub ?? '');
      userJwt = bearer;
      userEmail = typeof claims.email === 'string' ? claims.email : undefined;
      const userPerms = this.permissionsFromClaims(client, userClaims);
      permissions = intersectPermissions(permissions, userPerms);
    } else {
      // Trusted server-to-server call acting on behalf of a portal user.
      userId = header(req, 'x-user-id') ?? null;
      const requested = header(req, 'x-user-permissions');
      const roles = asStringArray(header(req, 'x-user-roles'));
      if (requested || roles.length) {
        permissions = intersectPermissions(permissions, expandPermissions(asStringArray(requested), roles, client.config.rolePermissions));
      }
    }

    return {
      requestId,
      clientId: client.id,
      clientSlug: client.slug,
      clientName: client.name,
      userId,
      userEmail,
      userJwt,
      userClaims,
      permissions,
      authMethod: 'api_key',
      apiKeyId: apiKey.id,
    };
  }

  private permissionsFromClaims(client: ClientRecord, claims: Record<string, unknown>): Set<string> {
    const cfg = client.config.jwt;
    const direct = asStringArray(claimAt(claims, cfg?.permissionsClaim ?? 'app_metadata.ai_permissions'));
    const roles = asStringArray(claimAt(claims, cfg?.roleClaim ?? 'app_metadata.role'));
    return expandPermissions(direct, roles.length ? roles : ['viewer'], client.config.rolePermissions);
  }

  /**
   * End-user token issued by a CLIENT's own identity provider (its Supabase project or
   * portal), sent directly by the browser with x-client-id - e.g. the embedded UI.
   * Verified with the client's `jwt` config; permissions come from the token's roles/claims.
   */
  private async fromClientJwt(client: ClientRecord, token: string, requestId: string): Promise<RequestContext> {
    const jwtCfg = client.config.jwt!;
    const secret = jwtCfg.secretEnv ? process.env[jwtCfg.secretEnv] : undefined;
    const claims = (await verifyJwt(token, { secret, jwksUrl: jwtCfg.jwksUrl, issuer: jwtCfg.issuer, audience: jwtCfg.audience }).catch(() => {
      throw new UnauthorizedException('Invalid or expired access token');
    })) as Record<string, unknown>;
    const userId = String(claims.sub ?? '');
    if (!userId) throw new UnauthorizedException('Token has no subject');
    return {
      requestId,
      clientId: client.id,
      clientSlug: client.slug,
      clientName: client.name,
      userId,
      userEmail: typeof claims.email === 'string' ? claims.email : undefined,
      userJwt: token,
      userClaims: claims,
      permissions: this.permissionsFromClaims(client, claims),
      authMethod: 'jwt',
    };
  }

  private async fromJwt(req: Request, token: string, requestId: string): Promise<RequestContext> {
    const explicitClient = header(req, 'x-client-id');
    if (explicitClient) {
      const client = await this.clients.find(explicitClient);
      if (client && client.status === 'active' && client.config.jwt && (client.config.jwt.secretEnv || client.config.jwt.jwksUrl)) {
        return this.fromClientJwt(client, token, requestId);
      }
    }
    const { supabaseJwtSecret, supabaseJwksUrl, supabaseIssuer } = this.config.auth;
    if (!supabaseJwtSecret && !supabaseJwksUrl) {
      throw new UnauthorizedException('JWT authentication is not configured (SUPABASE_JWT_SECRET / SUPABASE_JWKS_URL)');
    }
    const claims = (await verifyJwt(token, { secret: supabaseJwtSecret, jwksUrl: supabaseJwksUrl, issuer: supabaseIssuer }).catch(() => {
      throw new UnauthorizedException('Invalid or expired access token');
    })) as Record<string, unknown>;
    const userId = String(claims.sub ?? '');
    if (!userId) throw new UnauthorizedException('Token has no subject');

    const requestedClient =
      header(req, 'x-client-id') ??
      (claimAt(claims, 'app_metadata.client_id') as string | undefined) ??
      (claimAt(claims, 'app_metadata.client_slug') as string | undefined);

    let client: ClientRecord | null = null;
    if (requestedClient) {
      client = await this.clients.find(requestedClient);
    } else {
      const memberships = await this.clients.listMembershipsForUser(userId);
      if (memberships.length === 1) client = await this.clients.find(memberships[0].client_id);
      else if (memberships.length > 1) throw new ForbiddenException('Select a client with the x-client-id header');
    }
    if (!client || client.status !== 'active') throw new ForbiddenException('Unknown or inactive client');

    const membership = await this.clients.getMembership(client.id, userId);
    if (!membership) throw new ForbiddenException('You are not a member of this client');

    return {
      requestId,
      clientId: client.id,
      clientSlug: client.slug,
      clientName: client.name,
      userId,
      userEmail: typeof claims.email === 'string' ? claims.email : undefined,
      userJwt: token,
      userClaims: claims,
      permissions: expandPermissions(membership.permissions, [membership.role], client.config.rolePermissions),
      authMethod: 'jwt',
    };
  }
}

function header(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.trim() ? s.trim() : undefined;
}

function extractBearer(req: Request): string | undefined {
  const auth = header(req, 'authorization');
  if (!auth) return undefined;
  const [scheme, token] = auth.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}
