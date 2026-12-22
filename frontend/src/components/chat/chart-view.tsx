import type React from "react";
import { useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ChartPayload, TablePayload } from '@/api/types';
import { Button } from '@/components/ui/button';
import { formatNumber, isNumeric } from '@/lib/format';
import { DataTable } from './data-table';

/** Categorical slots in fixed order (validated palette, see index.css). */
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);
const MAX_PIE_SLICES = 7;

const axisTick = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const tooltipStyle = {
  backgroundColor: 'hsl(var(--popover))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 8,
  fontSize: 12,
  color: 'hsl(var(--popover-foreground))',
};

const legendText = (value: string) => <span style={{ color: 'hsl(var(--foreground))' }}>{value}</span>;

const compact = (v: unknown) =>
  isNumeric(v) ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(v) : String(v ?? '');
const full = (v: unknown) => (isNumeric(v) ? formatNumber(v) : String(v ?? ''));

/** Pie charts beyond 7 slices fold the tail into "Other" instead of generating new hues. */
export function foldPie(data: Record<string, unknown>[], xKey: string, valueKey: string) {
  if (data.length <= MAX_PIE_SLICES) return data;
  const sorted = [...data].sort((a, b) => Number(b[valueKey] ?? 0) - Number(a[valueKey] ?? 0));
  const head = sorted.slice(0, MAX_PIE_SLICES - 1);
  const rest = sorted.slice(MAX_PIE_SLICES - 1).reduce((s, r) => s + Number(r[valueKey] ?? 0), 0);
  return [...head, { [xKey]: 'Other', [valueKey]: rest }];
}

function asTable(chart: ChartPayload): TablePayload {
  return {
    title: chart.title,
    columns: [{ key: chart.xKey, label: chart.xKey.replace(/_/g, ' ') }, ...chart.series.map((s) => ({ key: s.key, label: s.label, type: 'number' as const }))],
    rows: chart.data,
  };
}

export function ChartView({ chart }: { chart: ChartPayload }) {
  const [showTable, setShowTable] = useState(false);
  const series = chart.series.slice(0, 8);
  const multi = series.length > 1;
  const common = { data: chart.data, margin: { top: 8, right: 12, left: 0, bottom: 4 } };
  const grid = <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="0" />;
  const xAxis = <XAxis dataKey={chart.xKey} tick={axisTick} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} minTickGap={8} />;
  const yAxis = <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={compact} width={48} />;
  const tooltip = <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => full(v)} cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }} />;
  const legend = multi ? <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} formatter={legendText} /> : null;

  let body: React.ReactElement;
  if (chart.type === 'pie') {
    const valueKey = series[0]?.key ?? 'value';
    const data = foldPie(chart.data, chart.xKey, valueKey);
    body = (
      <PieChart>
        <Pie data={data} dataKey={valueKey} nameKey={chart.xKey} innerRadius="55%" outerRadius="85%" paddingAngle={1} stroke="hsl(var(--card))" strokeWidth={2}>
          {data.map((_, i) => (
            <Cell key={i} fill={SERIES[i % SERIES.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => full(v)} />
        <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" iconSize={8} formatter={legendText} />
      </PieChart>
    );
  } else if (chart.type === 'line') {
    body = (
      <LineChart {...common}>
        {grid}
        {xAxis}
        {yAxis}
        <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => full(v)} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }} />
        {legend}
        {series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={chart.data.length <= 31 ? { r: 3, strokeWidth: 0, fill: SERIES[i] } : false} activeDot={{ r: 5, stroke: 'hsl(var(--card))', strokeWidth: 2 }} />
        ))}
      </LineChart>
    );
  } else if (chart.type === 'area') {
    body = (
      <AreaChart {...common}>
        {grid}
        {xAxis}
        {yAxis}
        <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => full(v)} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }} />
        {legend}
        {series.map((s, i) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} fill={SERIES[i]} fillOpacity={0.15} />
        ))}
      </AreaChart>
    );
  } else {
    body = (
      <BarChart {...common} barGap={2} barCategoryGap="25%">
        {grid}
        {xAxis}
        {yAxis}
        {tooltip}
        {legend}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={36} />
        ))}
      </BarChart>
    );
  }

  return (
    <div className="rounded-lg border bg-card" data-testid="chart-view">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <div className="truncate text-sm font-semibold">{chart.title}</div>
        <Button variant="ghost" size="sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable} title={showTable ? 'Show chart' : 'Show data table'}>
          {showTable ? <BarChart3 /> : <Table2 />}
          {showTable ? 'Chart' : 'Table'}
        </Button>
      </div>
      {showTable ? (
        <div className="p-2">
          <DataTable table={asTable(chart)} />
        </div>
      ) : (
        <div className="h-64 w-full p-2" role="img" aria-label={`${chart.type} chart: ${chart.title}`}>
          <ResponsiveContainer width="100%" height="100%">
            {body}
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
