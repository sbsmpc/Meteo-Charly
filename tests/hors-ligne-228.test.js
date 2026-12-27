'use strict';
// #228 : sans réseau, une pastille permanente « 📴 Hors ligne · prévisions du … » ; la toucher explique ce qui marche.
// Réseau là mais météo muette : « ⚠️ Météo injoignable ». Au retour du réseau : elle s'efface.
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
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' }),
      page = await ctx.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      for (const k of ['charly-welcome-done', 'charly-loc-intro-done', 'charly-wx-intro-seen', 'charly-reduce-motion'])
        localStorage.setItem(k, 'true');
      localStorage.setItem('charly-second-intro-seen', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.loaded());
    const badge = () => page.evaluate(() => ($('netBadge').hidden ? null : $('netBadge').textContent));
    assert.equal(await badge(), null, 'en ligne : pas de pastille');

    // Plus de réseau.
    await page.evaluate(() => cached.set('x', { at: new Date(2026, 11, 26, 14, 5).getTime(), data: {} }));
    await ctx.setOffline(true);
    await page.waitForFunction(() => !$('netBadge').hidden);
    assert.match(await badge(), /^📴 Hors ligne · prévisions du /);
    assert.equal(await page.evaluate(() => Charly.net.offline), true);
    // Elle reste (pas un message qui s'efface).
    await page.waitForTimeout(1500);
    assert.notEqual(await badge(), null);
    // La toucher : ce qui marche, ce qui attend le réseau.
    await page.click('#netBadge');
    await page.waitForFunction(() => $('netInfo')?.open);
    assert.match(await page.locator('#netInfoTitle').innerText(), /Pas de réseau/);
    assert.equal(await page.locator('#netInfo li').count(), 6);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !$('netInfo').open);

    // Retour du réseau : elle s'efface.
    await ctx.setOffline(false);
    await page.waitForFunction(() => $('netBadge').hidden);

    // Réseau là, météo muette : « injoignable », jusqu'à la prochaine réponse.
    await page.evaluate(() => Charly.net.fail());
    assert.match(await badge(), /^⚠️ Météo injoignable/);
    await page.evaluate(() => Charly.net.ok());
    assert.equal(await badge(), null);
    assert.deepEqual(errors, []);
    console.log('✓ #228 hors ligne : pastille permanente, explication, retour du réseau, météo injoignable');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    if (failed) process.exitCode = 1;
  }
})();
