'use strict';
// #232 : Mes goûts météo appris par saison, sur tout l'historique des visites (pas seulement six mois).
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const L = require('../app/src/main/assets/learn.js');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');

const NOW = Date.parse('2026-07-14T12:00:00Z');
const at = (y, m, d = 15) => Date.parse(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00`);
// Des hivers à 15°, des étés à 25°, sur plusieurs années ; rien depuis six mois en été.
const history = [];
for (const y of [2018, 2020, 2023]) {
  history.push({ at: at(y, 1), t: 14 }, { at: at(y, 2), t: 15 }, { at: at(y + 1, 12, 10), t: 16 });
  history.push({ at: at(y, 7), t: 24 }, { at: at(y, 8), t: 26 });
}
const tastes = { temp: 22, wind: 'normal' };

// 1. Logique pure.
assert.equal(L.seasonOf(at(2024, 12, 20)), 'winter');
assert.equal(L.seasonOf(at(2024, 3, 1)), 'spring');
assert.equal(L.seasonOf(at(2024, 8, 31)), 'summer');
assert.equal(L.seasonOf(at(2024, 11, 30)), 'autumn');
const by = L.seasons(history, NOW);
assert.deepEqual([by.winter.n, by.winter.t, by.summer.n, by.summer.t], [9, 15, 6, 24]);
assert.deepEqual(L.suggest(history, tastes, {}, NOW), {
  kind: 'season',
  value: { winter: 15, summer: 24 },
  n: 15,
  seasons: by
});
// Une seule saison connue : pas de proposition de saison.
assert.equal(
  L.suggest(
    history.filter(s => L.seasonOf(s.at) === 'winter'),
    tastes,
    {},
    NOW
  ),
  null
);
// Moins de 3° d'écart entre saisons : rien.
assert.equal(
  L.suggest(
    history.map(s => ({ ...s, t: 22 })),
    tastes,
    {},
    NOW
  ),
  null
);
// « Non merci » respecté ; déjà selon la saison : on compare à la saison en cours.
assert.equal(L.suggest(history, tastes, { season: { at: NOW - 10 * 864e5, answer: 'no' } }, NOW), null);
assert.equal(L.suggest(history, { temp: 24, wind: 'normal', bySeason: true }, {}, NOW), null, 'été : 24°, déjà juste');
assert.deepEqual(L.suggest(history, { temp: 20, wind: 'normal', bySeason: true }, {}, NOW), {
  kind: 'temp',
  value: 25,
  n: 6
});
// L'année écoulée compte double.
const recentWinter = [...Array(5)].map((_, i) => ({ at: NOW - (200 + i) * 864e5, t: 10 }));
assert.equal(L.seasons([...history, ...recentWinter], NOW).winter.t, 10);

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const now = new Date('2026-07-14T10:00:00+02:00');
    await page.clock.setFixedTime(now);
    await mockNetwork(page, { offset: 7200, now });
    const visits = history.map(s => ({ d: new Date(s.at).toISOString().slice(0, 10), wx: { t: s.t, wind: 8 } }));
    await page.addInitScript(visits => {
      for (const k of ['charly-welcome-done', 'charly-loc-intro-done', 'charly-wx-intro-seen', 'charly-reduce-motion'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-second-intro-seen', 'true');
      localStorage.setItem(
        'charly-spots-v1',
        JSON.stringify([{ id: 'h', name: 'Mon coin', country: 'France', lat: 43.4, lon: 3.6, visits }])
      );
    }, visits);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded());
    // La proposition, telle que Bouger l'affiche.
    await page.evaluate(() => {
      const el = $('moveTaste');
      CharlyLearn.offer(el, () => {});
    });
    assert.match(
      await page.locator('#moveTaste .taste-offer-text').textContent(),
      /^D’après tes 15 choix, sur toutes tes années de route : l’hiver plutôt 15°, l’été plutôt 24°\./
    );
    await page.evaluate(() => document.querySelector('#moveTaste .primary').click());
    const t = await page.evaluate(() => CharlyTastes.info());
    assert.deepEqual([t.bySeason, t.season, t.temp, t.seasons.winter], [true, 'summer', 24, 15]);
    // Réglages : les quatre saisons (sans valeur apprise : la température d'avant), et ce que Charly a noté.
    await page.evaluate(() => $('settingsDialog').showModal());
    await page.waitForFunction(() => !$('tasteSeasons').hidden);
    assert.match(
      await page.locator('#tasteSeasons').innerText(),
      /Selon la saison \(en ce moment : été\) · hiver 15° · printemps 22° · été 24° · automne 22°/
    );
    assert.equal(await page.locator('#tasteTempValue').innerText(), '24°');
    assert.match(await page.locator('#tasteLearned').innerText(), /Par saison : hiver 9 choix, autour de 15°/);
    // Le curseur règle la saison en cours ; « Une seule température » revient au réglage simple.
    await page.evaluate(() => {
      $('tasteTemp').value = 26;
      $('tasteTemp').dispatchEvent(new Event('change'));
    });
    assert.deepEqual(await page.evaluate(() => [CharlyTastes.info().temp, CharlyTastes.info().seasons.winter]), [26, 15]);
    await page.locator('#tasteSeasons button').click();
    assert.deepEqual(await page.evaluate(() => [CharlyTastes.info().bySeason, CharlyTastes.info().temp]), [false, 26]);
    assert.equal(await page.locator('#tasteSeasons').isHidden(), true);
    assert.deepEqual(errors, []);
    console.log('✓ #232 goûts par saison : tout l’historique, proposition, saison en cours, Réglages');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
