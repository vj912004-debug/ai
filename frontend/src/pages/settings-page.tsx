import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, LogIn, LogOut, XCircle } from 'lucide-react';
import { useSettings, type AuthMode } from '@/stores/settings';
import { supabase } from '@/lib/supabase';
import { useStatus } from '@/hooks/use-status';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/select';

export function SettingsPage() {
  const settings = useSettings();
  const qc = useQueryClient();
  const status = useStatus();
  const [draft, setDraft] = useState({ apiBaseUrl: settings.apiBaseUrl, clientId: settings.clientId, apiKey: settings.apiKey, authMode: settings.authMode });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = () => {
    settings.update(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    void qc.invalidateQueries();
  };

  const signIn = async () => {
    if (!supabase) return;
    setAuthMsg(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return setAuthMsg(error.message);
    settings.update({ accessToken: data.session?.access_token ?? '', authMode: 'supabase' });
    setDraft((d) => ({ ...d, authMode: 'supabase' }));
    setAuthMsg('Signed in.');
    void qc.invalidateQueries();
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    settings.update({ accessToken: '' });
    void qc.invalidateQueries();
  };

  const s = status.data;
  return (
    <Page title="Settings" description="Connection, sign-in and appearance. Settings are stored in this browser only.">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {status.error && <p className="text-destructive">{(status.error as Error).message}</p>}
          {s && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Row label="Overall" ok={s.status === 'ready'} value={s.status} />
              <Row label="Deployment" value={s.deploymentMode} />
              <Row label="Chat model" ok={s.model.chatModel.available} value={`${s.model.chatModel.name}${s.model.chatModel.loaded ? ' (loaded)' : ''}`} />
              <Row label="Embedding model" ok={s.model.embeddingModel.available} value={s.model.embeddingModel.name} />
              <Row label="Ollama" ok={s.model.reachable} value={s.model.reachable ? `reachable${s.model.version ? ` v${s.model.version}` : ''}` : 'unreachable'} />
              <Row label="Database" ok={s.database.ok} value={s.database.ok ? 'connected' : 'unavailable'} />
              <Row label="Client" value={`${s.client.name} (${s.client.slug})`} />
              <Row label="Signed in as" value={`${s.user.email ?? s.user.id ?? 'integration'} · ${s.user.authMethod}`} />
              {Object.entries(s.client.dataSources).map(([name, ds]) => (
                <Row key={name} label={`Data source “${name}”`} ok={ds.ok} value={ds.ok ? ds.kind : ds.error ?? 'error'} />
              ))}
              <div className="sm:col-span-2">
                <div className="mb-1 text-xs text-muted-foreground">Permissions</div>
                <div className="flex flex-wrap gap-1">
                  {s.user.permissions.map((p) => (
                    <Badge key={p} variant="secondary">
                      {p}
                    </Badge>
                  ))}
                </div>
              </div>
              {s.client.configErrors.length > 0 && <p className="text-xs text-destructive sm:col-span-2">{s.client.configErrors.join('; ')}</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {supabase && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sign in</CardTitle>
            <CardDescription>Sign in with your company account (Supabase Auth). Your permissions and row-level security come from your account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {settings.accessToken ? (
              <Button variant="outline" onClick={() => void signOut()}>
                <LogOut /> Sign out
              </Button>
            ) : (
              <form
                className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  void signIn();
                }}
              >
                <Input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
                <Input type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Password" />
                <Button type="submit">
                  <LogIn /> Sign in
                </Button>
              </form>
            )}
            {authMsg && <p className="text-sm text-muted-foreground">{authMsg}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Connection</CardTitle>
          <CardDescription>Leave the API address empty when the app is served by the same server as the API (recommended).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="api-base">API address</Label>
              <Input id="api-base" placeholder="https://ai.example.com" value={draft.apiBaseUrl} onChange={(e) => setDraft({ ...draft, apiBaseUrl: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="client-id">Client (tenant) ID or slug</Label>
              <Input id="client-id" placeholder="acme" value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auth-mode">Authentication</Label>
              <NativeSelect id="auth-mode" value={draft.authMode} onChange={(e) => setDraft({ ...draft, authMode: e.target.value as AuthMode })}>
                <option value="auto">Automatic</option>
                <option value="supabase">User sign-in (JWT)</option>
                <option value="apiKey">Integration API key</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="api-key">API key</Label>
              <Input id="api-key" type="password" autoComplete="off" placeholder="erpai_…" value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            API keys give access with the key’s own permissions. Use them only on trusted internal devices; employee access should use sign-in.
          </p>
          <Button onClick={save}>{saved ? 'Saved' : 'Save'}</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            {(['light', 'dark', 'system'] as const).map((t) => (
              <Button key={t} variant={settings.theme === t ? 'default' : 'outline'} size="sm" onClick={() => settings.setTheme(t)} className="capitalize">
                {t}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>
    </Page>
  );
}

function Row({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
        {ok === true && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
        {ok === false && <XCircle className="h-4 w-4 shrink-0 text-destructive" />}
        <span className="truncate">{value}</span>
      </span>
    </div>
  );
}
