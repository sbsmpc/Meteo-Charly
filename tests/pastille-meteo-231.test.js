'use strict';
// #231 : Mes spots. La pastille dit qu'elle est la météo de maintenant ; les premiers spots sans prévision la reçoivent
// en arrière-plan (un envoi groupé) ; une ligne dit combien en ont, avec « Tout enregistrer » ; la ligne de visite
// montre la météo de ce jour-là quand elle est connue.
process.env.TZ = 'Europe/Paris';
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    const spots = [...Array(30)].map((_, i) => ({
      id: 's' + i,
      name: 'Spot ' + String(i).padStart(2, '0'),
      country: 'France',
      lat: 42 + i * 0.05,
      lon: 2 + i * 0.05,
      visits: i === 0 ? [{ d: '2024-01-14', wx: { t: 16.4, code: 0, wind: 8 } }] : i === 1 ? [{ d: '2024-02-01' }] : []
    }));
    await page.addInitScript(spots => {
      for (const k of ['charly-welcome-done', 'charly-loc-intro-done', 'charly-wx-intro-seen', 'charly-reduce-motion'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-second-intro-seen', 'true');
      localStorage.setItem('charly-spots-v1', JSON.stringify(spots));
    }, spots);
    let batches = [];
    page.on('request', r => {
      const u = new URL(r.url());
      if (u.hostname === 'api.open-meteo.com' && u.searchParams.get('daily')) {
        batches.push(u.searchParams.get('latitude').split(',').length);
      }
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded());
    // Rien en mémoire : on vide les prévisions, puis on ouvre Mes spots.
    await page.evaluate(() => cached.clear());
    batches = [];
    await page.click('#manageSpots');
    await page
      .waitForFunction(() => $('spotManager').open, null, { timeout: 5000 })
      .catch(e => {
        throw Error('pas de manager');
      });
    await page.waitForFunction(() => document.querySelectorAll('#spotList .spot-wx').length === 20, null, {
      timeout: 15000
    });
    assert.ok(batches.includes(20), 'un envoi groupé de 20 : ' + batches);
    assert.equal(await page.getAttribute('#spotList .spot-wx', 'title'), 'Météo de maintenant');
    assert.match(await page.locator('#spotWxNote').innerText(), /Météo de maintenant pour 20 spots sur 30/);
    // Alertes en pause (#165) : pas de « Tout enregistrer », les autres arrivent en faisant défiler.
    assert.equal(await page.locator('#spotWxNote button').count(), 0);
    assert.match(await page.locator('#spotWxNote').innerText(), /les autres arrivent en faisant défiler/);
    // La visite avec météo : « vu le 14 janv. 2024 · ☀️ 16° » ; sans météo : la date seule.
    const seen = await page.$$eval('#spotList .visit-seen', e => e.map(x => x.textContent));
    assert.ok(
      seen.some(t => /14 janv\. 2024 · ☀️ 16°$/.test(t)),
      seen.join(' | ')
    );
    assert.ok(
      seen.some(t => /1 févr\. 2024$/.test(t)),
      seen.join(' | ')
    );
    // En faisant défiler : les suivants reçoivent leur pastille.
    await page.evaluate(() => $('spotList').lastElementChild.scrollIntoView());
    await page.waitForFunction(() => document.querySelectorAll('#spotList .spot-wx').length === 30, null, {
      timeout: 15000
    });
    await page.waitForFunction(() => $('spotWxNote').hidden);
    // Écran Alertes ouvert : « Tout enregistrer » mène à Plus › Alertes › Hors connexion.
    await page.evaluate(() => {
      localStorage.setItem('charly-alerts-preview', 'true');
      cached.clear();
    });
    await page.reload();
    await page.waitForFunction(() => window.map && map.loaded());
    await page.evaluate(() => cached.clear());
    await page.click('#manageSpots');
    await page.waitForFunction(() => $('spotWxNote').querySelector('button'));
    assert.equal(await page.locator('#spotWxNote button').innerText(), '📥 Tout enregistrer');
    await page.click('#spotWxNote button');
    await page.waitForFunction(() => !$('alertsPaneOffline').hidden && $('travelDialog').open);
    assert.deepEqual(errors, []);
    console.log('✓ #231 Mes spots : pastille « maintenant », chargement groupé, couverture, météo des visites');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
