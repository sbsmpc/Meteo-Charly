'use strict';
// Compare deux séries de captures pixel par pixel (décodage PNG dans Chromium).
const { chromium } = require('playwright'),
  fs = require('node:fs'),
  path = require('node:path');
const [a, b] = process.argv.slice(2).map(n => path.join(__dirname, 'out', n));
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox'] }),
    page = await browser.newPage();
  let diffs = 0;
  for (const f of fs
    .readdirSync(a)
    .filter(f => f.endsWith('.png'))
    .sort()) {
    const fb = path.join(b, f);
    if (!fs.existsSync(fb)) {
      console.log('absent  ' + f);
      diffs++;
      continue;
    }
    const A = fs.readFileSync(path.join(a, f)),
      B = fs.readFileSync(fb);
    if (A.equals(B)) {
      console.log('égal    ' + f);
      continue;
    }
    const r = await page.evaluate(
      async ([x, y]) => {
        const load = s =>
          new Promise(ok => {
            const i = new Image();
            i.onload = () => ok(i);
            i.src = 'data:image/png;base64,' + s;
          });
        const [i1, i2] = await Promise.all([load(x), load(y)]);
        if (i1.width !== i2.width || i1.height !== i2.height) return { size: true };
        const px = img => {
          const c = new OffscreenCanvas(img.width, img.height),
            g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, img.width, img.height).data;
        };
        const d1 = px(i1),
          d2 = px(i2);
        let n = 0;
        for (let i = 0; i < d1.length; i += 4)
          if (d1[i] !== d2[i] || d1[i + 1] !== d2[i + 1] || d1[i + 2] !== d2[i + 2]) n++;
        return { n, total: d1.length / 4 };
      },
      [A.toString('base64'), B.toString('base64')]
    );
    // Bruit de rendu observé entre deux captures du même code : quelques pixels (anticrénelage). Seuil : 50 px.
    if (!r.size && r.n <= 50) {
      console.log('égal    ' + f + (r.n ? ' (' + r.n + ' px de bruit)' : ''));
      continue;
    }
    diffs++;
    console.log('DIFFÉRENT ' + f + ' ' + (r.size ? '(taille)' : r.n + ' px'));
  }
  await browser.close();
  console.log(diffs ? diffs + ' capture(s) différente(s)' : 'Captures identiques');
  process.exitCode = diffs ? 1 : 0;
})();
