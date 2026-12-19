'use strict';
// 4.2 (#51, #52) : écran de localisation au premier lancement (autoriser, plus tard, refus, blocage) et carte qui
// s'ouvre sur la position quand elle est déjà autorisée.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('./mock-network');
const root = path.resolve(__dirname, '../app/src/main/assets');
const shots = process.env.CHARLY_SHOTS;
const HERE = { latitude: 44.2, longitude: 4.1 };

(async () => {
  const server = await serve(root),
    url = 'http://127.0.0.1:' + server.address().port,
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: launchArgs });
  let failed = false;
  const errors = [];
  /** Une page neuve, version publique (aucun spot). geo : 'grant' (autorisée d'avance), sinon simulée par `fake`. */
  async function open({ grant = false, fake = null, bridge = null, init = null } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Paris' });
    if (grant) {
      await ctx.grantPermissions(['geolocation']);
      await ctx.setGeolocation(HERE);
    }
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page, { loc: true });
    await page.route('**/destinations.js', r =>
      r.fulfill({ contentType: 'application/javascript', body: 'const destinations = [];' })
    );
    await page.addInitScript(
      ([fake, bridge, init]) => {
        localStorage.setItem('charly-reduce-motion', 'true');
        if (init) for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v);
        window.settingsOpened = 0;
        if (bridge) {
          // Pont Android simulé : l'état suit la réponse donnée à la dernière demande.
          window.locState = bridge;
          window.CharlyBridge = {
            configureAlerts() {},
            appearance() {},
            locationState: () => window.locState,
            openAppSettings: () => window.settingsOpened++
          };
        }
        if (fake)
          Object.defineProperty(Geolocation.prototype, 'getCurrentPosition', {
            value(ok, ko) {
              window.geoAsked = (window.geoAsked || 0) + 1;
              const answer = window.geoAnswer || fake;
              setTimeout(() => {
                if (answer.state) window.locState = answer.state;
                if (answer.code) ko({ code: answer.code, message: 'refus' });
                else ok({ coords: { latitude: answer.lat, longitude: answer.lon, accuracy: 30 } });
              }, answer.delay || 50);
            }
          });
      },
      [fake, bridge, init]
    );
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.getStyle());
    return { ctx, page };
  }
  const visible = (page, id) => page.locator('#' + id).isVisible();
  try {
    // 1. Premier lancement dans un navigateur : l'écran passe avant l'accueil ; « Plus tard » → « C'est noté ».
    let { ctx, page } = await open();
    await page.waitForSelector('#locIntro[open]');
    assert.equal(await visible(page, 'locAsk'), true);
    assert.equal(await page.evaluate(() => $('welcome').open), false, 'l’accueil attend');
    if (shots) await page.screenshot({ path: shots + '/localisation.png' });
    await page.locator('#locLater').click();
    assert.equal(await visible(page, 'locDenied'), true);
    assert.equal(await visible(page, 'locAsk'), false);
    assert.match(await page.locator('#locDenied').innerText(), /bouton ◎/);
    await page.locator('#locOk').click();
    assert.equal(await page.evaluate(() => $('locIntro').open), false);
    assert.equal(await page.evaluate(() => $('welcome').open), true, 'puis l’accueil des spots');
    await page.locator('#welcomeExplore').click();
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => $('locIntro').open || $('welcome').open), false, 'une seule fois');
    await ctx.close();

    // 2. Android, jamais demandé : « Autoriser » → position trouvée, carte sur toi, puis l'accueil.
    ({ ctx, page } = await open({ bridge: 'prompt', fake: { lat: 44.2, lon: 4.1, state: 'granted' } }));
    await page.waitForSelector('#locIntro[open]');
    await page.locator('#locAllow').click();
    await page.waitForFunction(() => !$('locIntro').open);
    await page.waitForFunction(() => selected?.kind === 'me');
    const me = await page.evaluate(() => ({ lat: selected.lat, marker: !!userMarker, ok: store.get('charly-geo-ok') }));
    assert.deepEqual(me, { lat: 44.2, marker: true, ok: true });
    assert.equal(await page.evaluate(() => $('welcome').open), true);
    await ctx.close();

    // 3. Premier refus (Android peut redemander) → écran « plus tard » ; Retour ferme pour de bon.
    ({ ctx, page } = await open({ bridge: 'prompt', fake: { code: 1, state: 'denied' } }));
    await page.waitForSelector('#locIntro[open]');
    await page.locator('#locAllow').click();
    await page.waitForFunction(() => !document.querySelector('#locDenied').hidden);
    assert.equal(await page.evaluate(() => window.charlyBack()), true);
    assert.equal(
      await page.evaluate(() => [$('locIntro').open, store.get('charly-loc-intro-done')]).then(String),
      'false,true'
    );
    await ctx.close();

    // 4. Refus définitif → écran « bloquée » qui ouvre les réglages de l'app.
    ({ ctx, page } = await open({ bridge: 'denied', fake: { code: 1, state: 'blocked' } }));
    await page.waitForSelector('#locIntro[open]');
    await page.locator('#locAllow').click();
    await page.waitForFunction(() => !document.querySelector('#locBlocked').hidden);
    if (shots) await page.screenshot({ path: shots + '/localisation-bloquee.png' });
    await page.locator('#locSettings').click();
    assert.deepEqual(await page.evaluate(() => [$('locIntro').open, window.settingsOpened]), [false, 1]);

    // 5. Plus tard, le bouton ◎ sans autorisation remontre l'explication ; si Android se tait, l'écran des réglages.
    await page.evaluate(() => $('welcome').open && $('welcomeExplore').click());
    await page.locator('#locate').click();
    await page.waitForFunction(() => $('locIntro').open && !document.querySelector('#locAsk').hidden);
    await page.locator('#locAllow').click();
    await page.waitForFunction(() => $('locIntro').open && !document.querySelector('#locBlocked').hidden);
    await page.locator('#locWithout').click();
    assert.equal(await page.evaluate(() => $('locIntro').open), false);
    await ctx.close();

    // 5 bis. Retours 4.3 : autorisation retirée dans les réglages d'Android après usage (l'app la croit bloquée,
    // Android redemande) : ◎ remontre l'explication, puis « Autoriser » retrouve la position.
    ({ ctx, page } = await open({
      bridge: 'blocked',
      fake: { lat: 44.2, lon: 4.1, state: 'granted' },
      init: { 'charly-loc-intro-done': 'true', 'charly-geo-ok': 'true', 'charly-welcome-done': 'true' }
    }));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => $('locIntro').open), false, 'pas d’écran au démarrage');
    await page.locator('#locate').click();
    await page.waitForFunction(() => $('locIntro').open && !document.querySelector('#locAsk').hidden);
    assert.equal(await page.evaluate(() => window.geoAsked || 0), 0, 'Android pas encore sollicité');
    await page.locator('#locAllow').click();
    await page.waitForFunction(() => !$('locIntro').open && selected?.kind === 'me');
    // Autorisée : ◎ ne montre plus d'écran.
    await page.locator('#locate').click();
    await page.waitForFunction(() => window.geoAsked === 2);
    assert.equal(await page.evaluate(() => $('locIntro').open), false);
    await ctx.close();

    // 6. #52 : position déjà autorisée → pas d'écran, et la carte s'ouvre sur toi (pas sur la dernière vue).
    ({ ctx, page } = await open({
      grant: true,
      init: { 'charly-view': JSON.stringify({ center: [2.35, 48.85], zoom: 9 }), 'charly-welcome-done': 'true' }
    }));
    await page.waitForFunction(() => selected?.kind === 'me', null, { timeout: 10000 });
    await page.waitForFunction(
      () => Math.abs(map.getCenter().lat - 44.2) < 0.3 && Math.abs(map.getCenter().lng - 4.1) < 0.3
    );
    assert.equal(await page.evaluate(() => $('locIntro').open), false, 'pas d’écran si déjà autorisée');
    await ctx.close();

    // 7. … sauf si tu as déjà bougé la carte avant que la position arrive.
    ({ ctx, page } = await open({
      bridge: 'granted',
      fake: { lat: 44.2, lon: 4.1, delay: 1500 },
      init: { 'charly-welcome-done': 'true', 'charly-loc-intro-done': 'true' }
    }));
    await page.mouse.move(200, 400);
    await page.mouse.down();
    await page.mouse.move(120, 330, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(() => window.geoAsked >= 1);
    await page.waitForTimeout(1800);
    assert.notEqual(await page.evaluate(() => selected?.kind), 'me', 'la carte bougée par toi reste où tu l’as mise');
    await ctx.close();

    assert.deepEqual(errors, []);
    console.log('Localisation : écran du premier lancement, refus, blocage, réglages, carte sur toi au démarrage OK');
  } catch (e) {
    failed = true;
    console.error(e, errors);
  } finally {
    await browser.close();
    server.close();
  }
  process.exitCode = failed ? 1 : 0;
})();
