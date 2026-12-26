import ExcelJS from 'exceljs';
import type { LotOperation, LigneLot } from '../generated/prisma/client';

type Snapshot = Omit<LotOperation, 'agentId'> & { lignes: Omit<LigneLot, 'lotId'>[] };
const labels: Record<string, string> = {
  ENTREE_PIA: 'Entrée PIA',
  SORTIE_PIA: 'Sortie PIA',
  SORTIE_TERMINAL: 'Sortie du terminal',
};

export function batchWorkbook(lot: Snapshot) {
  const book = new ExcelJS.Workbook();
  book.creator = 'PIA-TRACE';
  const sheet = book.addWorksheet('Lot ' + lot.id, {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:6',
    },
  });
  sheet.columns = [9, 24, 25, 21, 23, 28].map((width) => ({ width }));
  const banner = (row: number, text: string, color = 'FFF6F3EB', height = 23) => {
    sheet.mergeCells('A' + row + ':F' + row);
    const cell = sheet.getCell(row, 1);
    cell.value = text;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
    cell.font = { name: 'Calibri', size: row === 1 ? 15 : 10, bold: row <= 2 };
    cell.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
    sheet.getRow(row).height = height;
  };
  const stamp = (date: Date) => date.toLocaleString('fr-FR', { timeZone: 'UTC' });
  banner(1, 'PIA-TRACE   /   Lot ' + lot.id + '   /   ' + labels[lot.action], 'FFEAB83E', 34);
  banner(2, lot.lignes.length + ' conteneur(s)     •     Agent : ' + lot.agent, undefined, 30);
  banner(
    3,
    'Opération : ' +
      stamp(lot.date) +
      '     •     Enregistrement : ' +
      stamp(lot.createdAt) +
      '     •     Lomé (UTC)',
  );
  banner(
    4,
    lot.reconstitue
      ? 'Lot reconstitué à partir des mouvements. Références disponibles à la reprise.'
      : 'Références et destinations enregistrées au moment de la validation.',
  );
  const notes = lot.notes?.replace(/\s+/g, ' ') || 'Aucune';
  banner(5, 'Notes : ' + notes, undefined, 8 + 16 * Math.ceil((notes.length + 8) / 92));
  const header = sheet.getRow(6);
  header.values = ['N°', 'Conteneur', 'B/L', 'ATP', 'Terminal d’origine', 'Pays de destination'];
  header.height = 28;
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF333126' } };
    cell.alignment = { vertical: 'middle', indent: 1 };
  });
  lot.lignes.forEach((item, i) => {
    const row = sheet.addRow([
      i + 1,
      item.numeroConteneur || 'Non renseigné',
      item.numeroBL,
      item.atp || 'Non renseigné',
      item.terminalAffecte === 'TOGO' ? 'Togo Terminal' : item.terminalAffecte || 'Non renseigné',
      item.paysDestination || 'À confirmer',
    ]);
    row.height = 24;
    row.eachCell((cell, col) => {
      cell.font = { name: 'Calibri', size: 10, bold: col === 2 };
      cell.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
      row.height = Math.max(
        row.height,
        Math.ceil(cell.text.length / (sheet.getColumn(col).width! - 5)) * 16 + 8,
      );
      if (i % 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAF7EF' } };
    });
  });
  sheet.autoFilter = 'A6:F' + sheet.rowCount;
  return book;
}
