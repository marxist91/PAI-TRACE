import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import request from 'supertest';

test('ExcelJS reste compatible avec uuid corrigé : règles étendues et relecture XLSX', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Compatibilité');
  sheet.addRow([12]);
  // Les icônes étendues exercent le require(uuid).v4 utilisé par ExcelJS.
  sheet.addConditionalFormatting({ ref: 'A1', rules: [{
    type: 'iconSet', priority: 1, iconSet: '3Stars',
    cfvo: [{ type: 'percent', value: 0 }, { type: 'percent', value: 33 }, { type: 'percent', value: 67 }],
  }] });
  const buffer = await workbook.xlsx.writeBuffer();
  const restored = new ExcelJS.Workbook();
  await restored.xlsx.load(buffer);
  assert.equal(restored.getWorksheet('Compatibilité')?.getCell('A1').value, 12);
});

test('ExcelJS : unzipper relit en flux les feuilles et chaînes partagées du classeur', async () => {
  const workbook = new ExcelJS.Workbook();
  for (const name of ['Entrées', 'Sorties']) {
    workbook.addWorksheet(name).addRow(['PIA', name]);
  }
  const original = await workbook.xlsx.writeBuffer();
  const expected = [['PIA', 'Entrées'], ['PIA', 'Sorties']];
  const restored = new ExcelJS.Workbook();
  await restored.xlsx.load(original);
  assert.deepEqual(restored.worksheets.map(sheet => [sheet.getCell('A1').text, sheet.getCell('B1').text]), expected);

  // ExcelJS écrit workbook.xml en dernier. En flux, la relecture différée des
  // feuilles temporaires peut démarrer avant que le modèle soit disponible.
  // Conserver les mêmes XML, mais placer les feuilles après leurs dépendances.
  const archive = await JSZip.loadAsync(original);
  const ordered = new JSZip();
  const priority = (path: string) => Number(path.startsWith('xl/worksheets/'));
  const entries = Object.values(archive.files).sort((a, b) => priority(a.name) - priority(b.name));
  for (const entry of entries) {
    if (!entry.dir) ordered.file(entry.name, await entry.async('nodebuffer'));
  }
  const buffer = await ordered.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await Promise.all(Array.from({ length: 8 }, async () => {
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([buffer]), { sharedStrings: 'cache' });
    const rows: string[][] = [];
    for await (const sheet of reader) {
      for await (const row of sheet) rows.push([row.getCell(1).text, row.getCell(2).text]);
    }
    assert.deepEqual(rows, expected);
  }));
});

test('Multer corrigé : upload mémoire accepté et dépassement de taille refusé', async () => {
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 32, files: 1 } });
  app.post('/upload', upload.single('file'), (req, res) => res.json({ size: req.file?.size }));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(400).json({ code: error.code });
  app.use(errors);
  await request(app).post('/upload').attach('file', Buffer.from('<manifest/>'), 'test.xml').expect(200, { size: 11 });
  await request(app).post('/upload').attach('file', Buffer.alloc(64), 'test.xml').expect(400, { code: 'LIMIT_FILE_SIZE' });
});
