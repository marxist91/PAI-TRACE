import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import bcrypt from 'bcrypt';
import ExcelJS from 'exceljs';
import { resolve } from 'node:path';

async function main() {
  assert.ok(process.env.TEST_DATABASE_URL, 'TEST_DATABASE_URL obligatoire');
  const target = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['postgres:', 'postgresql:'].includes(target.protocol) && ['localhost', '127.0.0.1'].includes(target.hostname));
  assert.match(target.pathname, /^\/pia_trace_test(?:_[a-z0-9]+)?$/);
  if (process.env.DATABASE_URL) {
    const source = new URL(process.env.DATABASE_URL);
    assert.ok(!(source.hostname === target.hostname && source.port === target.port && source.pathname === target.pathname), 'Base applicative interdite');
  }
  process.env.DATABASE_URL = target.href;
  if (process.env.PREVIEW_OPERATIONAL_VIEWS === '1') process.env.WEB_DIST_DIR = resolve('../web/dist');
  else delete process.env.WEB_DIST_DIR;
  const { prisma } = await import('../src/lib/prisma');
  const { createApp } = await import('../src/app');
  const { createRefreshToken, generateAccessToken, verifyRefreshToken } = await import('../src/middleware/auth');
  const app = createApp();
  const run = randomUUID();
  const users: number[] = [], containers: number[] = [], batches: number[] = [];
  let companyId: number | undefined;
  try {
    const actors = [];
    for (const role of ['CONTROLEUR_LCT', 'CONTROLEUR_TOGO', 'AGENT_PIA'] as const) {
      const actor = await prisma.user.create({ data: { email: `${role.toLowerCase()}-${run}@example.invalid`, password: await bcrypt.hash('UiTestOnly-2026!', 10), prenom: 'Recette', nom: role, role } });
      actors.push(actor); users.push(actor.id);
    }
    const company = await prisma.consignataire.create({ data: { nom: 'Recette isolée', code: run } }); companyId = company.id;
    const now = new Date(), today = now.toISOString().slice(0, 10);
    const earlier = new Date(now.getTime() - 3 * 86400_000);
    const batch = await prisma.manifesteImport.create({ data: { nomFichier: 'MANIFESTE-RECETTE.xml', lignesTotal: 5, lignesImportees: 5, importeParId: actors[0]!.id } }); batches.push(batch.id);
    for (const [index, terminal, state] of [[0, 'LCT', 'VU_A_QUAI'], [1, 'LCT', 'VU_A_QUAI'], [2, 'TOGO', 'VU_A_QUAI'], [3, 'LCT', 'ENTRE_PIA'], [4, 'TOGO', 'SORTI_PIA']] as const) {
      const row = await prisma.conteneur.create({ data: { numeroConteneur: `RECETTE-${index}-${run}`, numeroBL: `BL-${index}`, atp: 'ATP-RECETTE', consignataireId: company.id, clientId: actors[0]!.id, destination: 'BURKINA FASO', typeMarchandise: 'Fixture de test uniquement', statut: state, terminalAffecte: terminal, manifesteId: batch.id, createdAt: index === 1 ? now : earlier, dateArrivee: earlier, dateDebarquement: earlier, dateSortieTerminal: index >= 3 ? earlier : null, dateEntreePia: index >= 3 ? earlier : null, dateSortiePia: index === 4 ? new Date(now.getTime() - 60_000) : null } }); containers.push(row.id);
    }
    for (const actor of actors) {
      const token = generateAccessToken(verifyRefreshToken(await createRefreshToken(actor.id)));
      const get = (path: string) => request(app).get(path).set('Authorization', `Bearer ${token}`);
      const list = await get('/api/conteneurs'); assert.equal(list.status, 200);
      assert.ok(list.body.conteneurs.every((r: any) => r.manifeste?.nomFichier === 'MANIFESTE-RECETTE.xml'));
      const stock = await get('/api/operations/stock-actuel'); assert.equal(stock.status, 200);
      assert.equal(stock.body.stock.total, actor.role === 'CONTROLEUR_TOGO' ? 0 : 1);
      assert.ok(stock.body.stock.conteneurs.every((r: any) => r.id === containers[3]));
      const stats = await get(`/api/operations/stats?periode=mois&date=${today}`); assert.equal(stats.status, 200);
      if (actor.role !== 'AGENT_PIA') {
        const own = actor.role === 'CONTROLEUR_LCT' ? 'LCT' : 'TOGO';
        assert.ok(list.body.conteneurs.every((r: any) => r.terminalAffecte === own));
        assert.equal(stats.body.stats.destinesPia, own === 'LCT' ? 3 : 2);
        const forbidden = await get(`/api/operations/stats?terminal=${own === 'LCT' ? 'TOGO' : 'LCT'}`);
        assert.equal(forbidden.body.stats.destinesPia, 0);
      } else assert.equal(stats.body.stats.destinesPia, 5);
      await prisma.refreshToken.deleteMany({ where: { userId: actor.id } });
    }
    if (process.env.PREVIEW_OPERATIONAL_VIEWS !== '1') {
      const piaToken = generateAccessToken(verifyRefreshToken(await createRefreshToken(actors[2]!.id)));
      const body = { type: 'PIA', statut: 'SORTIE PIA', date: new Date().toISOString(), lieu: 'PIA - Port sec', paysDestination: 'BURKINA FASO' };
      const exit = () => request(app).post(`/api/conteneurs/${containers[3]}/checkpoints`).set('Authorization', `Bearer ${piaToken}`).send(body);
      assert.equal((await exit()).status, 201);
      assert.equal((await exit()).status, 409);
      const remaining = await request(app).get('/api/operations/stock-actuel').set('Authorization', `Bearer ${piaToken}`);
      assert.equal(remaining.body.stock.total, 0);
      const lctToken = generateAccessToken(verifyRefreshToken(await createRefreshToken(actors[0]!.id)));
      const post = (payload: unknown, token = lctToken) => request(app).post('/api/conteneurs/sorties-terminal')
        .set('Authorization', 'Bearer ' + token).send(payload as object);
      const pending = await prisma.conteneur.createManyAndReturn({
        data: Array.from({ length: 100 }, (_, i) => ({
          numeroConteneur: 'LOT-' + i + run, numeroBL: 'BL-' + i,
          consignataireId: company.id, clientId: actors[0]!.id, destination: 'MALI',
          typeMarchandise: 'Test', statut: 'VU_A_QUAI' as const, terminalAffecte: 'LCT' as const,
          manifesteId: batch.id, dateArrivee: earlier, dateDebarquement: i ? earlier : now,
        })),
        select: { id: true, updatedAt: true },
      });
      const ids = pending.map(row => row.id);
      containers.push(...ids);
      const count = async () => {
        const result = await request(app).get('/api/manifestes').set('Authorization', 'Bearer ' + lctToken);
        return result.body.manifestes.find((m: { id: number }) => m.id === batch.id).restantASortir;
      };
      assert.equal(await count(), 102);
      const payload = { terminal: 'LCT', date: now.toISOString(), rows: pending, notes: 'Sortie groupée' };
      assert.equal((await post(payload, piaToken)).status, 403);
      assert.equal((await post({ ...payload, terminal: 'TOGO' })).status, 403);
      assert.equal((await post({ ...payload, rows: [pending[0], pending[0]] })).status, 400);
      const foreign = await prisma.conteneur.findUniqueOrThrow({ where: { id: containers[2] }, select: { id: true, updatedAt: true } });
      assert.equal((await post({ ...payload, rows: [...pending, foreign] })).status, 400);
      assert.equal((await post({ ...payload, rows: [pending[0], foreign] })).status, 409);
      assert.equal((await post({ ...payload, date: earlier.toISOString() })).status, 409);
      assert.equal(await count(), 102);
      const responses = await Promise.all([post(payload), post(payload)]);
      assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
      assert.equal(responses.find(r => r.status === 201)!.body.count, 100);
      assert.equal(await count(), 2);
      assert.equal(await prisma.conteneur.count({ where: { id: { in: ids }, statut: 'SORTI_TERMINAL', dateSortieTerminal: now } }), 100);
      assert.equal(await prisma.checkpoint.count({ where: { conteneurId: { in: ids }, type: 'TERMINAL_LCT' } }), 100);
      assert.equal(await prisma.mouvement.count({ where: { conteneurId: { in: ids }, userId: actors[0]!.id } }), 100);
      assert.equal(await prisma.notification.count({ where: { conteneurId: { in: ids }, userId: actors[2]!.id } }), 100);
      assert.equal(await prisma.notification.count({ where: { conteneurId: { in: ids }, userId: actors[1]!.id } }), 0);
      console.log('OK sorties groupées : 100 unités, concurrence, dates, périmètres, compteurs et traçabilité.');
      const pia = (data: object, token = piaToken) => request(app).post('/api/conteneurs/operations-pia')
        .set('Authorization', 'Bearer ' + token).send(data);
      const getPia = (path: string) => request(app).get('/api/operations/' + path).set('Authorization', 'Bearer ' + piaToken);
      const versions = (rows: { id: number; updatedAt: string }[]) =>
        rows.filter(row => ids.includes(row.id)).map(({ id, updatedAt }) => ({ id, updatedAt }));
      const arrivals = versions((await getPia('pia')).body.conteneurs);
      assert.equal(arrivals.length, 100);
      const entry = { action: 'ENTREE_PIA', rows: arrivals, date: now.toISOString() };
      assert.equal((await pia(entry, lctToken)).status, 403);
      assert.equal((await pia({ ...entry, rows: [arrivals[0], arrivals[0]] })).status, 400);
      assert.equal((await pia({ ...entry, rows: [...arrivals, foreign] })).status, 400);
      assert.equal((await pia({ ...entry, rows: [arrivals[0], foreign] })).status, 409);
      assert.equal((await pia({ ...entry, date: earlier.toISOString() })).status, 409);
      assert.equal((await pia({ ...entry, date: new Date(Date.now() + 60000).toISOString() })).status, 409);
      assert.equal((await pia({ ...entry, action: 'SORTIE_PIA', paysDestination: 'Mali' })).status, 409);
      assert.equal((await getPia('stock-actuel')).body.stock.total, 0);
      const entries = await Promise.all([pia(entry), pia(entry)]);
      assert.deepEqual(entries.map(r => r.status).sort(), [201, 409]);
      assert.equal(entries.find(r => r.status === 201)!.body.count, 100);
      const stock = (await getPia('stock-actuel')).body.stock;
      assert.equal(stock.total, 100);
      const departures = versions(stock.conteneurs);
      const leaving = { action: 'SORTIE_PIA', rows: departures, date: new Date().toISOString() };
      assert.equal((await pia(leaving)).status, 400);
      assert.equal((await pia({ ...leaving, paysDestination: 'Togo' })).status, 409);
      const validExit = { ...leaving, paysDestination: 'MALI' };
      assert.equal((await pia(validExit, lctToken)).status, 403);
      assert.equal((await pia({ ...validExit, date: earlier.toISOString() })).status, 409);
      await prisma.conteneur.update({ where: { id: ids[0] }, data: { paysDestination: 'Niger' } });
      assert.equal((await pia(validExit)).status, 409);
      const refresh = async () => versions((await getPia('stock-actuel')).body.stock.conteneurs);
      assert.equal((await pia({ ...validExit, rows: await refresh() })).status, 409);
      assert.equal((await getPia('stock-actuel')).body.stock.total, 100);
      await prisma.conteneur.update({ where: { id: ids[0] }, data: { paysDestination: 'Mali' } });
      const confirmed = { ...validExit, rows: await refresh() };
      const exits = await Promise.all([pia(confirmed), pia(confirmed)]);
      assert.deepEqual(exits.map(r => r.status).sort(), [201, 409]);
      assert.equal(exits.find(r => r.status === 201)!.body.count, 100);
      assert.equal((await getPia('stock-actuel')).body.stock.total, 0);
      assert.equal(await prisma.conteneur.count({ where: { id: { in: ids }, statut: 'SORTI_PIA', paysDestination: 'Mali' } }), 100);
      assert.equal(await prisma.mouvement.count({ where: { conteneurId: { in: ids }, userId: actors[2]!.id } }), 200);
      assert.equal(await prisma.checkpoint.count({ where: { conteneurId: { in: ids }, type: 'PIA' } }), 200);
      for (const type of ['ARRIVEE_PIA', 'SORTIE_PIA']) {
        const where = { conteneurId: { in: ids }, type };
        assert.equal(await prisma.notification.count({ where: { ...where, userId: actors[0]!.id } }), 100);
        assert.equal(await prisma.notification.count({ where: { ...where, userId: actors[1]!.id } }), 0);
      }
      console.log('OK PIA : 100 entrées puis 100 sorties, stock, droits, concurrence, destinations et notifications.');

      // Une réception des deux terminaux, puis deux départs distincts selon le pays.
      const mixedDate = new Date(now.getTime() - 86400_000);
      mixedDate.setUTCHours(10, 0, 0, 0);
      const daily = async () => (await getPia('stats?periode=jour&date=' + mixedDate.toISOString().slice(0, 10))).body.stats;
      const before = await daily();
      const mixed = await prisma.conteneur.createManyAndReturn({
        data: Array.from({ length: 18 }, (_, i) => ({
          numeroConteneur: 'MIX-' + i + run, numeroBL: 'MIX-BL-' + i,
          consignataireId: company.id, clientId: actors[0]!.id, destination: 'TRANSIT',
          typeMarchandise: 'Test', statut: 'SORTI_TERMINAL' as const,
          terminalAffecte: i < 8 ? 'LCT' as const : 'TOGO' as const,
          paysDestination: i % 2 ? 'Mali' : 'Niger',
          dateArrivee: earlier, dateDebarquement: earlier, dateSortieTerminal: earlier,
        })),
        select: { id: true, updatedAt: true, terminalAffecte: true, paysDestination: true },
      });
      const mixedIds = mixed.map(row => row.id);
      containers.push(...mixedIds);
      const received = await pia({
        action: 'ENTREE_PIA', date: mixedDate.toISOString(),
        rows: mixed.map(({ id, updatedAt }) => ({ id, updatedAt })),
      });
      assert.equal(received.status, 201);
      assert.equal(received.body.count, 18);
      const current = async () => (await getPia('stock-actuel')).body.stock.conteneurs as
        { id: number; updatedAt: string; paysDestination: string }[];
      const inStock = await current();
      assert.equal(inStock.length, 18);
      const readReport = async (path:string, token=piaToken) => {
        const response=await request(app).get('/api/operations/'+path).set('Authorization','Bearer '+token)
          .buffer(true).parse((stream, done) => {
            const chunks: Buffer[] = [];
            stream.on('data', chunk => chunks.push(chunk));
            stream.on('end', () => done(null, Buffer.concat(chunks)));
          });
        assert.equal(response.status,200);
        const book=new ExcelJS.Workbook();
        await book.xlsx.load(response.body);
        return book;
      };
      const progress=async()=> (await getPia('lots/'+received.body.lotId)).body.lot.progression;
      assert.equal((await progress()).restants,18);
      const depart = (paysDestination: string, rows: typeof inStock) => pia({
        action: 'SORTIE_PIA', date: new Date(mixedDate.getTime() + 3600000).toISOString(),
        paysDestination, rows: rows.map(({ id, updatedAt }) => ({ id, updatedAt })),
      });
      assert.equal((await depart('Mali', inStock)).status, 409);
      const snapshot = (rows: typeof inStock) => rows.map(({ id, updatedAt }) => ({ id, updatedAt }));
      assert.deepEqual(snapshot(await current()), snapshot(inStock));
      for (const [country, stayed] of [['Mali', 9], ['Niger', 0]] as const) {
        const group = inStock.filter(row => row.paysDestination === country);
        const result = await depart(country, group);
        assert.equal(result.status, 201);
        assert.equal(result.body.count, 9);
        const present = await current();
        assert.equal(present.length, stayed);
        const p=await progress();
        assert.deepEqual([p.entrees,p.sorties,p.restants,p.enSejour,p.enRoute,p.aVerifier,p.pourcentage,p.statut],
          [18,18-stayed,stayed,stayed,0,0,stayed?50:100,stayed?'En cours':'Clôturé']);
        const report=await readReport('lots/'+received.body.lotId+'/suivi.xlsx');
        assert.equal(report.worksheets.length,2);
        const suivi=report.getWorksheet('Suivi')!;
        assert.equal(suivi.autoFilter,'A6:K24');
        assert.equal(suivi.getColumn(6).values.filter(v=>v==='En séjour').length,stayed);
        assert.equal(suivi.getColumn(6).values.filter(v=>v==='Sorti de la PIA').length,18-stayed);
        assert.equal(suivi.getColumn(10).values.filter(v=>v instanceof Date).length,18-stayed);
        for(let i=7;i<=24;i++){
          // ExcelJS interprets [h]:mm as a date relative to the Excel epoch.
          const cell=suivi.getCell(i,11);
          assert.equal(cell.numFmt,'[h]:mm');
          const ms=cell.value instanceof Date? cell.value.getTime()-Date.UTC(1899,11,30):Number(cell.value)*86400000;
          const exitAt=suivi.getCell(i,10).value;
          if(exitAt instanceof Date)assert.equal(Math.round(ms),3600000);
          else assert.ok(ms>=14*3600000);
        }
        assert.ok(present.every(row => row.paysDestination === 'Niger'));
        const stats = await daily();
        assert.equal(stats.entreesPia - before.entreesPia, 18);
        assert.equal(stats.sortiesPia - before.sortiesPia, 18 - stayed);
        assert.equal(stats.enSejour, stayed);
        assert.equal(stats.ecartStock, 0);
      }
      for (const [index, terminal] of ['LCT', 'TOGO'].entries()) {
        const expected = mixed.filter(row => row.terminalAffecte === terminal).map(row => row.id).sort();
        for (const type of ['ARRIVEE_PIA', 'SORTIE_PIA']) {
          const sent = await prisma.notification.findMany({
            where: { userId: actors[index]!.id, type, conteneurId: { in: mixedIds } },
            select: { conteneurId: true },
          });
          assert.deepEqual(sent.map(item => item.conteneurId).sort(), expected);
        }
      }
      console.log('OK lot mixte PIA : 8 LCT + 10 Togo, deux sorties de 9, stock, statistiques et notifications par terminal.');
      const lots = (path = '', token = piaToken) =>
        request(app).get('/api/operations/lots' + path).set('Authorization', 'Bearer ' + token);
      const togoToken = generateAccessToken(verifyRefreshToken(await createRefreshToken(actors[1]!.id)));
      const terminalLot = responses.find(r => r.status === 201)!.body.lotId;
      const mixedLot = received.body.lotId;
      assert.ok(mixedLot && terminalLot);
      assert.equal((await lots()).body.total, 5); // 100 + 100, 18 + 9 + 9, no rejected or individual movements
      assert.equal((await lots('', lctToken)).body.total, 1);
      assert.equal((await lots('', togoToken)).body.total, 0);
      assert.equal((await lots('/' + terminalLot, piaToken)).status, 404);
      assert.equal((await lots('/' + terminalLot + '/excel', togoToken)).status, 404);
      assert.equal((await lots('/' + mixedLot + '/excel', lctToken)).status, 404);
      assert.equal((await lots('/' + mixedLot + '/suivi.xlsx', lctToken)).status, 404);
      assert.equal((await lots('/' + terminalLot + '/suivi.xlsx', piaToken)).status, 404);
      assert.equal((await lots('/' + terminalLot, lctToken)).body.lot.progression.sorties,100);
      assert.equal((await lots('/' + mixedLot, togoToken)).status, 404);
      assert.equal((await lots('?date=2026-02-31')).status, 400);
      const day = mixedDate.toISOString().slice(0, 10);
      const summary = (await lots('?date=' + day + '&periode=jour&action=ENTREE_PIA&search=MIX-BL-12')).body;
      assert.equal(summary.total, 1);
      const item = summary.lots[0];
      assert.deepEqual([item.id, item.count, item.lct, item.togo], [mixedLot, 18, 8, 10]);
      assert.equal(item.progression.statut,'Clôturé');
      const departuresOnDay = (await lots('?date=' + day + '&action=SORTIE_PIA')).body.lots;
      assert.equal(departuresOnDay.length, 2);
      assert.notEqual(departuresOnDay[0].id, departuresOnDay[1].id);
      assert.deepEqual(departuresOnDay.map((b: { destination: string }) => b.destination).sort(), ['Mali','Niger']);
      for(const periode of ['jour','semaine','mois']){
        const range='periode='+periode+'&date='+day;
        const sheet=(await readReport('export.xlsx?liste=flux-pia&'+range)).worksheets[0]!;
        assert.equal(sheet.getCell('N5').value,'Lot entrée PIA');
        assert.equal(sheet.getCell('O5').value,'Lot sortie PIA');
        const lines=sheet.getSheetValues().slice(6).filter((r:any)=>r[2].startsWith('MIX-BL-')) as any[];
        assert.equal(lines.length,18);
        for(const line of lines){
          assert.equal(line[14],mixedLot);
          assert.equal(line[15],departuresOnDay.find((l:any)=>l.destination===line[5]).id);
        }
        const tab=(await readReport('stats-export.xlsx?'+range)).getWorksheet('Lots de la période')!;
        assert.ok(tab.getColumn(1).values.includes(mixedLot));
      }
      const restricted=(await readReport('export.xlsx?liste=flux-pia&periode=jour&date='+day,lctToken)).worksheets[0]!;
      assert.equal(restricted.getColumn(14).values.filter(v=>typeof v==='number').length,0);
      assert.equal(restricted.getColumn(15).values.filter(v=>typeof v==='number').length,0);
      console.log('OK suivi des lots : 0, 50 et 100 %, exports jour/semaine/mois, statistiques et droits.');
      await prisma.conteneur.update({ where: { id: mixedIds[0] }, data: { numeroBL: 'BL-MODIFIE' } });
      const detail = (await lots('/' + mixedLot)).body.lot;
      assert.equal(detail.lignes.length, 18);
      assert.equal(detail.reconstitue, false);
      assert.ok(detail.lignes.every((line: { numeroBL: string }) => line.numeroBL.startsWith('MIX-BL-')));
      const workbook = async (id: number, token: string, count: number) => {
        const download = await lots('/' + id + '/excel', token).buffer(true).parse((stream, done) => {
          const chunks: Buffer[] = [];
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => done(null, Buffer.concat(chunks)));
        });
        assert.equal(download.status, 200);
        assert.match(download.headers['content-disposition'], new RegExp('pia-trace-lot-' + id + '-'));
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(download.body);
        const sheet = book.getWorksheet('Lot ' + id)!;
        assert.equal(sheet.rowCount, 6 + count);
        assert.equal(sheet.getCell('B6').value, 'Conteneur');
        return sheet;
      };
      const exported = await workbook(mixedLot, piaToken, 18);
      assert.deepEqual(exported.getColumn(2).values.slice(7), detail.lignes.map((row: { numeroConteneur: string }) => row.numeroConteneur));
      assert.ok(exported.getCell('A2').text.includes(detail.agent));
      for (const lot of departuresOnDay) {
        const sheet = await workbook(lot.id, piaToken, 9);
        assert.ok(sheet.getColumn(6).values.slice(7).every(value => value === lot.destination));
      }
      assert.match((await workbook(terminalLot, lctToken, 100)).getCell('A5').text, /Sortie groupée/);
      console.log('OK lots : historique, instantanés, filtres, accès croisés refusés et relecture des 4 fichiers Excel.');
    }
    console.log('OK vues opérationnelles : manifeste associé, stock sans sortis, statistiques PIA, isolation LCT/Togo et filtre forcé sans fuite.');
    if (process.env.PREVIEW_OPERATIONAL_VIEWS === '1') {
      const server = app.listen(4173, '127.0.0.1');
      console.log('PREVIEW http://127.0.0.1:4173 — fixtures uniquement');
      console.log(actors.map(actor => `${actor.role}: ${actor.email}`).join('\n'));
      await new Promise<void>(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  } finally {
    await prisma.lotOperation.deleteMany({ where: { agentId: { in: users } } });
    await prisma.notification.deleteMany({ where: { conteneurId: { in: containers } } });
    await prisma.mouvement.deleteMany({ where: { conteneurId: { in: containers } } });
    await prisma.checkpoint.deleteMany({ where: { conteneurId: { in: containers } } });
    await prisma.conteneur.deleteMany({ where: { id: { in: containers } } });
    await prisma.manifesteImport.deleteMany({ where: { id: { in: batches } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (companyId) await prisma.consignataire.delete({ where: { id: companyId } });
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
