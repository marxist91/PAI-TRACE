BEGIN;
CREATE TABLE "LotOperation" (
  "id" INTEGER PRIMARY KEY,
  "action" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "agentId" INTEGER NOT NULL,
  "agent" TEXT NOT NULL,
  "notes" TEXT,
  "reconstitue" BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX "LotOperation_date_id_idx" ON "LotOperation"("date", "id");

CREATE TABLE "LigneLot" (
  "lotId" INTEGER NOT NULL REFERENCES "LotOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "conteneurId" INTEGER NOT NULL,
  "numeroConteneur" TEXT,
  "numeroBL" TEXT NOT NULL,
  "atp" TEXT,
  "terminalAffecte" "TerminalAffecte",
  "paysDestination" TEXT,
  PRIMARY KEY ("lotId", "conteneurId")
);

-- The old bulk endpoint used two createMany calls. Require BOTH shared
-- timestamps, a matching actor, operation, site, notes and distinct units.
CREATE TEMP TABLE prior_batches ON COMMIT DROP AS
SELECT min(p.id) AS id, p.statut, p.date, p."createdAt", m."userId", p.notes,
       array_agg(p."conteneurId") AS ids
FROM "Checkpoint" p
JOIN "Mouvement" m ON m."checkpointId" = p.id AND m."conteneurId" = p."conteneurId"
JOIN "Conteneur" c ON c.id = p."conteneurId"
WHERE m.action = p.statut AND m.details IS NOT DISTINCT FROM p.notes AND
  ((p.type = 'PIA' AND p.statut IN ('ENTREE PIA', 'SORTIE PIA')) OR
   (p.type IN ('TERMINAL_LCT','TERMINAL_TOGO') AND p.statut = 'SORTIE TERMINAL'))
GROUP BY p."createdAt", m.date, m."userId", p.statut, p.type, p.lieu, p.date, p.notes
HAVING count(*) BETWEEN 2 AND 100 AND count(*) = count(DISTINCT p."conteneurId")
  AND (p.statut <> 'SORTIE PIA' OR count(DISTINCT c."paysDestination") <= 1)
  AND (p.type = 'PIA' OR bool_and(p.type::text = 'TERMINAL_' || coalesce(c."terminalAffecte"::text,'')));

INSERT INTO "LotOperation" ("id","action","date","createdAt","agentId","agent","notes","reconstitue")
SELECT b.id, replace(b.statut,' ','_'), b.date, b."createdAt", b."userId",
       trim(u.prenom || ' ' || u.nom), b.notes, true
FROM prior_batches b JOIN "User" u ON u.id=b."userId";

INSERT INTO "LigneLot" ("lotId","conteneurId","numeroConteneur","numeroBL","atp","terminalAffecte","paysDestination")
SELECT b.id, c.id, c."numeroConteneur", c."numeroBL", c.atp, c."terminalAffecte",
       CASE WHEN b.statut='SORTIE PIA' THEN c."paysDestination" END
FROM prior_batches b JOIN "Conteneur" c ON c.id=ANY(b.ids);
COMMIT;
