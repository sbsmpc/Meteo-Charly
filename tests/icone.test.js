'use strict';
// #77 : icônes conformes aux exigences de Google Play.
// Store : 512 × 512, PNG 32 bits (RVBA) sRGB, < 1 Mo, carré plein (ni arrondi ni ombre : Google les ajoute).
// Adaptative : calque avant et monochrome dans le cercle sûr de 66 dp (rayon 33 dp sur 108). Notification : blanc sur
// transparent.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f));

/** Blocs d'un PNG : [{ type, data }]. */
function chunks(buf) {
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'signature PNG');
  const out = [];
  for (let i = 8; i < buf.length;) {
    const len = buf.readUInt32BE(i);
    out.push({ type: buf.toString('latin1', i + 4, i + 8), data: buf.subarray(i + 8, i + 8 + len) });
    i += 12 + len;
  }
  return out;
}

(async () => {
  let failed = false,
    browser;
  try {
    // 1. Icône du Store, identique en français et en anglais.
    const png = read('fastlane/metadata/android/fr-FR/images/icon.png');
    assert.ok(png.equals(read('fastlane/metadata/android/en-US/images/icon.png')), 'même icône fr-FR et en-US');
    assert.ok(png.length < 1024 * 1024, 'moins de 1 Mo : ' + png.length);
    const c = chunks(png),
      ihdr = c[0].data;
    assert.equal(c[0].type, 'IHDR');
    assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4)], [512, 512], '512 × 512');
    assert.deepEqual([ihdr[8], ihdr[9]], [8, 6], '32 bits : 8 bits par canal, RVBA');
    assert.ok(c.some(x => x.type === 'sRGB') || c.some(x => x.type === 'iCCP'), 'profil sRGB (bloc sRGB ou iCCP)');

    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
    const page = await browser.newPage();
    const pixels = (src, size) =>
      page.evaluate(
        async ([src, size]) => {
          const i = new Image();
          i.src = src;
          await i.decode();
          const cv = document.createElement('canvas');
          cv.width = cv.height = size;
          const x = cv.getContext('2d');
          x.drawImage(i, 0, 0, size, size);
          return Array.from(x.getImageData(0, 0, size, size).data);
        },
        [src, size]
      );
    const uri = (f, type) => 'data:' + type + ';base64,' + read(f).toString('base64');

    // Carré plein : tous les pixels opaques, coins compris (pas d'arrondi ni d'ombre faits main).
    const store = await pixels(uri('fastlane/metadata/android/fr-FR/images/icon.png', 'image/png'), 512);
    let transparent = 0;
    for (let i = 3; i < store.length; i += 4) if (store[i] !== 255) transparent++;
    assert.equal(transparent, 0, 'icône du Store entièrement opaque');

    // 2. Calques avant et monochrome : rien hors du cercle sûr de 66 dp.
    const LIMIT = (33 / 108) * 1024;
    for (const f of ['A-girouette-fg.svg', 'A-girouette-mono.svg']) {
      const d = await pixels(uri('design/icones/' + f, 'image/svg+xml'), 1024);
      let r = 0;
      for (let y = 0; y < 1024; y++)
        for (let x = 0; x < 1024; x++)
          if (d[(y * 1024 + x) * 4 + 3] > 8) r = Math.max(r, Math.hypot(x + 0.5 - 512, y + 0.5 - 512));
      assert.ok(r > 0.7 * LIMIT, f + ' : calque non vide');
      assert.ok(r <= LIMIT, f + ' : rayon ' + ((r / 1024) * 108).toFixed(1) + ' dp > 33 dp');
    }

    // 3. Ressources Android : adaptative à trois couches, notification blanche.
    const adaptive = read('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml').toString();
    for (const layer of ['background', 'foreground', 'monochrome'])
      assert.match(adaptive, new RegExp('<' + layer + ' android:drawable="@drawable/ic_launcher_' + layer + '"'));
    assert.equal(adaptive, read('app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml').toString());
    const notify = read('app/src/main/res/drawable/ic_notify.xml').toString();
    assert.match(notify, /android:width="24dp" android:height="24dp"/);
    assert.deepEqual([...new Set(notify.match(/fillColor="[^"]+"/g))], ['fillColor="#FFFFFFFF"'], 'blanc uni');
    console.log('Icônes (#77) : Store 512 RVBA sRGB, zone sûre, adaptative, notification OK');
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser?.close();
    process.exitCode = failed ? 1 : 0;
  }
})();
