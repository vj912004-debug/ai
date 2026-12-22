import PDFDocument from 'pdfkit';
import { ChartPayload, TableColumn, TablePayload } from '../common/types';
import { ReportSpec } from './report-spec';

const BRAND = '#1e3a8a';
const MUTED = '#64748b';
const BORDER = '#e2e8f0';
const PALETTE = ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4'];
const MARGIN = 40;

type Doc = InstanceType<typeof PDFDocument>;

function fmt(v: unknown, col: TableColumn | undefined, currency: string): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (col?.type === 'currency' && !Number.isNaN(Number(v))) {
    // Built-in PDF fonts lack some currency glyphs (e.g. ₹), so use the ISO code.
    return `${currency} ${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }
  if (col?.type === 'percent' && !Number.isNaN(Number(v))) return `${Number(v).toFixed(1)}%`;
  if ((col?.type === 'number' || typeof v === 'number') && !Number.isNaN(Number(v))) {
    return Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  return String(v).replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '');
}

function ensureSpace(doc: Doc, height: number): void {
  if (doc.y + height > doc.page.height - MARGIN - 30) doc.addPage();
}

function drawTable(doc: Doc, table: TablePayload, currency: string): void {
  const maxCols = 8;
  const cols = table.columns.slice(0, maxCols);
  const width = doc.page.width - MARGIN * 2;
  const numeric = (c: TableColumn) => ['number', 'currency', 'percent'].includes(c.type ?? '');
  const weights = cols.map((c) => (numeric(c) ? 1 : c.type === 'date' || c.type === 'status' ? 1.1 : 1.8));
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * width);
  const rowH = 16;
  const rows = table.rows.slice(0, 300);

  ensureSpace(doc, 40);
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f172a').text(table.title, MARGIN, doc.y);
  doc.moveDown(0.3);

  const header = () => {
    const y = doc.y;
    doc.rect(MARGIN, y, width, rowH).fill('#f1f5f9');
    let x = MARGIN;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#334155');
    cols.forEach((c, i) => {
      doc.text(c.label, x + 3, y + 4, { width: widths[i] - 6, align: numeric(c) ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.y = y + rowH;
  };
  header();
  doc.font('Helvetica').fontSize(7.5);
  rows.forEach((r, idx) => {
    if (doc.y + rowH > doc.page.height - MARGIN - 30) {
      doc.addPage();
      header();
      doc.font('Helvetica').fontSize(7.5);
    }
    const y = doc.y;
    if (idx % 2 === 1) doc.rect(MARGIN, y, width, rowH).fill('#f8fafc');
    let x = MARGIN;
    doc.fillColor('#0f172a');
    cols.forEach((c, i) => {
      doc.text(fmt(r[c.key], c, currency), x + 3, y + 4, { width: widths[i] - 6, align: numeric(c) ? 'right' : 'left', lineBreak: false, ellipsis: true });
      x += widths[i];
    });
    doc.moveTo(MARGIN, y + rowH).lineTo(MARGIN + width, y + rowH).strokeColor(BORDER).lineWidth(0.5).stroke();
    doc.y = y + rowH;
  });
  const notes: string[] = [];
  if ((table.totalRows ?? rows.length) > rows.length) notes.push(`Showing ${rows.length} of ${table.totalRows} rows (full data in the Excel report).`);
  if (table.columns.length > maxCols) notes.push(`${table.columns.length - maxCols} more columns available in the Excel report.`);
  if (!rows.length) notes.push('No records.');
  if (notes.length) doc.font('Helvetica-Oblique').fontSize(7).fillColor(MUTED).text(notes.join(' '), MARGIN, doc.y + 3);
  doc.moveDown(1);
}

function drawChart(doc: Doc, chart: ChartPayload): void {
  const data = chart.data.slice(0, 20);
  if (!data.length || !chart.series.length) return;
  const height = 150;
  ensureSpace(doc, height + 50);
  const width = doc.page.width - MARGIN * 2;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a').text(chart.title, MARGIN, doc.y);
  const top = doc.y + 6;
  const left = MARGIN + 40;
  const plotW = width - 50;
  const plotH = height - 30;
  const series = chart.series.slice(0, 3);
  const values = data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0));
  const max = Math.max(1, ...values);

  // axes + grid
  doc.lineWidth(0.5).strokeColor(BORDER);
  for (let i = 0; i <= 4; i++) {
    const y = top + plotH - (plotH * i) / 4;
    doc.moveTo(left, y).lineTo(left + plotW, y).stroke();
    doc.font('Helvetica').fontSize(6).fillColor(MUTED).text(Math.round((max * i) / 4).toLocaleString('en-IN'), MARGIN - 4, y - 3, { width: 40, align: 'right' });
  }
  const groupW = plotW / data.length;
  if (chart.type === 'line' || chart.type === 'area') {
    series.forEach((s, si) => {
      doc.strokeColor(PALETTE[si % PALETTE.length]).lineWidth(1.5);
      data.forEach((d, i) => {
        const x = left + groupW * i + groupW / 2;
        const y = top + plotH - ((Number(d[s.key]) || 0) / max) * plotH;
        if (i === 0) doc.moveTo(x, y);
        else doc.lineTo(x, y);
      });
      doc.stroke();
    });
  } else {
    const barW = Math.max(2, (groupW * 0.75) / series.length);
    data.forEach((d, i) => {
      series.forEach((s, si) => {
        const v = Number(d[s.key]) || 0;
        const h = (v / max) * plotH;
        const x = left + groupW * i + groupW * 0.125 + barW * si;
        doc.rect(x, top + plotH - h, barW - 1, h).fill(PALETTE[si % PALETTE.length]);
      });
    });
  }
  // x labels
  const step = Math.ceil(data.length / 12);
  data.forEach((d, i) => {
    if (i % step) return;
    doc.font('Helvetica').fontSize(6).fillColor(MUTED).text(fmt(d[chart.xKey], undefined, '').slice(0, 14), left + groupW * i, top + plotH + 3, {
      width: groupW * step,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
  });
  // legend
  let lx = left;
  const ly = top + plotH + 16;
  series.forEach((s, si) => {
    doc.rect(lx, ly, 7, 7).fill(PALETTE[si % PALETTE.length]);
    doc.font('Helvetica').fontSize(7).fillColor('#334155').text(s.label, lx + 10, ly, { lineBreak: false });
    lx += 20 + doc.widthOfString(s.label);
  });
  doc.y = ly + 18;
  doc.x = MARGIN;
}

function plainMarkdown(md: string): string {
  return md
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/`/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF•]/g, '');
}

