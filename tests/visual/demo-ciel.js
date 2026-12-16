'use strict';
// Démo vidéo du Ciel vivant (3.6) : `node tests/visual/demo-ciel.js <terres.geojson> [dossier de sortie]`
// Une journée du 16 décembre de 6 h à 21 h, puis dézoom sur la ligne jour/nuit (voir demo-common.js).
const path = require('node:path');
const { startDemo } = require('./demo-common');

(async () => {
  const { setHour, run, still, finish, page } = await startDemo({
    land: path.resolve(process.argv[2] || ''),
    out: path.resolve(process.argv[3] || path.join(__dirname, 'out', 'demo-ciel')),
    now: new Date('2026-12-16T06:00:00+01:00').getTime(),
    view: { c: [2.7, 42.2], z: 5.45 }
  });
  await setHour(6);
  await page.waitForTimeout(500);
  await run(2.4);
  still('1-nuit-06h');
  for (let h = 7; h <= 21; h++) {
    await setHour(h);
    await run(h === 8 || h === 13 || h === 16 ? 1.6 : 0.6);
    if (h === 8) still('2-aube-08h');
    if (h === 13) still('3-midi-pluie-13h');
    if (h === 16) still('4-heure-doree-16h');
  }
  await run(0.8);
  still('5-nuit-21h');
  await setHour(17);
  await run(1.2);
  await page.evaluate(() => map.flyTo({ center: [2, 46], zoom: 3.6, duration: 3500 }));
  await run(4.6);
  still('6-terminateur-17h');
  await finish('ciel-vivant.mp4');
})();
