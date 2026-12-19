import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { saveBlobFile, savePdfDocument } from './mobileFileSave';

// Google Workspace / Looker Studio Executive Palette
const G_BLUE = [26, 115, 232];
const G_GREEN = [19, 115, 51];
const G_AMBER = [176, 96, 0];
const G_RED = [197, 34, 31];
const G_SLATE_900 = [15, 23, 42];
const G_SLATE_600 = [71, 85, 105];
const G_SLATE_200 = [226, 232, 240];
const G_SURFACE = [248, 250, 252];

function drawGoogleAccentBar(pdf) {
  const w = pdf.internal.pageSize.getWidth();
  const seg = w / 4;
  pdf.setFillColor(26, 115, 232); pdf.rect(0, 0, seg, 2.4, 'F');
  pdf.setFillColor(234, 67, 53);  pdf.rect(seg, 0, seg, 2.4, 'F');
  pdf.setFillColor(251, 188, 4);  pdf.rect(seg * 2, 0, seg, 2.4, 'F');
  pdf.setFillColor(52, 168, 83);  pdf.rect(seg * 3, 0, seg, 2.4, 'F');
}

function drawExecutiveHeader(pdf, { title, subtitle, periodLabel, preparedBy, docCode }) {
  const pageW = pdf.internal.pageSize.getWidth();
  drawGoogleAccentBar(pdf);

  // Brand pill + Document ID
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...G_BLUE);
  pdf.text('EVORISE WORKSPACE  ·  EXECUTIVE INTELLIGENCE', 14, 13);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...G_SLATE_600);
  pdf.text(`Doc ID: ${docCode}`, pageW - 14, 13, { align: 'right' });

  // Main Title
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(19);
  pdf.setTextColor(...G_SLATE_900);
  pdf.text(title, 14, 23);

  // Subtitle
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  pdf.setTextColor(...G_SLATE_600);
  pdf.text(subtitle, 14, 29.5);

  // Metadata strip
  pdf.setFillColor(...G_SURFACE);
  pdf.setDrawColor(...G_SLATE_200);
  pdf.roundedRect(14, 34, pageW - 28, 12, 2.5, 2.5, 'FD');

  pdf.setFontSize(8.5);
  pdf.setTextColor(...G_SLATE_600);
  pdf.text(`Period: ${periodLabel}`, 18, 41.3);
  pdf.text(`Prepared by: ${preparedBy || 'Evorise Admin'}`, pageW / 2, 41.3, { align: 'center' });
  pdf.text(`Generated: ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, pageW - 18, 41.3, { align: 'right' });
}

function drawKpiScorecard(pdf, cards, startY = 51) {
  const pageW = pdf.internal.pageSize.getWidth();
  const gap = 4;
  const totalW = pageW - 28;
  const cardW = (totalW - gap * (cards.length - 1)) / cards.length;
  const cardH = 22;

  cards.forEach((c, i) => {
    const x = 14 + i * (cardW + gap);
    pdf.setFillColor(...(c.bg || G_SURFACE));
    pdf.setDrawColor(...(c.border || G_SLATE_200));
    pdf.roundedRect(x, startY, cardW, cardH, 3, 3, 'FD');

    // Accent top dot/bar
    pdf.setFillColor(...(c.accent || G_BLUE));
    pdf.roundedRect(x + 3.5, startY + 3.5, 8, 1.4, 0.7, 0.7, 'F');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...G_SLATE_600);
    pdf.text(String(c.label || '').toUpperCase(), x + 3.5, startY + 9);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(14);
    pdf.setTextColor(...(c.accent || G_SLATE_900));
    pdf.text(String(c.value ?? '0'), x + 3.5, startY + 16.5);

    if (c.sub) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.2);
      pdf.setTextColor(...G_SLATE_600);
      pdf.text(String(c.sub), x + cardW - 3.5, startY + 16.5, { align: 'right' });
    }
  });

  return startY + cardH + 6;
}

function drawHorizontalBarChart(pdf, { heading, items, startY }) {
  if (!items || items.length === 0) return startY;
  const pageW = pdf.internal.pageSize.getWidth();
  const usableW = pageW - 28;
  const shown = items.slice(0, 6);
  const blockH = 12 + shown.length * 8.5 + 4;

  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(...G_SLATE_200);
  pdf.roundedRect(14, startY, usableW, blockH, 3, 3, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(...G_SLATE_900);
  pdf.text(heading, 18, startY + 7.5);

  const labelW = 54;
  const valueW = 24;
  const barMaxW = usableW - labelW - valueW - 14;

  shown.forEach((item, idx) => {
    const y = startY + 13 + idx * 8.5;
    const pct = Math.max(0, Math.min(100, Number(item.pct) || 0));

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...G_SLATE_900);
    const clipped = String(item.label || '').length > 26 ? `${String(item.label).slice(0, 25)}…` : String(item.label || '');
    pdf.text(clipped, 18, y + 3.5);

    const barX = 18 + labelW;
    pdf.setFillColor(238, 242, 248);
    pdf.roundedRect(barX, y + 0.5, barMaxW, 3.8, 1.8, 1.8, 'F');

    if (pct > 0) {
      const fill = item.color || (pct >= 80 ? G_GREEN : pct >= 40 ? G_BLUE : G_AMBER);
      pdf.setFillColor(...fill);
      pdf.roundedRect(barX, y + 0.5, Math.max(2.5, (barMaxW * pct) / 100), 3.8, 1.8, 1.8, 'F');
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.8);
    pdf.setTextColor(...G_SLATE_600);
    pdf.text(item.valueText || `${pct}%`, pageW - 18, y + 3.5, { align: 'right' });
  });

  return startY + blockH + 6;
}

function addExecutivePageFooters(pdf, footerLabel) {
  const totalPages = pdf.getNumberOfPages();
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(...G_SLATE_200);
    pdf.line(14, pageH - 13, pageW - 14, pageH - 13);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...G_SLATE_600);
    pdf.text(footerLabel || 'Evorise Workspace · Executive Report · Confidential', 14, pageH - 7.5);
    pdf.text(`Page ${i} of ${totalPages}`, pageW - 14, pageH - 7.5, { align: 'right' });
  }
}

/**
 * 1. Google-Grade Operations / Employee / Client Task PDF
 */
export async function exportGoogleOperationsPdf({
  subtitle,
  periodLabel,
  preparedBy,
  tasks,
  getTaskDisplayTitle,
  fileName,
}) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const total = tasks.length;
  const completed = tasks.filter((t) => ['Done', 'Completed', 'published'].includes(t.status)).length;
  const pending = Math.max(0, total - completed);
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

  drawExecutiveHeader(pdf, {
    title: 'Executive Operations Report',
    subtitle,
    periodLabel,
    preparedBy,
    docCode: `EVO-OPS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
  });

  let y = drawKpiScorecard(pdf, [
    { label: 'Total Tasks', value: total, sub: 'In scope', accent: G_SLATE_900, bg: [248, 250, 252] },
    { label: 'Completed', value: completed, sub: `${rate}% done`, accent: G_GREEN, bg: [240, 253, 244], border: [187, 247, 208] },
    { label: 'Pending', value: pending, sub: 'Open work', accent: G_AMBER, bg: [255, 251, 235], border: [253, 230, 138] },
    { label: 'Delivery Score', value: `${rate}%`, sub: rate >= 80 ? 'Healthy' : 'Needs focus', accent: G_BLUE, bg: [239, 246, 255], border: [191, 219, 254] },
  ]);

  // Build Client-wise breakdown chart (top 6 clients)
  const clientMap = new Map();
  tasks.forEach((t) => {
    const cname = t.clientName || 'General Agency';
    if (!clientMap.has(cname)) clientMap.set(cname, { total: 0, done: 0 });
    const entry = clientMap.get(cname);
    entry.total += 1;
    if (['Done', 'Completed', 'published'].includes(t.status)) entry.done += 1;
  });
  const chartItems = Array.from(clientMap.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 6)
    .map(([label, stat]) => ({
      label,
      pct: stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0,
      valueText: `${stat.done}/${stat.total} (${stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0}%)`,
    }));

  y = drawHorizontalBarChart(pdf, {
    heading: 'DELIVERY PERFORMANCE BY CLIENT (TOP 6)',
    items: chartItems,
    startY: y,
  });

  const tableBody = tasks.map((t, idx) => [
    String(idx + 1),
    getTaskDisplayTitle(t).slice(0, 48),
    t.clientName || 'General',
    t.status || 'To Do',
    t.assignedToName || t.assigneeName || 'Unassigned',
    new Date(t.createdAt?.toDate?.() || t.timestamp || Date.now()).toLocaleDateString(),
  ]);

  autoTable(pdf, {
    startY: y,
    head: [['#', 'Deliverable / Task', 'Client', 'Status', 'Owner', 'Date']],
    body: tableBody.length > 0 ? tableBody : [['—', 'No tasks recorded in this filter period.', '—', '—', '—', '—']],
    theme: 'grid',
    headStyles: {
      fillColor: G_SLATE_900,
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
      cellPadding: 3,
    },
    alternateRowStyles: { fillColor: G_SURFACE },
    styles: {
      fontSize: 8,
      cellPadding: 2.6,
      lineColor: G_SLATE_200,
      lineWidth: 0.2,
      textColor: G_SLATE_900,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      3: { cellWidth: 24, fontStyle: 'bold' },
      5: { cellWidth: 22 },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 3) {
        const val = String(data.cell.raw || '').toLowerCase();
        if (val.includes('done') || val.includes('complete') || val.includes('publish')) {
          data.cell.styles.textColor = G_GREEN;
        } else if (val.includes('late') || val.includes('miss') || val.includes('overdue')) {
          data.cell.styles.textColor = G_RED;
        } else {
          data.cell.styles.textColor = G_AMBER;
        }
      }
    },
    margin: { left: 14, right: 14, bottom: 18 },
  });

  addExecutivePageFooters(pdf, `Evorise Workspace · ${subtitle}`);
  return savePdfDocument(pdf, fileName || `Evorise_Executive_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * 2. Google-Grade Client Monthly Service Delivery PDF
 */
export async function exportGoogleClientMonthlyPdf({
  clientName,
  report,
  contract,
  preparedBy,
}) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const s = report?.summary || {
    totalPackageCommitted: 0,
    totalExtrasAll: 0,
    totalDelivered: 0,
    totalPending: 0,
    completionPct: 0,
  };

  drawExecutiveHeader(pdf, {
    title: 'Monthly Service Delivery Report',
    subtitle: `${clientName || 'Client'} · Contract ${contract ? `${contract.usedMonths}/${contract.totalMonths} months used (${contract.remainingMonths} remaining)` : 'Active Retainer'}`,
    periodLabel: report?.cycleLabel || 'Current Cycle',
    preparedBy,
    docCode: `EVO-CL-${String(clientName || 'CLIENT').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase()}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
  });

  let y = drawKpiScorecard(pdf, [
    { label: 'Package Qty', value: s.totalPackageCommitted, sub: 'Committed', accent: G_BLUE, bg: [239, 246, 255], border: [191, 219, 254] },
    { label: 'Extra Given', value: `+${s.totalExtrasAll}`, sub: 'Add-on qty', accent: G_AMBER, bg: [255, 247, 237], border: [253, 186, 116] },
    { label: 'Delivered', value: s.totalDelivered, sub: `${s.completionPct}% complete`, accent: G_GREEN, bg: [240, 253, 244], border: [187, 247, 208] },
    { label: 'Pending', value: s.totalPending, sub: 'Remaining', accent: s.totalPending > 0 ? G_RED : G_GREEN, bg: [248, 250, 252] },
  ]);

  const allRows = [
    ...(report?.packageRows || []).map((r) => ({
      serviceName: r.serviceName,
      category: 'Package',
      pkgQty: r.packageQty,
      extraQty: r.extraQty || 0,
      delivered: r.deliveredQty,
      pending: r.pendingQty,
      pct: r.completionPct,
    })),
    ...(report?.extraServiceRows || []).map((r) => ({
      serviceName: r.serviceName,
      category: 'Extra Service',
      pkgQty: 0,
      extraQty: r.qty || 0,
      delivered: r.deliveredQty,
      pending: r.pendingQty,
      pct: r.completionPct,
    })),
  ];

  y = drawHorizontalBarChart(pdf, {
    heading: 'SERVICE-WISE DELIVERY PROGRESS',
    items: allRows.map((r) => ({
      label: r.serviceName,
      pct: r.pct,
      valueText: `${r.delivered}/${r.pkgQty + r.extraQty} (${r.pct}%)`,
      color: r.category === 'Extra Service' ? G_AMBER : (r.pct >= 100 ? G_GREEN : G_BLUE),
    })),
    startY: y,
  });

  autoTable(pdf, {
    startY: y,
    head: [['Service Name', 'Type', 'Package', 'Extra', 'Delivered', 'Pending', 'Progress']],
    body: allRows.length > 0
      ? allRows.map((r) => [
          r.serviceName,
          r.category,
          String(r.pkgQty),
          r.extraQty > 0 ? `+${r.extraQty}` : '0',
          String(r.delivered),
          String(r.pending),
          `${r.pct}%`,
        ])
      : [['No services tracked in this cycle', '—', '0', '0', '0', '0', '0%']],
    theme: 'grid',
    headStyles: {
      fillColor: G_BLUE,
      textColor: [255, 255, 255],
      fontSize: 8.5,
      fontStyle: 'bold',
      cellPadding: 3,
    },
    alternateRowStyles: { fillColor: G_SURFACE },
    styles: {
      fontSize: 8.5,
      cellPadding: 2.8,
      lineColor: G_SLATE_200,
      lineWidth: 0.2,
      textColor: G_SLATE_900,
    },
    columnStyles: {
      2: { halign: 'center' },
      3: { halign: 'center' },
      4: { halign: 'center', fontStyle: 'bold', textColor: G_GREEN },
      5: { halign: 'center' },
      6: { halign: 'center', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14, bottom: 18 },
  });

  addExecutivePageFooters(pdf, `Evorise Workspace · ${clientName} · ${report?.cycleLabel || ''}`);
  const safeClient = String(clientName || 'Client').replace(/\s+/g, '_');
  const safeCycle = String(report?.cycleId || report?.cycleKey || 'report').replace(/\s+/g, '_');
  return savePdfDocument(pdf, `Evorise_${safeClient}_${safeCycle}.pdf`);
}

