'use strict';
// Banc de non-régression visuelle : `node tests/visual/snap.js <dossier assets> <nom>` capture une série d'états
// de l'application dans tests/visual/out/<nom>/ ; `node tests/visual/compare.js <nomA> <nomB>` compare au pixel près.
// Heure figée, réseau simulé, animations coupées : deux captures du même code doivent être identiques.
process.env.TZ = 'Europe/Paris';
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path');
const { mockNetwork, serve, launchArgs } = require('../mock-network');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../../app/src/main/assets')),
  name = process.argv[3] || 'current';
const out = path.join(__dirname, 'out', name),
  NOW = new Date('2026-12-16T10:30:00+01:00').getTime();
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
(async () => {
  const server = await serve(root),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: launchArgs });
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  let n = 0;
  async function session(viewport, theme, steps) {
    const page = await browser.newPage({
      viewport,
      timezoneId: 'Europe/Paris',
      reducedMotion: 'reduce',
      colorScheme: theme
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.setFixedTime(NOW);
    await mockNetwork(page, { now: NOW });
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      window.CharlyBridge = { configureAlerts() {}, appearance() {}, copy: () => true, navigate() {} };
    });
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.getStyle());
    await page.addStyleTag({
      content: '*{caret-color:transparent!important} .maplibregl-canvas,.sky-layer,#status{visibility:hidden}'
    });
    for (const [label, fn] of steps) {
      await fn(page);
      await page.waitForTimeout(350);
      await page.waitForFunction(() => !map.isMoving()); // la carte vole vers la fiche : attendre la fin
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(out, String(++n).padStart(2, '0') + '-' + label + '.png') });
    }
    if (errors.length) console.error('Erreurs JS :', errors);
    await page.close();
  }
  const spot = async p => {
    await p.evaluate(() => {
      selectSpot(SPOTS.findIndex(d => d.country === 'France'));
    });
    await p.waitForFunction(() => document.querySelector('#place .now'));
  };
  const clickClose = id => p => p.evaluate(i => document.getElementById(i).close(), id);
  const phone = { width: 390, height: 820 };
  await session(phone, 'light', [
    [
      'demarrage',
      async p => {
        await p.evaluate(() => map.jumpTo({ center: [3.0, 43.2], zoom: 8 }));
        await p.waitForTimeout(600);
      }
    ],
    ['fiche-compacte', spot],
    ['fiche-detaillee', p => p.locator('#sheetDetail').click()],
    [
      'fiche-defilee',
      p =>
        p.evaluate(() => {
          $('sheet').scrollTop = 400;
        })
    ],
    ['immersif', p => p.locator('#sheetImmersive').click()],
    [
      'recherche',
      async p => {
        await p.evaluate(() => closePlace());
        await p.locator('#query').fill('narb');
        await p.waitForTimeout(800);
      }
    ],
    [
      'menu',
      async p => {
        await p.locator('#query').fill('');
        await p.evaluate(() => {
          hideResults();
          $('query').blur();
          setSheetMode('compact');
        });
        await p.locator('#menuOpen').click();
      }
    ],
    [
      'calques',
      async p => {
        await clickClose('menuDialog')(p);
        await p.locator('#layerLegend').click();
      }
    ],
    [
      'vent',
      async p => {
        await p.locator('[data-mode=wind]').click();
      }
    ],
    ['energie', p => p.locator('#energyMode').click()],
    [
      'mes-spots',
      async p => {
        await p.locator('#weatherMode').click();
        await p.locator('#manageSpots').click();
      }
    ],
    ['editeur', p => p.locator('.spot-row-actions button').nth(2).click()],
    [
      'alertes',
      async p => {
        await p.locator('#spotCancel').click();
        await clickClose('spotManager')(p);
        await p.locator('#menuOpen').click();
        await p.locator('#travelOpen').click();
      }
    ],
    [
      'bouger',
      async p => {
        await clickClose('travelDialog')(p);
        await p.locator('#compareOpen').click();
        await p.waitForFunction(() => !document.querySelector('#moveVerdict').hidden, {}, { timeout: 30000 });
      }
    ],
    [
      'bouger-demain',
      async p => {
        await p.locator('#moveWhen [data-when="1"]').click();
        await p.waitForFunction(
          () => /demain/.test(document.querySelector('.move-here')?.textContent),
          {},
          { timeout: 30000 }
        );
      }
    ],
    [
      'contexte',
      async p => {
        await clickClose('compareDialog')(p);
        await spot(p);
        await p.locator('#sheetDetail').click(); // 3.7.4 : les actions sont dans le panneau détaillé
        await p.locator('#place button', { hasText: 'Actions du spot' }).click();
      }
    ],
    [
      'decouvrir',
      async p => {
        await p.evaluate(() => {
          for (const d of document.querySelectorAll('dialog[open]')) d.close();
          map.jumpTo({ center: [2.96, 42.267], zoom: 13 });
        });
        await p.locator('#activityMode').click();
        await p.waitForFunction(() => document.querySelectorAll('.discovery-pin').length > 0, {}, { timeout: 20000 });
        await p.waitForTimeout(800);
      }
    ],
    ['decouvrir-liste', p => p.locator('#discoveryListOpen').click()],
    [
      'services',
      async p => {
        await clickClose('discoveryDialog')(p);
        await p.evaluate(() => map.jumpTo({ center: [2.956, 42.263], zoom: 13 }));
        await p.locator('#waterMode').click();
        await p.locator('#waterSearch').click();
        await p.waitForFunction(() => document.querySelectorAll('.water-pin').length > 0, {}, { timeout: 20000 });
        await p.waitForTimeout(600);
      }
    ]
  ]);
  await session(phone, 'dark', [
    [
      'sombre-fiche',
      async p => {
        await p.evaluate(() => map.jumpTo({ center: [3.0, 43.2], zoom: 8 }));
        await spot(p);
        await p.locator('#sheetDetail').click();
      }
    ]
  ]);
  await session({ width: 1100, height: 760 }, 'light', [
    [
      'large-fiche',
      async p => {
        await p.evaluate(() => map.jumpTo({ center: [3.0, 43.2], zoom: 8 }));
        await spot(p);
        await p.locator('#sheetDetail').click();
      }
    ],
    ['large-spots', p => p.locator('#manageSpots').click()]
  ]);
  await browser.close();
  server.close();
  console.log(n + ' captures → ' + path.relative(process.cwd(), out));
})().catch(e => {
  console.error(e);
  process.exit(1);
});
