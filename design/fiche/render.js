'use strict';
// Image de présentation des fiches (1024 × 500, PNG sans transparence), en français et en anglais :
//   node design/fiche/render.js → fastlane/metadata/android/{fr-FR,en-US}/images/featureGraphic.png
// Gabarit : feature-graphic.html (#fr ou #en). Chromium : variable CHROMIUM, sinon celui de Playwright.
const { chromium } = require('playwright'),
  path = require('node:path');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || chromium.executablePath() }),
    page = await browser.newPage({ viewport: { width: 1024, height: 500 } }),
    page_url = 'file://' + path.join(__dirname, 'feature-graphic.html');
  for (const [lang, dir] of [
    ['fr', 'fr-FR'],
    ['en', 'en-US']
  ]) {
    await page.goto(page_url + '#' + lang);
    await page.reload();
    await page.waitForTimeout(300);
    const file = path.resolve(__dirname, '../../fastlane/metadata/android', dir, 'images/featureGraphic.png');
    await page.screenshot({ path: file, omitBackground: false, type: 'png' });
    console.log('✓ ' + path.relative(process.cwd(), file));
  }
  await browser.close();
})();
