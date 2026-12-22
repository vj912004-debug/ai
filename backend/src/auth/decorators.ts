import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { RequestContext } from '../common/types';

export const IS_PUBLIC = 'isPublic';
export const IS_ADMIN = 'isAdmin';
export const REQUIRED_PERMISSIONS = 'requiredPermissions';

/** Route needs no authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route needs the ADMIN_API_KEY (x-admin-key header). */
export const AdminOnly = () => SetMetadata(IS_ADMIN, true);
/** Route needs all listed permissions. */
export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const Ctx = createParamDecorator((_data: unknown, ctx: ExecutionContext): RequestContext => {
  const req = ctx.switchToHttp().getRequest();
  return req.aiContext as RequestContext;
});
