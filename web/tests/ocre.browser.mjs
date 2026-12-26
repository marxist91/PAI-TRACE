import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = 'http://127.0.0.1:4312';
const dist = new URL('../dist/', import.meta.url);
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => browser?.close());

// Une session et des données fictives par scénario, sans serveur ni compte réel.
async function setup(t, role, width) {
  const context = await browser.newContext({
    viewport: { width, height: 850 },
    locale: 'fr-FR',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.routeWebSocket(/.*/, (socket) => socket.close());

  const instant = new Date('2026-09-24T12:00:00Z');
  await page.clock.setFixedTime(instant);
  const now = instant.toISOString();
  const previous = new Date(instant.getTime() - 86400000).toISOString();
  const terminal = role === 'CONTROLEUR_TOGO' ? 'TOGO' : 'LCT';
  const containers = [previous, now, previous].map((createdAt, i) => ({
    id: i + 1,
    numeroConteneur: 'TEST000000' + i,
    numeroBL: 'BL-' + i,
    atp: 'ATP-TEST',
    terminalAffecte: terminal,
    createdAt,
    manifeste: { id: i + 1, nomFichier: 'lot-' + i + '.xml', importedAt: createdAt },
    updatedAt: now,
    dateDebarquement: createdAt,
    statut: i === 2 ? 'ENTRE_PIA' : 'VU_A_QUAI',
    dateEntreePia: i === 2 ? now : null,
    dateSortieTerminal: i === 2 ? previous : null,
    checkpoints: [],
    mouvements: [],
  }));
  const stats = {
    arreteAu: now,
    attendus: 0,
    vusAQuai: 1,
    sortiesTerminal: 0,
    entreesPia: 1,
    sortiesPia: 0,
    enSejour: 3,
    attendusLct: 0,
    attendusTogo: 0,
    sortiesLct: 0,
    sortiesTogo: 0,
    daily: [],
    byTerminal: [],
    byDestination: [],
    sejoursParDuree: [],
  };
  const stock = {
    arreteAu: now,
    total: 3,
    sansAlerte: 3,
    alertes: 0,
    critiques: 0,
    seuils: { warningAfterHours: 72, criticalAfterHours: 120 },
    repartition: [],
    conteneurs: [
      { ...containers[2], paysDestination: 'MALI', niveau: 'normal', heuresSejour: 0 },
      { ...containers[2], id: 5, numeroConteneur: 'TEST-NIGER', terminalAffecte: 'TOGO', paysDestination: 'Niger', niveau: 'normal', heuresSejour: 0 },
      { ...containers[2], id: 6, numeroConteneur: 'TEST-INCONNU', terminalAffecte: 'TOGO', paysDestination: null, niveau: 'normal', heuresSejour: 0 },
    ],
  };
  const expiry = Buffer.from(JSON.stringify({ exp: instant.getTime() / 1000 + 3600 })).toString('base64');
  const lot = {
    id: 72, action: role.startsWith('CONTROLEUR') ? 'SORTIE_TERMINAL' : 'ENTREE_PIA',
    date: now, createdAt: now, agent: 'Agent Test', reconstitue: false,
    count: 2, lct: terminal === 'LCT' ? 2 : 0, togo: terminal === 'TOGO' ? 2 : 0, destination: null,
    progression:{total:2,entrees:2,sorties:1,restants:1,enSejour:1,enRoute:0,aVerifier:0,pourcentage:50,statut:'En cours'},
  };
  const routes = {
    'GET /api/operations/lots': { lots: [lot], total: 1, pageSize: 20 },
    'GET /api/operations/lots/72': { lot: { ...lot, notes: 'Lot de recette', lignes: containers.slice(0, 2).map((row,i) => ({
      ...row, conteneurId: row.id, etat:i?'SORTI_PIA':'EN_SEJOUR',
      actuel:{...row, dateEntreePia:previous, statut:i?'SORTI_PIA':'ENTRE_PIA', dateSortiePia:i?now:null}
    })) } },
    'POST /api/auth/login': {
      user: { id: 1, prenom: 'Agent', nom: 'Test', role },
      accessToken: 'test',
      refreshToken: 'test.' + expiry + '.test',
    },
    'POST /api/auth/logout': {},
    'GET /api/notifications': { notifications: [], unreadCount: 0 },
    'GET /api/conteneurs': { conteneurs: containers },
    'GET /api/manifestes': { manifestes: [
      { ...containers[1].manifeste, lignesTotal: 2, lignesImportees: 2, lignesIgnorees: 0, restantASortir: 1 },
      { ...containers[0].manifeste, lignesTotal: 1, lignesImportees: 1, lignesIgnorees: 0, restantASortir: 0 },
    ] },
    'GET /api/conteneurs/1': { conteneur: containers[0] },
    'GET /api/conteneurs/2': { conteneur: containers[1] },
    'POST /api/conteneurs/sorties-terminal': { count: 1 },
    'GET /api/operations/pia': {
      stats: { ...stats, attendus: 2, attendusLct: 1, attendusTogo: 1, sejourMoyenHeures: 1 },
      conteneurs: [
        ...containers.slice(0, 2).map((row, i) => ({ ...row, statut: 'SORTI_TERMINAL', dateSortieTerminal: now, terminalAffecte: i ? 'TOGO' : 'LCT' })),
        ...stock.conteneurs,
        { ...containers[2], id: 4, numeroConteneur: 'DEJA-SORTI', dateSortiePia: now, statut: 'SORTI_PIA' },
      ],
    },
    'GET /api/conteneurs/3': { conteneur: containers[2] },
    'GET /api/mouvements': { mouvements: [], total: 0, stats: [] },
    'GET /api/operations/attendus': { conteneurs: [] },
    'GET /api/operations/stats': { stats },
    'GET /api/operations/stock-actuel': { stock },
    'GET /api/settings/destination-countries': { countries: ['Mali', 'Niger'] },
  };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const key = request.method() + ' ' + url.pathname;
    if (url.origin === origin) {
      if (key === 'GET /api/operations/lots/72/excel') {
        return route.fulfill({ body: 'fixture', headers: { 'Content-Disposition': 'attachment; filename="pia-trace-lot-72-2026-09-24.xlsx"' } });
      }
      if (key === 'GET /api/operations/lots/72/suivi.xlsx') {
        return route.fulfill({body:'fixture',headers:{'Content-Disposition':'attachment; filename="pia-trace-suivi-lot-72-2026-09-24.xlsx"'}});
      }
      if (key === 'POST /api/conteneurs/operations-pia') {
        const operation = request.postDataJSON();
        if (operation.action === 'SORTIE_PIA') {
          stock.conteneurs = stock.conteneurs.filter(item => !operation.rows.some(row => row.id === item.id));
          stock.total = stock.sansAlerte = stock.conteneurs.length;
        }
        return route.fulfill({ json: { count: operation.rows.length, lotId: 72 } });
      }
      if (Object.hasOwn(routes, key)) return route.fulfill({ json: routes[key] });
      const file = url.pathname === '/login' ? 'index.html' : url.pathname.slice(1);
      if (/^(index\.html|assets\/[\w.-]+|[\w-]+\.(jpg|svg))$/.test(file)) {
        try {
          return await route.fulfill({ path: fileURLToPath(new URL(file, dist)) });
        } catch (error) {
          errors.push(error.message);
        }
      }
    }
    errors.push('Requête inattendue : ' + key);
    return route.abort();
  });
  await page.goto(origin + '/login');
  return { page, errors };
}

