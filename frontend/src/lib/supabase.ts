import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useSettings } from '@/stores/settings';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Supabase is optional: only created when the deployment configures it. */
export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;

/** Keep the API access token in sync with the Supabase session. */
export function initSupabaseAuth() {
  if (!supabase) return;
  const apply = (token: string | undefined) => {
    const s = useSettings.getState();
    if (s.authMode === 'supabase' || (s.authMode === 'auto' && token)) s.update({ accessToken: token ?? '' });
  };
  void supabase.auth.getSession().then(({ data }) => apply(data.session?.access_token));
  supabase.auth.onAuthStateChange((_event, session) => apply(session?.access_token));
}
