'use strict';
// 3.9.1 : marqueur « Ma position » — médaillon assorti à l'icône (image chargée), pointe exactement sur la
// position, halo figé quand on réduit les animations, clic = météo de « Ma position ».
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
    const page = await browser.newPage({
        viewport: { width: 390, height: 820 },
        geolocation: { latitude: 43.6, longitude: 3.88 },
        permissions: ['geolocation']
      }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-view', JSON.stringify({ c: [3.88, 43.6], z: 11 }));
      localStorage.setItem('charly-reduce-motion', 'true');
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.click('#locate');
    await page.waitForSelector('.me-camper img');
    await page.waitForFunction(() => document.querySelector('.me-camper img').naturalWidth > 0);
    assert.match(await page.getAttribute('.me-camper img', 'src'), /me-van\.svg$/);
    await page.evaluate(() => map.jumpTo({ center: [3.88, 43.6], zoom: 11 }));
    await page.waitForTimeout(100);
    const m = await page.evaluate(() => {
      const el = document.querySelector('.me-camper'),
        r = el.getBoundingClientRect(),
        after = getComputedStyle(el, '::after'),
        pt = map.project(userMarker.getLngLat());
      return {
        tip: r.bottom - parseFloat(after.bottom), // bottom: -11px → la pointe dépasse de 11 px
        x: r.left + r.width / 2,
        pt: [pt.x, pt.y],
        round: getComputedStyle(el).borderRadius,
        pulse: getComputedStyle(el, '::before').animationName
      };
    });
    assert.ok(Math.abs(m.tip - m.pt[1]) <= 1.5, 'pointe ' + m.tip + ' / position ' + m.pt[1]);
    assert.ok(Math.abs(m.x - m.pt[0]) <= 1.5);
    assert.equal(m.round, '50%');
    assert.equal(m.pulse, 'none', 'halo figé avec « Réduire les animations »');

    await page.click('.me-camper');
    await page.waitForFunction(() => /Ma position/.test(document.body.textContent));
    assert.deepEqual(errors, []);
    console.log('Marqueur « Ma position » : image, pointe sur la position, animations réduites, clic OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
