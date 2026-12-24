'use strict';
// #202 : « 📍 J'y suis ». Une visite par jour, notée sous le titre de la fiche ; un second toucher l'annule. La météo
// du moment est gardée avec la visite (#193). L'éditeur liste, ajoute et retire des dates et ne perd pas les visites ;
// le GPX les emporte. Mes spots trie par visite. Le GPS propose (moins de 300 m, une fois par spot et par jour), sans
// jamais noter seul. Sur une aire intégrée, « J'y suis » propose de l'ajouter à tes spots, visite comprise.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-welcome-done', 'true');
      localStorage.setItem('charly-reduce-motion', 'true');
      localStorage.setItem('charly-wx-intro-seen', 'true');
      localStorage.setItem('charly-move-intro-seen', 'true');
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => typeof SPOTS === 'object' && window.map && map.getStyle());
    const today = await page.evaluate(() => Visits.today());

    // 1. Données : une visite par jour, la plus récente d'abord ; les dates invalides tombent ; aller-retour GPX.
    const data = await page.evaluate(() => {
      const n = SpotData.normalize({
        name: 'X',
        lat: 43,
        lon: 3,
        visits: ['2025-05-03', { d: '2026-08-12', wx: { t: 21.43, code: 1, wind: 'x' } }, '2025-05-03', '2026-13-01', 7]
      });
      const back = SpotData.parseGPX(SpotData.exportGPX([n])).points[0];
      return { n: n.visits, back: back.visits, old: SpotData.normalize({ name: 'Y', lat: 1, lon: 1 }).visits };
    });
    assert.deepEqual(data.n, [{ d: '2026-08-12', wx: { t: 21.4, code: 1 } }, { d: '2025-05-03' }]);
    assert.deepEqual(data.back, data.n, 'le GPX garde les visites et leur météo');
    assert.deepEqual(data.old, [], 'un spot sans visite (ancien format) en a zéro');
    // Réimport d'un GPX enrichi (météo retrouvée des anciennes visites) : à jour égal, la visite qui a la météo gagne.
    const merged = await page.evaluate(() => [
      SpotData.mergeVisits(
        [{ d: '2018-07-14' }, { d: '2026-08-12', wx: { t: 25 } }],
        [
          { d: '2018-07-14', wx: { t: 27.2, code: 0, wind: 9 } },
          { d: '2026-08-12', wx: { t: 18 } }
        ]
      ),
      SpotData.mergeVisits([{ d: '2018-07-14' }], [{ d: '2018-07-14' }])
    ]);
    assert.deepEqual(merged[0], [
      { d: '2026-08-12', wx: { t: 25 } },
      { d: '2018-07-14', wx: { t: 27.2, code: 0, wind: 9 } }
    ]);
    assert.deepEqual(merged[1], [{ d: '2018-07-14' }]);

    await page.evaluate(() => {
      const next = [
        { id: 'a', name: 'Crique abritée', country: 'France', lat: 42.95, lon: 3.1, category: 'Nature' },
        { id: 'b', name: 'Aire de Leucate', country: 'France', lat: 42.91, lon: 3.05, visits: ['2026-07-03'] },
        { id: 'c', name: 'Col de Banyuls', country: 'France', lat: 42.45, lon: 3.06, visits: ['2025-06-01'] },
        { id: 'z', name: 'Péage bruyant', country: 'France', lat: 42.7, lon: 2.9, avoid: true }
      ].map(d => SpotData.normalize(d, d.id));
      SpotData.save(next);
      SPOTS.splice(0, SPOTS.length, ...next);
      selectSpot(0);
    });

    // 2. Fiche : bouton sous le titre ; toucher = visite du jour avec la météo du moment ; second toucher = annulé.
    await page.waitForFunction(() => document.querySelector('#place .visit-row'));
    await page.waitForFunction(() => Charly.wxSnapshot(SPOTS[0]));
    const row = page.locator('#place .visit-row');
    assert.equal(await row.locator('.visit-btn').innerText(), '📍 J’y suis');
    assert.match(await row.innerText(), /Pas encore de visite notée/);
    assert.equal(
      await page.evaluate(() => document.querySelector('#place .place-head').nextElementSibling.className),
      'visit-row',
      'juste sous le titre'
    );
    // Les messages émis (une actualisation météo peut réécrire la barre de statut juste après).
    await page.evaluate(() => {
      window.__said = [];
      const say = status;
      status = (t, ms) => {
        window.__said.push(t);
        say(t, ms);
      };
    });
    const said = () => page.evaluate(() => window.__said.join(' | '));
    await row.locator('.visit-btn').evaluate(b => b.click());
    await page.waitForFunction(() => SPOTS[0].visits.length === 1);
    const v = await page.evaluate(() => SPOTS[0].visits[0]);
    assert.equal(v.d, today);
    assert.ok(Number.isFinite(v.wx?.t), 'météo du moment gardée : ' + JSON.stringify(v));
    assert.equal(await row.locator('.visit-btn').innerText(), '✓ Vu aujourd’hui');
    assert.equal(await row.locator('.visit-btn').getAttribute('aria-pressed'), 'true');
    assert.match(await row.innerText(), /1 visite · ta première ici/);
    assert.match(await said(), /Visite notée/);
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('charly-spots-v1'))[0].visits[0].d),
      today,
      'enregistrée'
    );
    await row.locator('.visit-btn').evaluate(b => b.click());
    await page.waitForFunction(() => SPOTS[0].visits.length === 0);
    assert.equal(await row.locator('.visit-btn').innerText(), '📍 J’y suis');
    assert.match(await said(), /retirée/);

    // Un lieu à éviter n'a pas le bouton ; un spot déjà visité montre sa dernière visite.
    await page.evaluate(() => selectSpot(3));
    await page.waitForFunction(() => selected?.spotId === 'z');
    assert.equal(await page.locator('#place .visit-row').count(), 0);
    await page.evaluate(() => selectSpot(1));
    await page.waitForFunction(() => selected?.spotId === 'b');
    assert.match(await page.locator('#place .visit-row').innerText(), /Dernière visite\s*3 juillet 2026 · 1 visite/);

    // 3. Éditeur : les dates, ajout (pas dans le futur) et retrait ; modifier le nom ne perd pas les visites.
    await page.evaluate(() => Charly.editSpot('b'));
    await page.waitForFunction(() => document.getElementById('spotEditor')?.open);
    assert.deepEqual(await page.$$eval('#spotVisits .visit-date', c => c.map(e => e.textContent)), [
      '3 juillet 2026 ✕'
    ]);
    const pick = v =>
      page.locator('#spotVisitDate').evaluate((i, v) => {
        i.value = v;
        i.dispatchEvent(new Event('change'));
      }, v);
    await page.locator('#spotVisitAdd').click();
    await pick('2025-12-28');
    await pick('2999-01-01'); // refusée : dans le futur
    assert.equal(await page.locator('#spotVisits .visit-date').count(), 2);
    assert.match(await page.locator('#spotVisitsNote').innerText(), /2 visites · première le 28 décembre 2025/);
    await page.locator('#spotName').fill('Aire de Leucate plage');
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.deepEqual(await page.evaluate(() => SPOTS.find(x => x.id === 'b').visits.map(v => v.d)), [
      '2026-07-03',
      '2025-12-28'
    ]);
    await page.evaluate(() => Charly.editSpot('b'));
    await page.locator('#spotVisits .visit-x').first().click();
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => SPOTS.find(x => x.id === 'b').visits.length === 1);

    // 4. Mes spots : tri par visite (récente d'abord, jamais visités ensuite) et pastilles.
    await page.evaluate(
      () => document.getElementById('spotManager')?.open || document.getElementById('manageSpots').click()
    );
    await page.waitForFunction(() => document.getElementById('spotManager')?.open);
    await page.locator('#spotSortVisits').click();
    assert.equal(await page.locator('#spotSortVisits').getAttribute('aria-pressed'), 'true');
    const names = await page.$$eval('#spotList .spot-row strong', s => s.map(e => e.textContent));
    assert.deepEqual(names.slice(0, 3), ['Aire de Leucate plage', 'Col de Banyuls', 'Crique abritée']);
    const badges = await page.$$eval('#spotList .spot-row', r =>
      r.map(e => e.querySelector('.visit-seen')?.textContent)
    );
    assert.equal(badges[0], '📍 vu le 28 déc. 2025');
    assert.equal(badges[1], '📍 vu le 1 juin 2025');
    assert.equal(badges[2], '🆕 jamais visité');
    assert.equal(await page.evaluate(() => store.get('charly-spot-filters').sort), 'visits', 'choix gardé');
    await page.locator('#spotSortNear').click();
    assert.equal(
      await page.locator('#spotList .visit-seen.never').count(),
      0,
      '« jamais » : seulement en tri par visite'
    );
    await page.evaluate(() => document.getElementById('spotManager').close());

    // 5. GPS : à 110 m d'un spot, une proposition ; « Pas maintenant » = plus rien ce jour-là pour ce spot.
    await page.evaluate(() => Visits.suggest(42.951, 3.1, 15));
    await page.waitForSelector('.visit-bubble');
    assert.match(await page.locator('.visit-bubble').innerText(), /Tu es à Crique abritée \?\s*À 110 m/);
    assert.equal(await page.evaluate(() => SPOTS[0].visits.length), 0, 'rien de noté sans toi');
    await page.locator('.visit-bubble .visit-later').click();
    assert.equal(await page.locator('.visit-bubble').count(), 0);
    await page.evaluate(() => Visits.suggest(42.951, 3.1, 15));
    assert.equal(await page.locator('.visit-bubble').count(), 0, 'une fois par spot et par jour');
    // Trop loin, trop flou ou lieu à éviter : rien.
    await page.evaluate(() => {
      Visits.suggest(42.913, 3.05, 1500);
      Visits.suggest(42.45, 3.1, 10);
      Visits.suggest(42.7, 2.9, 10);
    });
    assert.equal(await page.locator('.visit-bubble').count(), 0);
    // Accepter note la visite.
    await page.evaluate(() => Visits.suggest(42.912, 3.05, 20));
    await page.locator('.visit-bubble .visit-btn').click();
    await page.waitForFunction(today => SPOTS.find(x => x.id === 'b').visits[0].d === today, today);
    assert.equal(await page.locator('.visit-bubble').count(), 0);

    // 6. Aire intégrée : « J'y suis » ouvre l'ajout du spot, visite du jour comprise.
    await page.evaluate(() => Charly.aires.load());
    const aire = await page.evaluate(() => {
      const p = Charly.aires.places.find(x => !Charly.aires.adopted(x));
      Charly.aires.detail(p);
      return p.name;
    });
    await page.locator('#airesDialog .visit-btn, dialog[open] .visit-btn').first().click();
    await page.waitForFunction(() => document.getElementById('spotEditor')?.open);
    assert.equal(await page.locator('#spotName').inputValue(), aire);
    assert.equal(await page.locator('#spotVisits .visit-date').count(), 1);
    await page.locator('#spotForm button[type=submit]').click();
    await page.waitForFunction(() => !document.getElementById('spotEditor')?.open);
    assert.equal(await page.evaluate(n => SPOTS.find(x => x.name === n).visits[0].d, aire), today);

    assert.deepEqual(errors, []);
    console.log('J’y suis (#202) : fiche, annulation, météo gardée, éditeur, GPX, tri, GPS, aire intégrée OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exit(1);
  }
})();