/** Renders a ReportSpec to a branded A4 PDF. */
export function renderPdf(spec: ReportSpec): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: spec.title, Author: 'ERP Personal AI', Subject: spec.company } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header band
    doc.rect(0, 0, doc.page.width, 70).fill(BRAND);
    doc.font('Helvetica-Bold').fontSize(18).fillColor('#ffffff').text(spec.title, MARGIN, 18);
    doc.font('Helvetica').fontSize(9).fillColor('#c7d2fe').text(`${spec.company}${spec.periodLabel ? `  •  ${spec.periodLabel}` : ''}`, MARGIN, 44);
    doc.y = 85;
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(
      `Generated ${spec.generatedAt} (${spec.timezone})${spec.generatedBy ? ` by ${spec.generatedBy}` : ''}. All figures come directly from the connected systems listed under Data Sources.`,
      MARGIN,
      doc.y,
    );
    doc.moveDown(1);

    if (spec.aiSummary) {
      doc.font('Helvetica-Bold').fontSize(11).fillColor(BRAND).text('Executive summary (AI-generated)');
      doc.moveDown(0.3);
      doc.font('Helvetica').fontSize(9).fillColor('#0f172a').text(plainMarkdown(spec.aiSummary), { lineGap: 2 });
      doc.moveDown(1);
    }

    for (const section of spec.sections) {
      ensureSpace(doc, 60);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(BRAND).text(section.title, MARGIN);
      doc.font('Helvetica').fontSize(9).fillColor('#334155').text(plainMarkdown(section.summary));
      doc.moveDown(0.5);
      for (const chart of section.charts.slice(0, 1)) drawChart(doc, chart);
      for (const table of section.tables) drawTable(doc, table, spec.currency);
    }

    if (spec.warnings.length) {
      ensureSpace(doc, 50);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#b45309').text('Unavailable sections');
      doc.font('Helvetica').fontSize(8).fillColor('#78350f');
      for (const w of spec.warnings) doc.text(`• ${plainMarkdown(w)}`);
      doc.moveDown(1);
    }

    ensureSpace(doc, 50);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(BRAND).text('Data sources');
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    for (const s of spec.sources) doc.text(`• ${plainMarkdown(s.name)}${s.detail ? ` — ${plainMarkdown(s.detail)}` : ''} (as of ${s.asOf})`);

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const bottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // allow writing in the footer area without adding a page
      doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(
        `${spec.company} • ${spec.title} • Page ${i + 1} of ${range.count}`,
        MARGIN,
        doc.page.height - MARGIN + 5,
        { width: doc.page.width - MARGIN * 2, align: 'center', lineBreak: false },
      );
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}
