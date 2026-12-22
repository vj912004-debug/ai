import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { AuthService } from './auth.service';
import { IS_ADMIN, IS_PUBLIC, REQUIRED_PERMISSIONS } from './decorators';
import { hasPermission } from './permissions';

/** Global guard: authenticates every request unless the route is @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = context.switchToHttp().getRequest<Request & { aiContext?: unknown }>();

    if (this.reflector.getAllAndOverride<boolean>(IS_ADMIN, targets)) {
      const expected = this.config.auth.adminApiKey;
      const given = req.headers['x-admin-key'];
      if (!expected) throw new ForbiddenException('Admin API is disabled (set ADMIN_API_KEY)');
      if (typeof given !== 'string' || !safeEqual(given, expected)) throw new UnauthorizedException('Invalid admin key');
      return true;
    }

    const ctx = await this.auth.authenticate(req);
    req.aiContext = ctx;
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, targets) ?? [];
    for (const p of required) {
      if (!hasPermission(ctx.permissions, p)) throw new ForbiddenException(`Missing permission: ${p}`);
    }
    return true;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
