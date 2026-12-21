import { useSettings } from '@/stores/settings';
import { queryClient } from './query';

/**
 * Embedding inside a client ERP/CRM portal (iframe).
 *
 * The host page passes the signed-in employee's JWT with postMessage, never in the URL:
 *   iframe.contentWindow.postMessage({ type: 'erp-ai:auth', accessToken, clientId }, 'https://ai.example.com')
 *
 * Only origins listed in VITE_EMBED_ALLOWED_ORIGINS (comma separated) are accepted.
 */
const allowed = String(import.meta.env.VITE_EMBED_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export function isEmbedded(): boolean {
  try {
    return window.self !== window.top || new URLSearchParams(window.location.search).has('embed');
  } catch {
    return true;
  }
}

export function initEmbedBridge() {
  const params = new URLSearchParams(window.location.search);
  const client = params.get('client');
  if (client) useSettings.getState().update({ clientId: client });
  const theme = params.get('theme');
  if (theme === 'light' || theme === 'dark') useSettings.getState().setTheme(theme);

  if (!isEmbedded()) return;
  window.addEventListener('message', (event: MessageEvent) => {
    if (!allowed.includes(event.origin)) return;
    const data = event.data as { type?: string; accessToken?: string; clientId?: string; theme?: string };
    if (data?.type === 'erp-ai:auth' && typeof data.accessToken === 'string') {
      useSettings.getState().update({
        accessToken: data.accessToken,
        authMode: 'auto',
        ...(data.clientId ? { clientId: data.clientId } : {}),
      });
      void queryClient.invalidateQueries();
    }
    if (data?.type === 'erp-ai:theme' && (data.theme === 'light' || data.theme === 'dark')) {
      useSettings.getState().setTheme(data.theme);
    }
  });
  // Tell the host we are ready to receive credentials.
  for (const origin of allowed) window.parent?.postMessage({ type: 'erp-ai:ready' }, origin);
}
