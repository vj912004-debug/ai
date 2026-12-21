import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useStatus } from '@/hooks/use-status';
import { Sidebar } from './sidebar';
import { ModelStatus } from './model-status';

export function AppShell() {
  const desktop = useMediaQuery('(min-width: 768px)');
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const status = useStatus();
  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="flex h-full overflow-hidden">
      {desktop ? (
        <aside className="w-72 shrink-0 border-r">
          <Sidebar />
        </aside>
      ) : (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SheetDescription className="sr-only">Conversations and pages</SheetDescription>
            <Sidebar onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {!desktop && (
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-2">
            <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu />
            </Button>
            <div className="min-w-0 flex-1 truncate text-sm font-semibold">{status.data?.client.name ?? 'ERP Personal AI'}</div>
            <ModelStatus compact />
          </header>
        )}
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
