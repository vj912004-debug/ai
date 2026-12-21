import { FileSpreadsheet, FileText } from 'lucide-react';
import type { DownloadPayload } from '@/api/types';
import { apiUrl } from '@/api/client';

export function Downloads({ downloads }: { downloads: DownloadPayload[] }) {
  if (!downloads.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {downloads.map((d) => {
        const Icon = d.format === 'xlsx' ? FileSpreadsheet : FileText;
        return (
          <a
            key={d.url}
            href={apiUrl(d.url)}
            download={d.filename}
            className="inline-flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm shadow-sm transition-colors hover:bg-accent"
          >
            <Icon className={d.format === 'xlsx' ? 'h-4 w-4 text-success' : 'h-4 w-4 text-destructive'} />
            <span className="max-w-[16rem] truncate font-medium">{d.filename}</span>
            <span className="text-xs uppercase text-muted-foreground">{d.format}</span>
          </a>
        );
      })}
    </div>
  );
}