async function checkWidth(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, page.url() + ' : débordement horizontal de ' + overflow + ' px');
}

async function checkProfile(page, role, mobile) {
  const q = (selector) => page.locator(selector);
  const email = page.getByLabel('Adresse e-mail');
  const password = page.getByLabel('Mot de passe', { exact: true });
  assert.equal(await email.inputValue(), '');
  assert.equal(await password.inputValue(), '');
  assert.equal(await page.getByRole('checkbox').isChecked(), false);
  await checkWidth(page);
  await email.fill('agent@example.invalid');
  await password.fill('recette-uniquement');
  await page.getByRole('button', { name: 'Afficher le mot de passe' }).click();
  assert.equal(await password.getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const home = role === 'ADMIN' || role === 'LOGISTICIEN';
  if (role === 'AGENT_PIA') {
    // Aucun conteneur en route sur le tableau de bord, mais trois séjours en cours.
    await page.getByText('Aucune entrée à valider', { exact: true }).waitFor();
    assert.equal(await q('.ops-metric[href="/sejours"] strong').innerText(), '3');
  } else {
    await q(home ? '.metrics' : '.operational-dashboard-grid .queue-list').waitFor();
  }
  await checkWidth(page);

  const menu = async () => {
    if (mobile) await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
    await page.getByRole('navigation').waitFor();
  };
  await menu();
  for (const path of ['/utilisateurs', '/parametres']) {
    assert.equal(await q('nav a[href="' + path + '"]').count(), role === 'ADMIN' ? 1 : 0);
  }
  if (mobile) {
    await page.keyboard.press('Escape');
    await q('#drawer').waitFor({ state: 'hidden' });
  }
  const switchTheme = (name) => page.getByRole('button', { name: 'Passer au thème ' + name }).click();
  await switchTheme('sombre');
  await q('html[data-theme="dark"]').waitFor();
  await switchTheme('clair');
  await page.getByRole('button', { name: /Consulter les notifications/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer', exact: true }).click();

  if (home) {
    assert.equal(await q('.metrics .m').count(), 5);
    const weekly = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/operations/stats' && url.searchParams.get('periode') === 'semaine';
    });
    await page.getByLabel('Période', { exact: true }).selectOption('semaine');
    await weekly;
    await q('.metrics').waitFor();
    await q('.sit a[href="/sejours"]').click();
    await q('.stock-list tbody tr').first().waitFor();
  } else if (role === 'AGENT_PIA') {
    await q('.ops-metric[href="/sejours"]').click();
    await q('.stock-list tbody tr').first().waitFor();
    await page.getByRole('link', { name: 'Entrées et sorties PIA' }).click();
    await page.getByRole('button', { name: 'Tout sélectionner (2)' }).click();
    assert.equal(await q('.batch-reference input:checked').count(), 2);
    await page.getByLabel('Terminal d’origine').selectOption('TOGO');
    assert.equal(await q('.batch-reference input:checked').count(), 0);
    await q('.batch-reference input').check();
    await page.getByRole('button', { name: 'Entrée groupée · 1' }).click();
    const entry = page.getByRole('dialog', { name: 'Entrée groupée · PIA' });
    await entry.waitFor();
    assert.equal(await entry.locator('select').count(), 0);
    const entered = page.waitForRequest('**/api/conteneurs/operations-pia');
    await entry.getByText('Confirmer l’entrée (1)').click();
    const arrival = (await entered).postDataJSON();
    assert.equal(arrival.action, 'ENTREE_PIA');
    assert.deepEqual(arrival.rows.map(row => row.id), [2]);
    assert.ok(!('paysDestination' in arrival));
    await entry.waitFor({ state: 'hidden' });
    await page.getByRole('link', { name: 'Voir le lot n° 72' }).waitFor();
    await page.getByRole('tab', { name: /Entrés à la PIA/ }).click();
    assert.equal(await q('.batch-reference input').count(), 3);
    await page.getByRole('tab', { name: /Sortis de la PIA/ }).click();
    assert.equal(await q('.batch-reference input').count(), 0);
    await page.getByRole('link', { name: 'En séjour · Sortie groupée' }).click();
    await page.getByRole('button', { name: 'Tout sélectionner (3)' }).click();
    await page.getByRole('button', { name: 'Sortie groupée · 3' }).click();
    const departure = page.getByRole('dialog', { name: 'Sortie groupée · PIA' });
    const confirm = departure.getByRole('button', { name: /Confirmer la sortie/ });
    assert.ok(await confirm.isDisabled());
    await departure.getByLabel('Pays de destination commun').selectOption('Mali');
    await departure.getByRole('alert').waitFor();
    assert.ok(await confirm.isDisabled());
    await departure.getByLabel('Pays de destination commun').selectOption('Niger');
    await departure.getByText(/Destination différente : TEST0000002/).waitFor();
    await departure.getByRole('button', { name: /Retirer du lot/ }).click();
    await departure.getByText(/Hors du lot, toujours en séjour : TEST0000002/).waitFor();
    assert.equal(await departure.locator('li').count(), 2);
    assert.equal(await confirm.innerText(), 'Confirmer la sortie (2)');
    await checkWidth(page);
    const exited = page.waitForRequest('**/api/conteneurs/operations-pia');
    await confirm.click();
    const leaving = (await exited).postDataJSON();
    assert.equal(leaving.action, 'SORTIE_PIA');
    assert.equal(leaving.paysDestination, 'Niger');
    assert.deepEqual(leaving.rows.map(row => row.id), [5, 6]);
    await departure.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Tout sélectionner (1)' }).waitFor();
    assert.equal(await q('.stock-list tbody tr').count(), 1);
    assert.match(await q('.stock-list tbody tr').innerText(), /TEST0000002/);
    await checkWidth(page);
    await q('.stock-list').getByRole('link', { name: 'Enregistrer la sortie' }).click();
    await q('#checkpointCountry option[value="Mali"]').waitFor({ state: 'attached' });
    assert.equal(await q('#checkpointStatus').inputValue(), 'SORTIE PIA');
    assert.equal(await q('#checkpointCountry').inputValue(), '');
    await q('#operation button[type="submit"]').click();
    assert.ok(await q('#checkpointCountry:invalid').count());
    await q('#checkpointCountry').selectOption('Mali');
    assert.equal(await q('#checkpointCountry').inputValue(), 'Mali');
  } else {
    assert.equal(await q('a[href="/file-terminal?import=nouveaux"]').innerText(), 'Imports du jour · 1');
    await page.getByRole('link', { name: 'Importer mon manifeste' }).click();
    await page.getByRole('link', { name: 'Traiter · 1' }).click();
    await q('.queue-layout .queue-list tbody tr').waitFor();
    assert.equal(await page.getByLabel('Manifeste associé').inputValue(), '2');
    assert.equal(await q('.queue-layout .queue-list tbody tr').count(), 1);
    await page.getByRole('button', { name: 'Réinitialiser les filtres' }).click();
    // La file du tableau de bord reste brièvement visible pendant le chargement.
    const rows = q('.queue-layout .queue-list tbody tr');
    await rows.nth(1).waitFor();
    assert.equal(await rows.count(), 2);
    await page.getByRole('button', { name: 'Tout sélectionner (2)' }).click();
    assert.equal(await rows.locator('input:checked').count(), 2);
    const imports = page.getByLabel('Date d’import du manifeste');
    await imports.selectOption('nouveaux');
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.locator('input:checked').count(), 0);
    await rows.getByRole('checkbox').check();
    const review = page.getByRole('button', { name: 'Sortie groupée · 1' });
    await review.click();
    const dialog = page.getByRole('dialog', { name: /Sortie groupée/ });
    assert.ok((await dialog.innerText()).includes('TEST0000001'));
    assert.ok(!(await dialog.innerText()).includes('TEST0000000'));
    await checkWidth(page);
    await dialog.getByText('Annuler').click();
    await review.click();
    const submitted = page.waitForRequest('**/api/conteneurs/sorties-terminal');
    await dialog.getByText('Confirmer la sortie (1)').click();
    const payload = (await submitted).postDataJSON();
    assert.equal(payload.terminal, role === 'CONTROLEUR_LCT' ? 'LCT' : 'TOGO');
    assert.deepEqual(payload.rows.map(row => row.id), [2]);
    assert.equal(payload.date, '2026-09-24T12:00:00.000Z');
    await dialog.waitFor({ state: 'hidden' });
    await imports.selectOption('tous');
    for (const [name, number] of [
      ['Antérieurs', 'TEST0000000'],
      ['Du jour', 'TEST0000001'],
    ]) {
      await page.getByRole('button', { name: new RegExp(name) }).click();
      assert.equal(await rows.count(), 1);
      assert.ok((await rows.innerText()).includes(number));
    }
    await checkWidth(page);
    await rows.getByRole('link', { name: 'Traiter', exact: true }).click();
    await q('#checkpointStatus:focus').waitFor();
    assert.equal(await q('#checkpointStatus').inputValue(), 'SORTIE TERMINAL');
    await page.getByRole('button', { name: 'Annuler' }).click();
    await page.getByRole('button', { name: 'Mettre à jour' }).click();
    await q('#checkpointStatus:focus').waitFor();
    const position = await q('#checkpointStatus').boundingBox();
    assert.ok(position.y >= 0 && position.y + position.height <= 850);
    await menu();
    await page.getByRole('navigation').getByRole('link', { name: 'Statistiques' }).click();
    assert.equal(await q('#stats-terminal').inputValue(), role === 'CONTROLEUR_LCT' ? 'LCT' : 'TOGO');
    assert.ok(await q('#stats-terminal').isDisabled());
    await q('.ops-metric-strip').first().waitFor();
  }
  await checkWidth(page);
  await menu();
  await page.getByRole('navigation').getByRole('link', { name: 'Lots traités' }).click();
  await page.getByRole('link', { name: 'Voir le lot 72' }).waitFor();
  await page.getByText('En cours · 50 %').waitFor();
  const directTracking = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter le suivi du lot 72 en Excel' }).click();
  assert.equal((await directTracking).suggestedFilename(), 'pia-trace-suivi-lot-72-2026-09-24.xlsx');
  await page.getByRole('combobox', { name: 'Période', exact: true }).selectOption('semaine');
  await page.getByRole('searchbox').fill('BL-0');
  const filtered = page.waitForRequest(req => req.url().includes('search=BL-0'));
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  assert.equal(new URL((await filtered).url()).searchParams.get('periode'), 'semaine');
  await page.getByRole('link', { name: 'Voir le lot 72' }).click();
  await page.getByText('Notes : Lot de recette').waitFor();
  assert.equal(await q('.queue-list tbody tr').count(), 2);
  await checkWidth(page);
  await page.getByRole('button',{name:'Voir les restants (1)'}).click();
  assert.equal(await q('.queue-list tbody tr').count(),1);
  const handleRest=page.getByRole('button',{name:/Traiter les sorties restantes/});
  if(role.startsWith('CONTROLEUR')){
    assert.equal(await handleRest.count(),0);
  } else {
    await handleRest.click();
    const review=page.getByRole('dialog');
    await review.getByText('TEST0000000',{exact:true}).waitFor();
    assert.equal(await review.getByText('TEST0000001',{exact:true}).count(),0);
    assert.ok(await review.getByRole('button',{name:/Confirmer la sortie/}).isDisabled());
    await review.getByRole('button',{name:'Annuler'}).click();
  }
  await page.getByRole('button',{name:'Voir tout le lot'}).click();
  const situation = page.getByRole('combobox', { name: 'Situation actuelle' });
  const lineSearch = page.getByRole('searchbox', { name: 'Rechercher dans ce lot' });
  const lotRows = q('.queue-list tbody tr');
  await situation.selectOption('SORTI_PIA');
  assert.equal(await lotRows.count(), 1);
  assert.match(await lotRows.innerText(), /TEST0000001/);
  assert.equal(await q('.batch-bar').count(), 0);
  for (const value of ['EN_ROUTE', 'A_VERIFIER']) {
    await situation.selectOption(value);
    assert.equal(await lotRows.count(), 0);
    await page.getByText(/Aucun conteneur trouvé/).waitFor();
  }
  await situation.selectOption('EN_SEJOUR');
  await lineSearch.fill('bl-1');
  assert.equal(await lotRows.count(), 0);
  await lineSearch.fill('bl-0');
  assert.equal(await lotRows.count(), 1);
  assert.match(await lotRows.innerText(), /TEST0000000/);
  if (!role.startsWith('CONTROLEUR')) {
    assert.equal(await lotRows.getByRole('checkbox').isChecked(), false);
    await lotRows.getByRole('checkbox').check();
    await lineSearch.fill('a confirmer');
    assert.equal(await lotRows.getByRole('checkbox').isChecked(), false);
    await page.getByRole('button', { name: 'Traiter les sorties visibles · 1' }).waitFor();
  }
  await checkWidth(page);
  const tracking=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter le suivi du lot 72 en Excel'}).click();
  assert.equal((await tracking).suggestedFilename(),'pia-trace-suivi-lot-72-2026-09-24.xlsx');
  await page.getByRole('button', { name: 'Voir tout le lot' }).click();
  assert.equal(await lotRows.count(), 2);
  assert.equal(await lineSearch.inputValue(), '');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter le lot 72 en Excel' }).click();
  assert.equal((await downloaded).suggestedFilename(), 'pia-trace-lot-72-2026-09-24.xlsx');
  await page.getByRole('link', { name: 'Tous les lots' }).click();
  assert.equal(await page.getByRole('searchbox', { name: 'Recherche', exact: true }).inputValue(), 'BL-0');
  assert.equal(await page.getByRole('combobox', { name: 'Période', exact: true }).inputValue(), 'semaine');
  await checkWidth(page);
  await menu();
  await page.getByRole('button', { name: 'Déconnexion' }).click();
  await email.waitFor();
  assert.equal(await email.inputValue(), '');
  assert.equal(await password.inputValue(), '');
}

for (const role of ['ADMIN', 'LOGISTICIEN', 'CONTROLEUR_LCT', 'CONTROLEUR_TOGO', 'AGENT_PIA']) {
  for (const width of [1440, 390]) {
    test(role + ' · ' + width + ' px', async (t) => {
      const { page, errors } = await setup(t, role, width);
      try {
        await checkProfile(page, role, width === 390);
      } finally {
        assert.deepEqual(errors, []);
      }
    });
  }
}
