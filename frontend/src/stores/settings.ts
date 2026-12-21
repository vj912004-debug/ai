import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'light' | 'dark' | 'system';
export type AuthMode = 'auto' | 'apiKey' | 'supabase';

export interface SettingsState {
  theme: Theme;
  /** API origin; empty = same origin (served behind the same proxy) or VITE_API_BASE_URL. */
  apiBaseUrl: string;
  authMode: AuthMode;
  /** Tenant id or slug sent as x-client-id with user JWTs. */
  clientId: string;
  /** Integration API key (only for trusted internal deployments; never ship in a public bundle). */
  apiKey: string;
  /** Bearer token: a Supabase session or a token handed over by the host ERP portal. */
  accessToken: string;
  sidebarOpen: boolean;
  setTheme: (t: Theme) => void;
  update: (patch: Partial<Omit<SettingsState, 'update' | 'setTheme'>>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'system',
      apiBaseUrl: '',
      authMode: 'auto',
      clientId: '',
      apiKey: '',
      accessToken: '',
      sidebarOpen: true,
      setTheme: (theme) => set({ theme }),
      update: (patch) => set(patch),
    }),
    {
      name: 'erp-ai-settings',
      // Access tokens handed over by a host portal live only in memory.
      partialize: ({ accessToken: _token, ...rest }) => rest,
    },
  ),
);

export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', Boolean(dark));
}
