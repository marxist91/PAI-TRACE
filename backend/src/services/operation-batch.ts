import { z } from 'zod';
import { prisma } from '../lib/prisma';
import type { Prisma } from '../generated/prisma/client';
import { operationError } from './operation-validation';
import { readSettings } from './operational-settings';
import { activeDestinationCountries, configuredDestination } from './destination-countries';

const base = z
  .object({
    date: z.string().datetime(),
    notes: z.string().trim().max(1000).optional(),
    rows: z
      .array(
        z
          .object({
            id: z.number().int().positive().max(2147483647),
            updatedAt: z.string().datetime(),
          })
          .strict(),
      )
      .min(1)
      .max(100)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
  })
  .strict();

export const exitBatchSchema = base.extend({ terminal: z.enum(['LCT', 'TOGO']) });
export const piaBatchSchema = z.discriminatedUnion('action', [
  base.extend({ action: z.literal('ENTREE_PIA') }),
  base.extend({ action: z.literal('SORTIE_PIA'), paysDestination: z.string().trim().min(2).max(80) }),
]);
export class BatchConflict extends Error {}

export async function recordBatch(
  input: z.infer<typeof exitBatchSchema> | z.infer<typeof piaBatchSchema>,
  actorId: number,
) {
  const { rows, notes } = input;
  const terminal = 'terminal' in input ? input.terminal : null;
  const entering = 'action' in input && input.action === 'ENTREE_PIA';
  const status = terminal ? 'SORTI_TERMINAL' : entering ? 'ENTRE_PIA' : 'SORTI_PIA';
  const date = new Date(input.date);
  const type = !terminal ? 'PIA' : terminal === 'LCT' ? 'TERMINAL_LCT' : 'TERMINAL_TOGO';
  const label = !terminal ? 'PIA - Port sec' : terminal === 'LCT' ? 'LCT' : 'Togo Terminal';
  const versions = rows.map(({ id, updatedAt }) => ({ id, updatedAt: new Date(updatedAt) }));
  const conflict = 'La sélection a changé ou contient une unité non disponible. Actualisez la file.';
  return prisma.$transaction(
    async (tx) => {
      let country: string | undefined;
      if ('paysDestination' in input) {
        const settings = await readSettings(tx);
        country = configuredDestination(
          input.paysDestination,
          activeDestinationCountries(settings.destinationCountries, settings.disabledDestinationCountries),
        );
        if (!country) throw new BatchConflict('Choisissez un pays de destination actif.');
      }
      const where: Prisma.ConteneurWhereInput = {
        OR: versions,
        dateSortiePia: null,
        ...(terminal
          ? {
              terminalAffecte: terminal,
              statut: { in: ['ATTENDU_PIA', 'VU_A_QUAI'] },
              dateSortieTerminal: null,
              dateEntreePia: null,
            }
          : entering
            ? {
                statut: 'SORTI_TERMINAL',
                dateSortieTerminal: { not: null },
                dateEntreePia: null,
              }
            : { statut: 'ENTRE_PIA', dateEntreePia: { not: null } }),
      };
      const containers = await tx.conteneur.findMany({
        where,
        select: {
          id: true,
          numeroConteneur: true,
          numeroBL: true,
          atp: true,
          terminalAffecte: true,
          paysDestination: true,
          dateDebarquement: true,
          dateSortieTerminal: true,
          dateEntreePia: true,
          dateSortiePia: true,
        },
      });
      if (containers.length !== rows.length) throw new BatchConflict(conflict);
      for (const row of containers) {
        const error = operationError(row, status, date);
        if (error) throw new BatchConflict(`${row.numeroConteneur || row.numeroBL} : ${error}`);
        if (country && row.paysDestination && !configuredDestination(row.paysDestination, [country])) {
          throw new BatchConflict(
            `${row.numeroConteneur || row.numeroBL} : destination différente (${row.paysDestination}). Traitez cette unité séparément.`,
          );
        }
      }
      const opposite =
        terminal &&
        (await tx.checkpoint.findFirst({
          where: {
            conteneurId: { in: rows.map((row) => row.id) },
            type: terminal === 'LCT' ? 'TERMINAL_TOGO' : 'TERMINAL_LCT',
          },
          select: { id: true },
        }));
      if (opposite) throw new BatchConflict('Un conteneur possède un checkpoint de l’autre terminal.');

      // Recheck every version at write time, including concurrent individual exits.
      const updated = await tx.conteneur.updateMany({
        where,
        data: {
          statut: status,
          ...(terminal
            ? { dateSortieTerminal: date }
            : entering
              ? { dateEntreePia: date }
              : { dateSortiePia: date, paysDestination: country }),
          updatedAt: new Date(Math.max(Date.now(), ...versions.map((v) => v.updatedAt.getTime() + 1))),
        },
      });
      if (updated.count !== rows.length) throw new BatchConflict(conflict);
      const checkpoints = await tx.checkpoint.createManyAndReturn({
        data: containers.map((row) => ({
          conteneurId: row.id,
          type,
          statut: terminal ? 'SORTIE TERMINAL' : entering ? 'ENTREE PIA' : 'SORTIE PIA',
          date,
          lieu: terminal === 'LCT' ? 'LCT - Zone terminal' : label,
          notes: notes || null,
        })),
        select: { id: true, conteneurId: true, statut: true },
      });
      await tx.mouvement.createMany({
        data: checkpoints.map((cp) => ({
          conteneurId: cp.conteneurId,
          checkpointId: cp.id,
          userId: actorId,
          action: cp.statut,
          details: notes || null,
        })),
      });
      const lotId = Math.min(...checkpoints.map((cp) => cp.id));
      const actor = await tx.user.findUniqueOrThrow({
        where: { id: actorId },
        select: { prenom: true, nom: true },
      });
      await tx.lotOperation.create({
        data: {
          id: lotId,
          action: 'action' in input ? input.action : 'SORTIE_TERMINAL',
          date,
          agentId: actorId,
          agent: (actor.prenom + ' ' + actor.nom).trim(),
          notes: notes || null,
          lignes: {
            createMany: {
              data: containers.map((row) => ({
                conteneurId: row.id,
                numeroConteneur: row.numeroConteneur,
                numeroBL: row.numeroBL,
                atp: row.atp,
                terminalAffecte: row.terminalAffecte,
                paysDestination: country ?? row.paysDestination,
              })),
            },
          },
        },
      });
      const recipients = await tx.user.findMany({
        where: {
          isActive: true,
          role: {
            in: ['ADMIN', 'LOGISTICIEN', 'AGENT_PIA', 'CONTROLEUR_LCT', 'CONTROLEUR_TOGO'],
          },
        },
        select: { id: true, role: true },
      });
      const notifications = await tx.notification.createManyAndReturn({
        data: containers.flatMap((row) => {
          const ref = [row.numeroConteneur, `B/L ${row.numeroBL}`, row.atp].filter(Boolean).join(' / ');
          const message = terminal
            ? `sortie de ${label} enregistrée, conteneur attendu à la PIA.`
            : entering
              ? 'entrée à la PIA confirmée.'
              : `sortie de la PIA confirmée vers ${country}.`;
          return recipients
            .filter((user) => {
              if (user.role === 'CONTROLEUR_LCT') return row.terminalAffecte === 'LCT';
              if (user.role === 'CONTROLEUR_TOGO') return row.terminalAffecte === 'TOGO';
              return true;
            })
            .map((user) => ({
              userId: user.id,
              conteneurId: row.id,
              type: terminal ? 'ATTENDU_PIA' : entering ? 'ARRIVEE_PIA' : 'SORTIE_PIA',
              message: `${ref} : ${message}`,
            }));
        }),
      });
      return { lotId, notifications };
    },
    { timeout: 15000 },
  );
}
