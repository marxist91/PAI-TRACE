import type { Prisma, Conteneur, LotOperation, LigneLot } from '../generated/prisma/client';
import { containerScopeFor } from './access-control';

type User = Parameters<typeof containerScopeFor>[0];
type Source = Pick<LotOperation, 'action' | 'date'>;
type Unit = Pick<
  Conteneur,
  | 'id'
  | 'numeroConteneur'
  | 'numeroBL'
  | 'statut'
  | 'terminalAffecte'
  | 'paysDestination'
  | 'updatedAt'
  | 'dateSortieTerminal'
  | 'dateEntreePia'
  | 'dateSortiePia'
>;
type Reference = Pick<LigneLot, 'conteneurId' | 'terminalAffecte'>;

export function lotScope(role: string): Prisma.LotOperationWhereInput {
  if (role === 'ADMIN' || role === 'LOGISTICIEN') return {};
  if (role === 'AGENT_PIA') return { action: { in: ['ENTREE_PIA', 'SORTIE_PIA'] } };
  if (role !== 'CONTROLEUR_LCT' && role !== 'CONTROLEUR_TOGO') return { id: -1 };
  const terminalAffecte = role === 'CONTROLEUR_LCT' ? 'LCT' : 'TOGO';
  return {
    action: 'SORTIE_TERMINAL',
    lignes: {
      some: { terminalAffecte },
      none: { OR: [{ terminalAffecte: null }, { terminalAffecte: { not: terminalAffecte } }] },
    },
  };
}

export async function currentUnits(tx: Prisma.TransactionClient, user: User, refs: Reference[]) {
  const ids = [...new Set(refs.map((r) => r.conteneurId))];
  const units = await tx.conteneur.findMany({
    where: { AND: [containerScopeFor(user), { id: { in: ids } }] },
    select: {
      id: true,
      numeroConteneur: true,
      numeroBL: true,
      statut: true,
      terminalAffecte: true,
      paysDestination: true,
      updatedAt: true,
      dateSortieTerminal: true,
      dateEntreePia: true,
      dateSortiePia: true,
    },
  });
  return new Map(units.map((u) => [u.id, u]));
}

export function operationDate(
  action: string,
  u: Pick<Unit, 'dateSortieTerminal' | 'dateEntreePia' | 'dateSortiePia'>,
) {
  switch (action) {
    case 'ENTREE_PIA':
      return u.dateEntreePia;
    case 'SORTIE_PIA':
      return u.dateSortiePia;
    case 'SORTIE_TERMINAL':
      return u.dateSortieTerminal;
    default:
      return null;
  }
}

// An archived line never silently switches to another journey or terminal.
function state(lot: Source, ref: Reference, u?: Unit): 'EN_ROUTE' | 'EN_SEJOUR' | 'SORTI_PIA' | 'A_VERIFIER' {
  if (
    !u ||
    u.terminalAffecte !== ref.terminalAffecte ||
    operationDate(lot.action, u)?.getTime() !== lot.date.getTime()
  )
    return 'A_VERIFIER';
  const { dateSortieTerminal: departure, dateEntreePia: entry, dateSortiePia: exit } = u;
  if (entry && departure && entry < departure) return 'A_VERIFIER';
  if (exit) return entry && exit >= entry ? 'SORTI_PIA' : 'A_VERIFIER';
  if (entry && u.statut === 'ENTRE_PIA') return 'EN_SEJOUR';
  if (!entry && departure && u.statut === 'SORTI_TERMINAL') return 'EN_ROUTE';
  return 'A_VERIFIER';
}

export function progressFor<T extends Reference>(lot: Source & { lignes: T[] }, units: Map<number, Unit>) {
  let sorties = 0,
    enRoute = 0,
    enSejour = 0,
    aVerifier = 0;
  const lignes = lot.lignes.map((ref) => {
    const unit = units.get(ref.conteneurId);
    const etat = state(lot, ref, unit);
    if (etat === 'SORTI_PIA') sorties++;
    else if (etat === 'EN_ROUTE') enRoute++;
    else if (etat === 'EN_SEJOUR') enSejour++;
    else aVerifier++;
    return { ...ref, etat, actuel: etat === 'A_VERIFIER' ? null : unit! };
  });
  const total = lignes.length;
  return {
    lignes,
    progression: {
      total,
      entrees: sorties + enSejour,
      sorties,
      enRoute,
      enSejour,
      aVerifier,
      restants: enRoute + enSejour,
      pourcentage: total ? Math.round((sorties * 1000) / total) / 10 : 0,
      statut: aVerifier ? 'À vérifier' : sorties === total ? 'Clôturé' : 'En cours',
    },
  };
}

export type TrackedLine = ReturnType<typeof progressFor<LigneLot>>['lignes'][number];
export type Progress = ReturnType<typeof progressFor>['progression'];

export type LotNumbers = { SORTIE_TERMINAL?: number; ENTREE_PIA?: number; SORTIE_PIA?: number };
export async function periodLots(
  tx: Prisma.TransactionClient,
  role: string,
  start: Date,
  end: Date,
  rows: Pick<Unit, 'id' | 'terminalAffecte' | 'dateSortieTerminal' | 'dateEntreePia' | 'dateSortiePia'>[],
) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const numbers = new Map<number, LotNumbers>();
  const batches = await tx.lotOperation.findMany({
    where: { ...lotScope(role), date: { gte: start, lt: end } },
    select: {
      id: true,
      action: true,
      date: true,
      lignes: { select: { conteneurId: true, terminalAffecte: true } },
    },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
  });
  const summary = [];
  for (const lot of batches) {
    const action = lot.action;
    if (action !== 'SORTIE_TERMINAL' && action !== 'ENTREE_PIA' && action !== 'SORTIE_PIA') continue;
    let count = 0;
    for (const ref of lot.lignes) {
      const unit = byId.get(ref.conteneurId);
      if (
        !unit ||
        unit.terminalAffecte !== ref.terminalAffecte ||
        operationDate(action, unit)?.getTime() !== lot.date.getTime()
      )
        continue;
      const refs = numbers.get(unit.id) ?? {};
      refs[action] = lot.id;
      numbers.set(unit.id, refs);
      count++;
    }
    if (count) summary.push({ id: lot.id, date: lot.date, action, count });
  }
  return { numbers, summary };
}
