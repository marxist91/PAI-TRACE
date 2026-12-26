import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressFor } from './batch-progress';
import { trackingWorkbook } from './batch-workbook';
import ExcelJS from 'exceljs';

const date = new Date('2026-12-26T12:05:00Z');
const sortie = new Date('2026-12-26T12:58:00Z');
const sample = Array.from({ length: 18 }, (_, i) => ({
  id: i + 1,
  numeroConteneur: 'UNIT-' + i,
  numeroBL: 'B' + i,
  terminalAffecte: i < 8 ? ('LCT' as const) : ('TOGO' as const),
  dateEntreePia: date,
  dateSortieTerminal: new Date(+date - 60000),
  dateSortiePia: i < 4 ? sortie : null,
  statut: i < 4 ? ('SORTI_PIA' as const) : ('ENTRE_PIA' as const),
  updatedAt: sortie,
  paysDestination: i < 4 ? 'Niger' : null,
}));
const lot = {
  id: 7,
  date,
  action: 'ENTREE_PIA',
  createdAt: date,
  agent: 'Recette',
  notes: null,
  reconstitue: true,
  lignes: sample.map((u) => ({
    conteneurId: u.id,
    terminalAffecte: u.terminalAffecte,
    numeroConteneur: u.numeroConteneur,
    numeroBL: u.numeroBL,
    atp: null,
    paysDestination: null,
  })),
};

test('suivi : 4 sorties sur 18, puis clôture même sur plusieurs jours', async () => {
  const result = progressFor(lot, new Map(sample.map((u) => [u.id, u])));
  assert.deepEqual(result.progression, {
    total: 18,
    entrees: 18,
    sorties: 4,
    enRoute: 0,
    enSejour: 14,
    restants: 14,
    aVerifier: 0,
    pourcentage: 22.2,
    statut: 'En cours',
  });
  const completed = sample.map((u) => ({
    ...u,
    dateSortiePia: u.dateSortiePia ?? new Date(+date + 49 * 3600000),
    statut: 'SORTI_PIA' as const,
  }));
  const final = progressFor(lot, new Map(completed.map((u) => [u.id, u])));
  assert.equal(final.progression.statut, 'Clôturé');
  assert.equal(final.progression.pourcentage, 100);
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(await trackingWorkbook({ ...lot, ...final }).xlsx.writeBuffer());
  const stay = copy.getWorksheet('Suivi')!.getCell('K24');
  assert.equal(stay.numFmt, '[h]:mm');
  assert.equal(
    stay.value instanceof Date
      ? stay.value.getTime() - Date.UTC(1899, 11, 30)
      : Math.round(Number(stay.value) * 86400000),
    49 * 3600000,
  );
  assert.equal(copy.getWorksheet('Lot 7')!.getCell('F7').value, 'À confirmer');
  assert.equal(copy.getWorksheet('Suivi')!.getCell('G7').value, 'Niger');
});

test('un dossier manquant, une autre entrée ou une sortie antérieure ne valent pas une sortie du lot', () => {
  const units = new Map(sample.map((u) => [u.id, u]));
  units.delete(1);
  units.set(2, { ...sample[1], dateEntreePia: sortie });
  units.set(3, { ...sample[2], dateSortiePia: new Date(+date - 1) });
  const result = progressFor(lot, units);
  assert.equal(result.progression.statut, 'À vérifier');
  assert.equal(result.progression.aVerifier, 3);
  assert.equal(result.progression.sorties, 1);
  assert.ok(result.lignes.slice(0, 3).every((r) => r.actuel === null));
});

test('sortie terminal : distinguer les unités en route de celles déjà en séjour', () => {
  const units = sample.map((u, i) =>
    i === 17 ? { ...u, statut: 'SORTI_TERMINAL' as const, dateEntreePia: null } : u,
  );
  const result = progressFor(
    { ...lot, action: 'SORTIE_TERMINAL', date: sample[0].dateSortieTerminal },
    new Map(units.map((u) => [u.id, u])),
  );
  assert.equal(result.progression.enRoute, 1);
  assert.equal(result.progression.enSejour, 13);
  assert.equal(result.progression.restants, 14);
});
