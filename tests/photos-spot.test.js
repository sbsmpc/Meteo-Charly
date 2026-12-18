'use strict';
// #34 : jusqu'à 6 photos personnelles par spot, prises à l'appareil photo ou choisies dans la galerie,
// réduites (1600 px), réencodées en JPEG sans métadonnées, gardées sur l'appareil (IndexedDB).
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
    const context = await browser.newContext({ viewport: { width: 390, height: 820 }, timezoneId: 'Europe/Paris' });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await mockNetwork(page);
    await page.addInitScript(() => {
      localStorage.setItem('charly-reduce-motion', 'true');
      if (!localStorage.getItem('charly-spots-v1'))
        localStorage.setItem(
          'charly-spots-v1',
          JSON.stringify([
            { id: 's1', name: 'Plage des Pins', country: 'France', lat: 43.36, lon: 3.6 },
            { id: 's2', name: 'Col venté', country: 'France', lat: 43.5, lon: 3.7 }
          ])
        );
    });
    const url = 'http://127.0.0.1:' + server.address().port;
    await page.goto(url);
    await page.waitForFunction(() => window.map && map.getStyle() && Charly.photos);
    const open = async id => {
      await page.evaluate(id => selectSpot(SPOTS.findIndex(d => d.id === id)), id);
      await page.evaluate(() => setSheetMode('detail'));
    };
    const strip = page.locator('#place .photos');
    const thumbs = strip.locator('.photo-thumb');

    // Fiche vide : invitation discrète, deux boutons (appareil photo, galerie).
    await open('s1');
    await page.waitForFunction(() => document.querySelector('#place .photos .photos-head'));
    assert.match(await strip.innerText(), /Ajoute tes photos du spot[\s\S]*0 \/ 6/);
    assert.equal(await strip.locator('.photo-add').count(), 2);

    // Images d'essai : une grande PNG, et une JPEG portant un bloc EXIF (position GPS fictive).
    const samples = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 3000;
      c.height = 2000;
      const g = c.getContext('2d');
      g.fillStyle = '#1678bb';
      g.fillRect(0, 0, 3000, 2000);
      g.fillStyle = '#ffce54';
      g.fillRect(200, 200, 900, 600);
      const png = c.toDataURL('image/png').split(',')[1];
      const jpeg = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.7))).arrayBuffer());
      const tag = new TextEncoder().encode('Exif\0\0GPSLatitude 43.36 GPSLongitude 3.6'),
        app1 = new Uint8Array([0xff, 0xe1, 0, tag.length + 2, ...tag]),
        withExif = new Uint8Array([...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]);
      let s = '';
      for (const b of withExif) s += String.fromCharCode(b);
      return { png, exif: btoa(s) };
    });

    // Navigateur : la galerie ouvre un sélecteur de fichiers (plusieurs à la fois).
    const chooser = page.waitForEvent('filechooser');
    await strip.locator('.photo-add').nth(1).click();
    const fc = await chooser;
    assert.equal(fc.isMultiple(), true);
    await fc.setFiles([
      { name: 'grande.png', mimeType: 'image/png', buffer: Buffer.from(samples.png, 'base64') },
      { name: 'gps.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(samples.exif, 'base64') }
    ]);
    await page.waitForFunction(() => document.querySelectorAll('#place .photo-thumb').length === 2);
    const stored = await page.evaluate(async () => {
      const list = await Charly.photos.list('s1');
      return Promise.all(
        list.map(async r => {
          const bytes = new Uint8Array(await r.blob.arrayBuffer());
          return { type: r.blob.type, w: r.w, h: r.h, exif: new TextDecoder('latin1').decode(bytes).includes('Exif') };
        })
      );
    });
    assert.deepEqual(stored, [
      { type: 'image/jpeg', w: 1600, h: 1067, exif: false },
      { type: 'image/jpeg', w: 1600, h: 1067, exif: false }
    ]);
    assert.match(await strip.innerText(), /Mes photos[\s\S]*2 \/ 6/);

    // L'appareil photo, dans un navigateur : une seule image, caméra arrière proposée.
    const cam = page.waitForEvent('filechooser');
    await strip.locator('.photo-add').first().click();
    assert.equal((await cam).isMultiple(), false);

    // Six au plus : le surplus est refusé, les boutons d'ajout disparaissent.
    const added = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = c.height = 400;
      c.getContext('2d').fillRect(0, 0, 400, 400);
      const files = [];
      for (let i = 0; i < 6; i++) files.push(new File([await new Promise(ok => c.toBlob(ok))], i + '.png'));
      return Charly.photos.add('s1', files);
    });
    assert.equal(added, 4);
    await page.waitForFunction(() => document.querySelectorAll('#place .photo-thumb').length === 6);
    assert.equal(await strip.locator('.photo-add').count(), 0);
    assert.match(await page.locator('#status').innerText(), /6 photos au plus/);

    // La fiche se redessine (heure, météo) sans reconstruire le bandeau.
    const same = await page.evaluate(() => {
      const before = document.querySelector('#place .photos');
      renderPlace();
      return before === document.querySelector('#place .photos');
    });
    assert.equal(same, true);

    // Visionneuse : plein écran, suivante, retour Android la ferme sans fermer la fiche.
    await thumbs.first().click();
    const viewer = page.locator('dialog.photo-viewer');
    await viewer.waitFor();
    assert.equal(await viewer.locator('.photo-count').innerText(), '1 / 6');
    assert.equal(await viewer.locator('.photo-nav').first().isDisabled(), true);
    await viewer.locator('.photo-nav').nth(1).click();
    await page.waitForFunction(() => document.querySelector('.photo-viewer .photo-count').textContent === '2 / 6');
    assert.equal(await page.evaluate(() => charlyBack()), true);
    assert.equal(await viewer.isVisible(), false);
    assert.equal(await page.locator('#place').isVisible(), true);

    // Suppression, après confirmation dans l'app.
    await thumbs.nth(1).click();
    assert.equal(await viewer.locator('.photo-del').innerText(), '🗑️');
    assert.equal(await viewer.locator('.photo-del').getAttribute('aria-label'), 'Supprimer la photo');
    await viewer.locator('.photo-del').click();
    await page.locator('#askYes').click();
    await page.waitForFunction(() => document.querySelectorAll('#place .photo-thumb').length === 5);
    assert.equal(await viewer.locator('.photo-count').innerText(), '2 / 5');
    await viewer.locator('.photo-close').click();

    // Android : l'activité choisit, réduit, puis renvoie chaque image en base64.
    await page.evaluate(() => {
      window.picked = [];
      window.CharlyBridge = { pickPhotos: (s, n) => window.picked.push([s, n]), configureAlerts() {} };
    });
    await strip.locator('.photo-add').first().click();
    await page.waitForFunction(() => window.picked.length);
    assert.deepEqual(await page.evaluate(() => window.picked), [['camera', 1]]);
    await page.evaluate(async data => {
      charlyPhoto(JSON.stringify({ data, w: 3000, h: 2000 }));
      await charlyPhoto(JSON.stringify({ data, w: 3000, h: 2000 })); // une de trop
    }, samples.exif);
    await page.waitForFunction(() => document.querySelectorAll('#place .photo-thumb').length === 6);
    assert.equal(await page.evaluate(() => Charly.photos.count('s1')), 6);
    await page.evaluate(() => charlyPhotoNotice('Aucune application d’appareil photo.'));
    assert.match(await page.locator('#status').innerText(), /Aucune application d’appareil photo/);

    // Les photos restent après redémarrage ; un autre spot a les siennes (aucune).
    await page.reload();
    await page.waitForFunction(() => window.map && map.getStyle() && Charly.photos);
    await open('s1');
    await page.waitForFunction(() => document.querySelectorAll('#place .photo-thumb').length === 6);
    await open('s2');
    await page.waitForFunction(() => document.querySelector('#place .photos .photos-head'));
    assert.match(await strip.innerText(), /0 \/ 6/);

    // Lieu qui n'est pas un spot : pas de photos.
    await page.evaluate(() => selectPlace({ name: 'Ailleurs', lat: 44, lon: 4, kind: 'search' }));
    assert.equal(await strip.count(), 0);

    // Spot supprimé : photos gardées 30 jours (annulation, réimport), puis effacées.
    const left = await page.evaluate(async () => {
      const keep = SPOTS.slice();
      SPOTS.splice(0, SPOTS.length, ...keep.filter(s => s.id !== 's1'));
      const now = Date.now();
      await Charly.photos.cleanup(now);
      const a = await Charly.photos.count('s1');
      await Charly.photos.cleanup(now + 10 * 864e5);
      const b = await Charly.photos.count('s1');
      SPOTS.splice(0, SPOTS.length, ...keep); // le spot revient : la marque est levée
      await Charly.photos.cleanup(now + 20 * 864e5);
      SPOTS.splice(0, SPOTS.length, ...keep.filter(s => s.id !== 's1'));
      await Charly.photos.cleanup(now + 40 * 864e5);
      const c = await Charly.photos.count('s1');
      await Charly.photos.cleanup(now + 71 * 864e5);
      return [a, b, c, await Charly.photos.count('s1')];
    });
    assert.deepEqual(left, [6, 6, 6, 0]);

    assert.deepEqual(errors, []);
    console.log('Photos de spot (#34) : OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
