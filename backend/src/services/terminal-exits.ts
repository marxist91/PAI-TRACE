import { z } from 'zod';
import { prisma } from '../lib/prisma';
import type { Prisma } from '../generated/prisma/client';
import { operationError } from './operation-validation';

export const exitBatchSchema = z
  .object({
    terminal: z.enum(['LCT', 'TOGO']),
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

export class ExitConflict extends Error {}

export async function recordTerminalExits(input: z.infer<typeof exitBatchSchema>, actorId: number) {
  const { terminal, rows, notes } = input;
  const date = new Date(input.date);
  const type = terminal === 'LCT' ? 'TERMINAL_LCT' : 'TERMINAL_TOGO';
  const label = terminal === 'LCT' ? 'LCT' : 'Togo Terminal';
  const versions = rows.map(({ id, updatedAt }) => ({ id, updatedAt: new Date(updatedAt) }));
  const conflict = 'La sélection a changé ou contient une unité non disponible. Actualisez la file.';
  return prisma.$transaction(
    async (tx) => {
      const where: Prisma.ConteneurWhereInput = {
        terminalAffecte: terminal,
        OR: versions,
        statut: { in: ['ATTENDU_PIA', 'VU_A_QUAI'] },
        dateSortieTerminal: null,
        dateEntreePia: null,
        dateSortiePia: null,
      };
      const containers = await tx.conteneur.findMany({
        where,
        select: {
          id: true,
          numeroConteneur: true,
          numeroBL: true,
          atp: true,
          dateDebarquement: true,
          dateSortieTerminal: true,
          dateEntreePia: true,
          dateSortiePia: true,
        },
      });
      if (containers.length !== rows.length) throw new ExitConflict(conflict);
      for (const row of containers) {
        const error = operationError(row, 'SORTI_TERMINAL', date);
        if (error) throw new ExitConflict(`${row.numeroConteneur || row.numeroBL} : ${error}`);
      }
      const opposite = await tx.checkpoint.findFirst({
        where: {
          conteneurId: { in: rows.map((row) => row.id) },
          type: terminal === 'LCT' ? 'TERMINAL_TOGO' : 'TERMINAL_LCT',
        },
        select: { id: true },
      });
      if (opposite) throw new ExitConflict('Un conteneur possède un checkpoint de l’autre terminal.');

      // Recheck every version at write time, including concurrent individual exits.
      const updated = await tx.conteneur.updateMany({
        where,
        data: {
          statut: 'SORTI_TERMINAL',
          dateSortieTerminal: date,
          updatedAt: new Date(Math.max(Date.now(), ...versions.map((v) => v.updatedAt.getTime() + 1))),
        },
      });
      if (updated.count !== rows.length) throw new ExitConflict(conflict);
      const checkpoints = await tx.checkpoint.createManyAndReturn({
        data: containers.map((row) => ({
          conteneurId: row.id,
          type,
          statut: 'SORTIE TERMINAL',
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
      const recipients = await tx.user.findMany({
        where: {
          isActive: true,
          role: {
            in: [
              'ADMIN',
              'LOGISTICIEN',
              'AGENT_PIA',
              terminal === 'LCT' ? 'CONTROLEUR_LCT' : 'CONTROLEUR_TOGO',
            ],
          },
        },
        select: { id: true },
      });
      return tx.notification.createManyAndReturn({
        data: containers.flatMap((row) => {
          const ref = [row.numeroConteneur, `B/L ${row.numeroBL}`, row.atp].filter(Boolean).join(' / ');
          return recipients.map((user) => ({
            userId: user.id,
            conteneurId: row.id,
            type: 'ATTENDU_PIA',
            message: `${ref} : sortie de ${label} enregistrée, conteneur attendu à la PIA.`,
          }));
        }),
      });
    },
    { timeout: 15000 },
  );
}
