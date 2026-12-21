import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileBarChart, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { api, apiUrl } from '@/api/client';
import { Page } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/select';
import { formatDate } from '@/lib/format';

const PERIODS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['this_week', 'This week'],
  ['last_week', 'Last week'],
  ['this_month', 'This month'],
  ['last_month', 'Last month'],
  ['last_7_days', 'Last 7 days'],
  ['last_30_days', 'Last 30 days'],
  ['this_quarter', 'This quarter'],
  ['this_year', 'This year'],
  ['custom', 'Custom range'],
] as const;

export function ReportsPage() {
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ['report-types'], queryFn: api.reportTypes });
  const reports = useQuery({ queryKey: ['reports'], queryFn: api.reports });
  const [type, setType] = useState('');
  const [period, setPeriod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [aiSummary, setAiSummary] = useState(true);

  useEffect(() => {
    if (!type && types.data?.length) {
      setType(types.data[0].type);
      setPeriod(types.data[0].defaultPeriod);
    }
  }, [types.data, type]);

  const generate = useMutation({
    mutationFn: (format: 'pdf' | 'xlsx') =>
      api.generateReport({
        type,
        format,
        ...(period === 'custom' ? { from, to } : { period }),
        includeAiSummary: aiSummary,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['reports'] });
      window.location.assign(apiUrl(r.downloadUrl));
    },
  });

  const selected = types.data?.find((t) => t.type === type);

  return (
    <Page title="Reports" description="PDF and Excel reports built from live ERP/CRM data, with charts, tables and data timestamps.">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Generate a report</CardTitle>
          {selected && <CardDescription>{selected.description}</CardDescription>}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="report-type">Report</Label>
              <NativeSelect
                id="report-type"
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  const def = types.data?.find((t) => t.type === e.target.value);
                  if (def) setPeriod(def.defaultPeriod);
                }}
              >
                {types.data?.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.title}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-period">Period</Label>
              <NativeSelect id="report-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
                {PERIODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {period === 'custom' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="report-from">From</Label>
                  <Input id="report-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="report-to">To</Label>
                  <Input id="report-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </div>
              </>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={aiSummary} onChange={(e) => setAiSummary(e.target.checked)} className="h-4 w-4 rounded border-input" />
            Include an AI-written executive summary (based only on the report data)
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => generate.mutate('pdf')} disabled={!type || generate.isPending || (period === 'custom' && (!from || !to))}>
              {generate.isPending && generate.variables === 'pdf' ? <Loader2 className="animate-spin" /> : <FileText />} Generate PDF
            </Button>
            <Button variant="outline" onClick={() => generate.mutate('xlsx')} disabled={!type || generate.isPending || (period === 'custom' && (!from || !to))}>
              {generate.isPending && generate.variables === 'xlsx' ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Generate Excel
            </Button>
          </div>
          {generate.error && <p className="text-sm text-destructive">{(generate.error as Error).message}</p>}
          {types.error && <p className="text-sm text-destructive">{(types.error as Error).message}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent reports</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {reports.data?.length === 0 && <p className="px-5 pb-5 text-sm text-muted-foreground">No reports generated yet.</p>}
          <ul className="divide-y">
            {reports.data?.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                {r.format === 'xlsx' ? <FileSpreadsheet className="h-5 w-5 text-success" /> : <FileBarChart className="h-5 w-5 text-destructive" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.title}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {r.filename} · {formatDate(r.created_at, true)}
                  </div>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <a href={apiUrl(r.downloadUrl)} download={r.filename}>
                    Download
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </Page>
  );
}
