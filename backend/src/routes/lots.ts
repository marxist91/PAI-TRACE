import { Router, type Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, requireRole, type AuthRequest } from '../middleware/auth';
import { periodRange } from '../services/operation-period';
import { batchWorkbook } from '../services/batch-workbook';

const router = Router();
router.use(authenticate, requireRole('LOGISTICIEN', 'AGENT_PIA', 'CONTROLEUR_LCT', 'CONTROLEUR_TOGO'));

function scope(role: string): Prisma.LotOperationWhereInput {
  if (role === 'ADMIN' || role === 'LOGISTICIEN') return {};
  if (role === 'AGENT_PIA') return { action: { in: ['ENTREE_PIA', 'SORTIE_PIA'] } };
  const terminalAffecte = role === 'CONTROLEUR_LCT' ? 'LCT' : 'TOGO';
  // Never return a partial lot or leak the notes/count of another terminal.
  return {
    action: 'SORTIE_TERMINAL',
    lignes: {
      some: { terminalAffecte },
      none: { OR: [{ terminalAffecte: null }, { terminalAffecte: { not: terminalAffecte } }] },
    },
  };
}

const filterSchema = z
  .object({
    action: z.enum(['ENTREE_PIA', 'SORTIE_PIA', 'SORTIE_TERMINAL']).optional(),
    periode: z.enum(['jour', 'semaine', 'mois']).optional(),
    date: z.string().optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  })
  .strict();

const fields = {
  id: true,
  date: true,
  createdAt: true,
  action: true,
  agent: true,
  reconstitue: true,
} as const;
const pageSize = 20;

router.get('/', async (req: AuthRequest, res: Response) => {
  const result = filterSchema.safeParse(req.query);
  if (!result.success) return res.status(400).json({ error: 'Filtres invalides.' });
  const { action, date, periode, search, page } = result.data;
  const conditions = [scope(req.user!.role)];
  if (action) conditions.push({ action });
  if (date !== undefined || periode !== undefined) {
    if (!date) return res.status(400).json({ error: 'Date requise.' });
    const { start, end } = periodRange(periode, date);
    conditions.push({ date: { gte: start, lt: end } });
  }
  if (search) {
    const contains = { contains: search, mode: 'insensitive' as const };
    const id = Number(search.replace(/^(LOT-?|#)/i, ''));
    const or: Prisma.LotOperationWhereInput[] = [
      { agent: contains },
      {
        lignes: {
          some: {
            OR: [
              { numeroConteneur: contains },
              { numeroBL: contains },
              { atp: contains },
              { paysDestination: contains },
            ],
          },
        },
      },
    ];
    if (Number.isInteger(id) && id > 0 && id <= 2147483647) or.push({ id });
    conditions.push({ OR: or });
  }
  const where = { AND: conditions };
  const [total, lots] = await prisma.$transaction(
    [
      prisma.lotOperation.count({ where }),
      prisma.lotOperation.findMany({
        where,
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { ...fields, lignes: { select: { terminalAffecte: true, paysDestination: true } } },
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  res.json({
    total,
    pageSize,
    lots: lots.map(({ lignes, ...lot }) => ({
      ...lot,
      count: lignes.length,
      lct: lignes.filter((row) => row.terminalAffecte === 'LCT').length,
      togo: lignes.filter((row) => row.terminalAffecte === 'TOGO').length,
      destination:
        lot.action === 'SORTIE_PIA'
          ? (lignes.find((row) => row.paysDestination)?.paysDestination ?? null)
          : null,
    })),
  });
});

router.get(['/:id/excel', '/:id'], async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647)
    return res.status(400).json({ error: 'Numéro de lot invalide.' });
  const lot = await prisma.lotOperation.findFirst({
    where: { id, ...scope(req.user!.role) },
    select: {
      ...fields,
      notes: true,
      lignes: {
        orderBy: [{ numeroConteneur: 'asc' }, { conteneurId: 'asc' }],
        select: {
          conteneurId: true,
          numeroConteneur: true,
          numeroBL: true,
          atp: true,
          terminalAffecte: true,
          paysDestination: true,
        },
      },
    },
  });
  if (!lot) return res.status(404).json({ error: 'Lot introuvable.' });
  if (!req.path.endsWith('/excel')) return res.json({ lot });
  const file = await batchWorkbook(lot).xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="pia-trace-lot-' + lot.id + '-' + lot.date.toISOString().slice(0, 10) + '.xlsx"',
  );
  return res.send(Buffer.from(file));
});
export default router;
