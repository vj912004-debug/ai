import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';

export function useStatus() {
  return useQuery({ queryKey: ['status'], queryFn: api.status, refetchInterval: 30_000, staleTime: 10_000 });
}

export function useCurrency(): string {
  return useStatus().data?.client.currency ?? 'USD';
}

export function useHasPermission(permission: string): boolean {
  const perms = useStatus().data?.user.permissions;
  if (!perms) return true; // optimistic until status loads; the API still enforces
  return perms.some((p) => p === '*' || p === permission || (p.endsWith('.*') && permission.startsWith(p.slice(0, -1))));
}
