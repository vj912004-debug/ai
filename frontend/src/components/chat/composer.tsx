import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, Loader2, Paperclip, Square, X } from 'lucide-react';
import { api } from '@/api/client';
import type { PendingAttachment } from '@/stores/chat';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const ACCEPTED_FILES = '.pdf,.xlsx,.xls,.csv,.xml,.txt,.md,.json,.png,.jpg,.jpeg,.tif,.tiff,.webp';

interface UploadItem extends PendingAttachment {
  status: 'uploading' | 'ready' | 'failed';
  error?: string;
}

export function Composer({
  onSend,
  onStop,
  streaming,
  disabled,
  canUpload = true,
}: {
  onSend: (message: string, attachments: PendingAttachment[]) => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  canUpload?: boolean;
}) {
  const [value, setValue] = useState('');
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const uploading = uploads.some((u) => u.status === 'uploading');
  const canSend = value.trim().length > 0 && !streaming && !uploading && !disabled;

  const resize = () => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  const submit = () => {
    if (!canSend) return;
    onSend(
      value,
      uploads.filter((u) => u.status === 'ready').map(({ id, filename }) => ({ id, filename })),
    );
    setValue('');
    setUploads([]);
    requestAnimationFrame(resize);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files).slice(0, 5)) {
      const tempId = `tmp-${file.name}-${Date.now()}`;
      setUploads((u) => [...u, { id: tempId, filename: file.name, status: 'uploading' }]);
      try {
        const doc = await api.uploadDocument(file);
        setUploads((u) =>
          u.map((x) =>
            x.id === tempId
              ? doc.status === 'failed'
                ? { ...x, status: 'failed', error: doc.error ?? 'Processing failed' }
                : { id: doc.id, filename: doc.filename, status: 'ready' }
              : x,
          ),
        );
      } catch (err) {
        setUploads((u) => u.map((x) => (x.id === tempId ? { ...x, status: 'failed', error: (err as Error).message } : x)));
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div
      className="rounded-2xl border bg-card shadow-sm focus-within:ring-1 focus-within:ring-ring"
      onDragOver={(e) => canUpload && e.preventDefault()}
      onDrop={(e) => {
        if (!canUpload) return;
        e.preventDefault();
        void onFiles(e.dataTransfer.files);
      }}
    >
      {uploads.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-3">
          {uploads.map((u) => (
            <span
              key={u.id}
              title={u.error}
              className={cn(
                'inline-flex max-w-[14rem] items-center gap-1.5 rounded-md border px-2 py-1 text-xs',
                u.status === 'failed' ? 'border-destructive/50 text-destructive' : 'bg-muted/50',
              )}
            >
              {u.status === 'uploading' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Paperclip className="h-3 w-3" />}
              <span className="truncate">{u.filename}</span>
              <button type="button" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))} aria-label={`Remove ${u.filename}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2 p-2">
        {canUpload && (
          <>
            <input ref={fileRef} type="file" accept={ACCEPTED_FILES} multiple hidden onChange={(e) => void onFiles(e.target.files)} data-testid="file-input" />
            <Button type="button" variant="ghost" size="icon" className="shrink-0 rounded-xl" onClick={() => fileRef.current?.click()} aria-label="Attach file" title="Attach PDF, Excel, CSV, XML or image">
              <Paperclip />
            </Button>
          </>
        )}
        <textarea
          ref={textRef}
          value={value}
          rows={1}
          onChange={(e) => {
            setValue(e.target.value);
            resize();
          }}
          onKeyDown={onKeyDown}
          placeholder="Ask about your ERP, CRM or documents…"
          aria-label="Message"
          className="max-h-[200px] min-h-[36px] flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        {streaming ? (
          <Button type="button" size="icon" variant="secondary" className="shrink-0 rounded-xl" onClick={onStop} aria-label="Stop generating">
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button type="button" size="icon" className="shrink-0 rounded-xl" onClick={submit} disabled={!canSend} aria-label="Send message">
            <ArrowUp />
          </Button>
        )}
      </div>
    </div>
  );
}
