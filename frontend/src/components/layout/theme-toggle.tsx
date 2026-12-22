import { Monitor, Moon, Sun } from 'lucide-react';
import { useSettings, type Theme } from '@/stores/settings';
import { Button } from '@/components/ui/button';

const NEXT: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' };

export function ThemeToggle() {
  const theme = useSettings((s) => s.theme);
  const setTheme = useSettings((s) => s.setTheme);
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <Button variant="ghost" size="icon" onClick={() => setTheme(NEXT[theme])} aria-label={`Theme: ${theme}. Switch theme`} title={`Theme: ${theme}`}>
      <Icon />
    </Button>
  );
}
