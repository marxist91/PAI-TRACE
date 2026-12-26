import ExcelJS from 'exceljs';
import type { LotOperation, LigneLot } from '../generated/prisma/client';
import type { Progress, TrackedLine } from './batch-progress';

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

export function trackingWorkbook(
  lot: Omit<Snapshot, 'lignes'> & {
    progression: Progress;
    lignes: (Omit<LigneLot, 'lotId'> & Pick<TrackedLine, 'etat' | 'actuel'>)[];
  },
) {
  const now = new Date();
  const book = batchWorkbook(lot);
  const sheet = book.addWorksheet('Suivi', {
    views: [{ state: 'frozen', ySplit: 6, xSplit: 2, showGridLines: false }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:6',
    },
  });
  const original = book.worksheets[0]!;
  book.views = [
    { activeTab: 1, firstSheet: 0, x: 0, y: 0, width: 16000, height: 9000, visibility: 'visible' },
  ];
  sheet.columns = [8, 21, 22, 18, 20, 21, 21, 22, 22, 22, 20].map((width) => ({ width }));
  const p = lot.progression;
  const titles = [
    'PIA-TRACE   /   Suivi du lot ' + lot.id + '   /   ' + labels[lot.action] + '   /   ' + p.statut,
    'Sorties PIA : ' +
      p.sorties +
      ' / ' +
      p.total +
      ' (' +
      p.pourcentage.toLocaleString('fr-FR') +
      ' %)     •     Entrées PIA : ' +
      p.entrees +
      '     •     Restants : ' +
      p.restants,
    'En route : ' +
      p.enRoute +
      '     •     En séjour : ' +
      p.enSejour +
      '     •     À vérifier : ' +
      p.aVerifier,
    'Situation au ' +
      now.toLocaleString('fr-FR', { timeZone: 'UTC' }) +
      ' (Lomé / UTC). Séjour calculé de l’entrée à la sortie PIA ou à cette heure.',
    'Références du lot et destination actuelle. Voir la feuille « Lot ' +
      lot.id +
      ' » pour les données d’origine.' +
      (lot.reconstitue ? ' Lot reconstitué.' : ''),
  ];
  titles.forEach((title, i) => {
    sheet.mergeCells(i + 1, 1, i + 1, 11);
    const cell = sheet.getCell(i + 1, 1);
    cell.value = title;
    cell.style = original.getCell(i + 1, 1).style;
    sheet.getRow(i + 1).height = i ? 25 : 34;
  });
  const header = sheet.getRow(6);
  header.values = [
    'N°',
    'Conteneur',
    'B/L',
    'ATP',
    'Terminal',
    'Situation',
    'Destination',
    'Sortie terminal',
    'Entrée PIA',
    'Sortie PIA',
    'Séjour (h:min)',
  ];
  header.height = 30;
  header.eachCell((cell) => {
    cell.style = original.getCell('A6').style;
  });
  const states = {
    EN_ROUTE: 'En route',
    EN_SEJOUR: 'En séjour',
    SORTI_PIA: 'Sorti de la PIA',
    A_VERIFIER: 'À vérifier',
  };
  lot.lignes.forEach((line, i) => {
    const u = line.actuel;
    const duration = u?.dateEntreePia
      ? ((u.dateSortiePia ?? now).getTime() - u.dateEntreePia.getTime()) / 86400000
      : null;
    const row = sheet.addRow([
      i + 1,
      line.numeroConteneur || 'Non renseigné',
      line.numeroBL,
      line.atp,
      line.terminalAffecte === 'TOGO' ? 'Togo Terminal' : line.terminalAffecte,
      states[line.etat],
      u?.paysDestination || 'À confirmer',
      u?.dateSortieTerminal ?? null,
      u?.dateEntreePia ?? null,
      u?.dateSortiePia ?? null,
      duration,
    ]);
    row.height = 32;
    row.eachCell({ includeEmpty: true }, (cell, j) => {
      cell.style = { ...original.getCell(i + 7, j === 2 ? 2 : 3).style };
      if (j >= 8 && j <= 10) cell.numFmt = 'dd/mm/yyyy hh:mm';
      if (j === 11) cell.numFmt = '[h]:mm';
      if (j < 8)
        row.height = Math.max(
          row.height,
          Math.ceil(cell.text.length / (sheet.getColumn(j).width! - 4)) * 16 + 8,
        );
    });
  });
  sheet.autoFilter = 'A6:K' + sheet.rowCount;
  return book;
}
