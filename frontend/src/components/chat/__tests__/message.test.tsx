import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatMessage } from '../message';
import { dedupeSources } from '../sources';
import { foldPie } from '../chart-view';
import type { UiMessage } from '@/stores/chat';

const msg: UiMessage = {
  id: 'm1',
  role: 'assistant',
  content: '**3 jobs** are delayed [S1].',
  createdAt: '2026-01-01T00:00:00Z',
  model: 'qwen2.5:7b',
  tools: [{ name: 'get_delayed_production_jobs', status: 'ok', durationMs: 20 }],
  attachments: {
    tables: [{ title: 'Delayed jobs', columns: [{ key: 'job', label: 'Job' }], rows: [{ job: 'J-1' }] }],
    sources: [
      { type: 'erp', name: 'Production jobs', detail: 'sample_erp.production_jobs', asOf: '2026-01-01T10:00:00Z' },
      { type: 'erp', name: 'Production jobs', detail: 'sample_erp.production_jobs', asOf: '2026-01-01T10:00:00Z' },
    ],
    downloads: [{ url: '/api/ai/reports/1/download?token=t', filename: 'report.pdf', format: 'pdf' }],
  },
};

describe('ChatMessage', () => {
  it('renders markdown, tool activity, tables, downloads and sources', async () => {
    render(<ChatMessage message={msg} />);
    expect(screen.getByText('3 jobs').tagName).toBe('STRONG');
    expect(screen.getByText('delayed production jobs')).toBeInTheDocument();
    expect(screen.getByText('Delayed jobs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /report.pdf/ })).toHaveAttribute('href', '/api/ai/reports/1/download?token=t');
    const sources = screen.getByTestId('sources');
    expect(sources).toHaveTextContent('1 source');
    await userEvent.click(screen.getByRole('button', { name: /1 source/ }));
    expect(screen.getByText('Production jobs')).toBeInTheDocument();
  });

  it('never renders raw HTML from the model', () => {
    render(<ChatMessage message={{ ...msg, content: '<img src=x onerror="alert(1)"> hi', attachments: {} }} />);
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('shows errors', () => {
    render(<ChatMessage message={{ ...msg, content: '', error: 'Server offline', attachments: {}, tools: [] }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Server offline');
  });
});

describe('helpers', () => {
  it('dedupes sources', () => {
    expect(dedupeSources(msg.attachments.sources!)).toHaveLength(1);
  });
  it('folds pie slices beyond 7 into Other', () => {
    const data = Array.from({ length: 10 }, (_, i) => ({ k: `c${i}`, v: i + 1 }));
    const out = foldPie(data, 'k', 'v');
    expect(out).toHaveLength(7);
    expect(out.at(-1)).toEqual({ k: 'Other', v: 1 + 2 + 3 + 4 });
  });
});