/**
 * 3. Google-Grade Executive Word (.docx) Report
 */
export async function exportGoogleOperationsDocx({
  subtitle,
  periodLabel,
  preparedBy,
  tasks,
  getTaskDisplayTitle,
  fileName,
}) {
  const total = tasks.length;
  const completed = tasks.filter((t) => ['Done', 'Completed', 'published'].includes(t.status)).length;
  const pending = Math.max(0, total - completed);
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const headerCell = (text) =>
    new TableCell({
      shading: { fill: '1A73E8', type: ShadingType.CLEAR },
      children: [
        new Paragraph({
          children: [new TextRun({ text, bold: true, color: 'FFFFFF', size: 20 })],
        }),
      ],
    });

  const bodyCell = (text, shaded = false, bold = false) =>
    new TableCell({
      shading: shaded ? { fill: 'F8FAFC', type: ShadingType.CLEAR } : undefined,
      children: [
        new Paragraph({
          children: [new TextRun({ text: String(text ?? ''), bold, color: '0F172A', size: 19 })],
        }),
      ],
    });

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            children: [new TextRun({ text: 'EVORISE WORKSPACE · EXECUTIVE REPORT', bold: true, color: '1A73E8', size: 22 })],
          }),
          new Paragraph({ text: subtitle, heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            children: [
              new TextRun({ text: `Period: ${periodLabel}   |   Prepared by: ${preparedBy || 'Admin'}   |   Generated: ${new Date().toLocaleString()}`, color: '475569', size: 18 }),
            ],
          }),
          new Paragraph({ text: '' }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
              insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
            },
            rows: [
              new TableRow({
                children: [headerCell('Total Tasks'), headerCell('Completed'), headerCell('Pending'), headerCell('Delivery Score')],
              }),
              new TableRow({
                children: [bodyCell(total, true, true), bodyCell(completed, true, true), bodyCell(pending, true, true), bodyCell(`${rate}%`, true, true)],
              }),
            ],
          }),
          new Paragraph({ text: '' }),
          new Paragraph({ text: 'Deliverables & Task Breakdown', heading: HeadingLevel.HEADING_2 }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
              insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
            },
            rows: [
              new TableRow({
                children: ['#', 'Task / Deliverable', 'Client', 'Status', 'Owner', 'Created'].map(headerCell),
              }),
              ...tasks.map((t, idx) =>
                new TableRow({
                  children: [
                    bodyCell(idx + 1, idx % 2 === 1),
                    bodyCell(getTaskDisplayTitle(t), idx % 2 === 1),
                    bodyCell(t.clientName || 'General', idx % 2 === 1),
                    bodyCell(t.status || 'To Do', idx % 2 === 1, true),
                    bodyCell(t.assignedToName || t.assigneeName || 'Unassigned', idx % 2 === 1),
                    bodyCell(new Date(t.createdAt?.toDate?.() || t.timestamp || Date.now()).toLocaleDateString(), idx % 2 === 1),
                  ],
                })
              ),
            ],
          }),
          new Paragraph({ text: '' }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ text: 'Generated by Evorise Workspace Executive Intelligence', color: '64748B', size: 16 })],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return saveBlobFile(
    blob,
    fileName || `Evorise_Executive_Report_${new Date().toISOString().slice(0, 10)}.docx`,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
}

/**
 * 4. Google Sheets / Excel CSV Export (UTF-8 BOM)
 */
export async function exportGoogleCsv({ headers, rows, fileName }) {
  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const lines = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  return saveBlobFile(blob, fileName || `Evorise_Report_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv');
}
