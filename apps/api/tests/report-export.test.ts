import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { toCsv, toPdf, toXlsx } from '../src/report-export.js';

test('report downloads are readable and spreadsheet cells cannot execute formulas', async () => {
  const rows = [{ keyId: 'KEY-001', remarks: '=HYPERLINK("https://attacker.example")', count: 2 }];
  const csv = toCsv(rows);
  assert.match(csv, /'=?HYPERLINK/);

  const xlsx = await toXlsx(rows, 'custody');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(xlsx);
  assert.equal(workbook.getWorksheet('custody')?.getCell('B2').value, `'${rows[0]!.remarks}`);

  const pdf = await toPdf(rows, 'custody');
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});
