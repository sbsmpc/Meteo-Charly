'use strict';
// 3.6 : Ciel vivant — position du soleil, lumière de la carte selon l'heure, piste du curseur aux couleurs du ciel,
// vibration à chaque heure franchie, réglage on/off mémorisé, particules coupées avec « Réduire les animations ».
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const NOW = new Date('2026-12-16T10:30:00+01:00').getTime();

(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' }),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: NOW });
    await mockNetwork(page, { now: NOW });
    // #224 : décoché par défaut ; ce test l'allume (et vérifie le défaut sur une autre page).
    const fresh = await browser.newPage();
    await mockNetwork(fresh);
    await fresh.goto('http://127.0.0.1:' + server.address().port);
    await fresh.waitForFunction(() => typeof Charly === 'object' && Charly.sky);
    assert.deepEqual(await fresh.evaluate(() => [Charly.sky.enabled, $('skySetting').checked]), [false, false]);
    await fresh.close();
    await page.addInitScript(() => {
      if (localStorage.getItem('charly-sky') === null) localStorage.setItem('charly-sky', 'true');
      window.ticks = 0;
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, haptic: () => window.ticks++ };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.map && map.getStyle() && document.querySelector('.sky-light'));

    // Soleil : solstice d'été à midi UTC à Paris ≈ 64,6° ; minuit en décembre : nuit profonde ; équinoxe à l'équateur ≈ 90°.
    const alt = await page.evaluate(() => [
      Sky.altitude(Sky.sunAt(Date.UTC(2026, 5, 21, 12)), 48.85, 2.35),
      Sky.altitude(Sky.sunAt(Date.UTC(2026, 11, 16, 23)), 48.85, 2.35),
      Sky.altitude(Sky.sunAt(Date.UTC(2026, 2, 20, 12, 7)), 0, 0)
    ]);
    assert.ok(Math.abs(alt[0] - 64.6) < 1, 'solstice : ' + alt[0]);
    assert.ok(alt[1] < -50, 'minuit : ' + alt[1]);
    assert.ok(alt[2] > 88, 'équinoxe : ' + alt[2]);

    // Lumière : la nuit assombrit la carte, l'après-midi la laisse claire.
    const light = async h => {
      await page.evaluate(h => {
        const el = $('hour');
        el.value = h;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, h);
      await page.clock.runFor(2500);
      return page.evaluate(() => {
        const c = document.querySelector('.sky-light'),
          d = c.getContext('2d').getImageData(c.width >> 1, c.height >> 2, 1, 1).data;
        return [d[0], d[1], d[2]];
      });
    };
    const night = await light(2),
      day = await light(13);
    assert.ok(night[0] < 110 && night[2] > night[0], 'nuit bleutée : ' + night);
    assert.ok(Math.min(...day) > 170, 'après-midi clair : ' + day);

    // Vibration : une par heure franchie, aucune si l'heure ne change pas.
    const before = await page.evaluate(() => window.ticks);
    await page.evaluate(() => {
      const el = $('hour');
      for (const v of [14, 14, 15]) {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    assert.equal((await page.evaluate(() => window.ticks)) - before, 2);

    // Piste du curseur aux couleurs du ciel du jour.
    const track = await page.evaluate(() => $('hour').style.getPropertyValue('--hour-track'));
    assert.match(track, /^linear-gradient\(90deg,rgb\(/);

    // Particules : rien de dessiné avec « Réduire les animations ».
    await page.evaluate(() => document.body.classList.add('reduce-motion'));
    await page.clock.runFor(1500);
    const painted = await page.evaluate(() => {
      const c = document.querySelector('.sky-flow'),
        d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return true;
      return false;
    });
    assert.equal(painted, false, 'particules malgré « Réduire les animations »');

    // Réglage : coupé → calques masqués, piste d'origine, choix mémorisé.
    await page.evaluate(() => {
      $('skySetting').checked = false;
      $('skySetting').dispatchEvent(new Event('change'));
    });
    await page.clock.runFor(500);
    const off = await page.evaluate(() => ({
      hidden: [...document.querySelectorAll('.sky-layer')].every(c => c.hidden),
      track: $('hour').style.getPropertyValue('--hour-track'),
      stored: localStorage.getItem('charly-sky')
    }));
    assert.deepEqual(off, { hidden: true, track: '', stored: 'false' });

    assert.deepEqual(errors, []);
    console.log('Ciel vivant : soleil, lumière, vibration, piste, particules et réglage OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
