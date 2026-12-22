import { useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  FileBarChart,
  FileText,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '@/api/client';
import { useHasPermission, useStatus } from '@/hooks/use-status';
import { useChat } from '@/stores/chat';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ModelStatus } from './model-status';
import { ThemeToggle } from './theme-toggle';

const NAV = [
  { to: '/documents', label: 'Documents', icon: FileText, perm: 'ai.documents.read' },
  { to: '/reports', label: 'Reports', icon: FileBarChart, perm: 'ai.reports' },
  { to: '/approvals', label: 'Approvals', icon: ShieldCheck, perm: 'ai.chat' },
  { to: '/activity', label: 'Activity log', icon: Activity, perm: 'ai.activity.read' },
];

function NavItem({ to, label, icon: Icon, onNavigate }: { to: string; label: string; icon: typeof FileText; onNavigate?: () => void }) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn('flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-accent', isActive ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground')
      }
    >
      <Icon className="h-4 w-4" />
      {label}
    </NavLink>
  );
}

function PermittedNav({ item, onNavigate }: { item: (typeof NAV)[number]; onNavigate?: () => void }) {
  const ok = useHasPermission(item.perm);
  return ok ? <NavItem to={item.to} label={item.label} icon={item.icon} onNavigate={onNavigate} /> : null;
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const [search, setSearch] = useState('');
  const navigate = useNavigate();
  const { id: activeId } = useParams();
  const qc = useQueryClient();
  const reset = useChat((s) => s.reset);
  const status = useStatus();
  const conversations = useQuery({ queryKey: ['conversations', search], queryFn: () => api.conversations(search || undefined), retry: false });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteConversation(id),
    onSuccess: (_d, id) => {
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      if (id === activeId) {
        reset();
        navigate('/');
      }
    },
  });
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => api.renameConversation(id, title),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  });

  const newChat = () => {
    reset();
    navigate('/');
    onNavigate?.();
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2 px-4 pb-2 pt-4">
        <img src="/favicon.svg" alt="" className="h-7 w-7" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{import.meta.env.VITE_APP_NAME || 'ERP Personal AI'}</div>
          <div className="truncate text-xs text-muted-foreground">{status.data?.client.name ?? 'Private assistant'}</div>
        </div>
      </div>
      <div className="space-y-1 px-3 py-2">
        <Button onClick={newChat} className="w-full justify-start" variant="outline">
          <Plus /> New conversation
        </Button>
      </div>
      <nav className="space-y-0.5 px-3 pb-2">
        <NavItem to="/" label="Chat" icon={MessageSquare} onNavigate={onNavigate} />
        {NAV.map((item) => (
          <PermittedNav key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className="px-3 pb-2 pt-1">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search conversations" className="h-8 pl-8 text-xs" aria-label="Search conversations" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 scrollbar-thin" data-testid="conversation-list">
        <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">History</div>
        {conversations.isLoading && <div className="px-2 py-1 text-xs text-muted-foreground">Loading…</div>}
        {conversations.error && <div className="px-2 py-1 text-xs text-muted-foreground">History unavailable</div>}
        {conversations.data?.length === 0 && <div className="px-2 py-1 text-xs text-muted-foreground">{search ? 'No matches' : 'No conversations yet'}</div>}
        {conversations.data?.map((c) => (
          <div key={c.id} className={cn('group flex items-center rounded-md hover:bg-accent', c.id === activeId && 'bg-accent')}>
            <NavLink to={`/c/${c.id}`} onClick={onNavigate} className="min-w-0 flex-1 px-2 py-1.5">
              <div className="truncate text-sm">{c.title || 'Untitled'}</div>
              <div className="truncate text-[11px] text-muted-foreground">{formatRelative(c.updated_at)}</div>
            </NavLink>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="mr-1 h-7 w-7 shrink-0 opacity-0 focus:opacity-100 group-hover:opacity-100" aria-label={`Options for ${c.title}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => {
                    const title = window.prompt('Rename conversation', c.title);
                    if (title?.trim()) rename.mutate({ id: c.id, title: title.trim() });
                  }}
                >
                  <Pencil /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => {
                    if (window.confirm(`Delete "${c.title}"?`)) remove.mutate(c.id);
                  }}
                >
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1 border-t px-2 py-2">
        <div className="min-w-0 flex-1">
          <ModelStatus />
        </div>
        <ThemeToggle />
        <Button variant="ghost" size="icon" asChild>
          <NavLink to="/settings" onClick={onNavigate} aria-label="Settings" title="Settings">
            <Settings />
          </NavLink>
        </Button>
      </div>
    </div>
  );
}
