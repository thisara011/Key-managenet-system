import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

export type ReportRow = Record<string, string | number | null>;

function safeSpreadsheetValue(value: string | number | null): string | number {
  if (value === null) return '';
  if (typeof value === 'string' && /^[=+@\-\t\r]/.test(value)) return `'${value}`;
  return value;
}

export function toCsv(rows: ReportRow[]): string {
  if (!rows.length) return '\ufeff';
  const headings = Object.keys(rows[0]!);
  const cell = (value: string | number | null) => `"${String(safeSpreadsheetValue(value)).replaceAll('"', '""')}"`;
  return `\ufeff${headings.map(cell).join(',')}\r\n${rows.map((row) => headings.map((heading) => cell(row[heading] ?? null)).join(',')).join('\r\n')}\r\n`;
}

export async function toXlsx(rows: ReportRow[], title: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'BKMS';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(title.slice(0, 31));
  const headings = rows.length ? Object.keys(rows[0]!) : ['No records'];
  sheet.columns = headings.map((heading) => ({ header: heading, key: heading, width: Math.min(44, Math.max(16, heading.length + 5)) }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A43' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: headings.length } };
  for (const row of rows) {
    const safe = Object.fromEntries(headings.map((heading) => [heading, safeSpreadsheetValue(row[heading] ?? null)]));
    sheet.addRow(safe);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function toPdf(rows: ReportRow[], title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 44, bufferPages: true });
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.fontSize(18).fillColor('#102a43').text(`BKMS · ${title}`);
    pdf.moveDown(0.4).fontSize(9).fillColor('#526579').text(`Generated ${new Date().toISOString()} UTC · ${rows.length} records`);
    pdf.moveDown(1);
    if (!rows.length) pdf.fontSize(11).fillColor('#102a43').text('No records for this report.');
    for (const [index, row] of rows.entries()) {
      if (pdf.y > 710) pdf.addPage();
      pdf.fontSize(10).fillColor('#102a43').text(`Record ${index + 1}`, { continued: false });
      pdf.fontSize(8).fillColor('#263f54');
      for (const [heading, value] of Object.entries(row)) {
        pdf.text(`${heading}: ${value ?? '—'}`, { width: 500 });
      }
      pdf.moveDown(0.7);
    }
    pdf.end();
  });
}
