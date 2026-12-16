// PNG de l'app + planche de contrôle de la girouette (piste A). Lancer après build-a.py :
//   node design/icones/render-a.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const assets = path.join(dir, '..', '..', 'app', 'src', 'main', 'assets');
const u = f => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
const logo = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(assets, 'icon.svg')).toString('base64');

const adaptive = (size, radius) =>
  `<div style="width:${size}px;height:${size}px;border-radius:${radius};overflow:hidden;position:relative;box-shadow:0 3px 10px rgba(0,0,0,.25)"><img src="${u('A-girouette.svg')}" style="position:absolute;width:${size * 1.5}px;left:${-size * 0.25}px;top:${-size * 0.25}px"></div>`;
const themed = (size, bg, fg) =>
  `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};overflow:hidden;position:relative"><div style="position:absolute;width:${size * 1.5}px;height:${size * 1.5}px;left:${-size * 0.25}px;top:${-size * 0.25}px;background:${fg};-webkit-mask:url(${u('A-girouette-mono.svg')}) center/contain no-repeat"></div></div>`;
const notif = size =>
  `<div style="width:${size}px;height:${size}px;background:#e8eaed;-webkit-mask:url(${u('A-girouette-notif.svg')}) center/contain no-repeat"></div>`;
const cap = t => `<div style="font:500 12px system-ui;color:#5b6875;margin-top:8px;text-align:center">${t}</div>`;
const cell = (x, t) => `<div style="display:grid;justify-items:center">${x}${cap(t)}</div>`;

const html = `<body style="margin:0;background:#f4f1ec;font-family:system-ui;color:#1c2733">
<div style="padding:26px 32px 6px"><div style="font:800 24px system-ui">Météo Charly · La girouette, version finale</div>
<div style="color:#5b6875;margin-top:4px">Flèche, mât et empennage épaissis · vitres et moyeux ajourés · même source pour toutes les déclinaisons</div></div>
<div style="display:flex;gap:30px;align-items:end;padding:22px 32px">
 ${cell(adaptive(170, '50%'), 'Cercle (Pixel)')}${cell(adaptive(170, '30%'), 'Squircle (Samsung)')}
 ${cell(themed(170, '#D6E3F7', '#21436B'), 'Thématique clair')}${cell(themed(170, '#1F2A38', '#B9D2F0'), 'Thématique sombre')}
</div>
<div style="display:flex;gap:34px;align-items:center;padding:16px 32px 28px;border-top:1px solid #e2dcd2">
 <div style="padding:18px 22px;border-radius:20px;background:linear-gradient(160deg,#3d5a80,#98c1d9 60%,#e0fbfc);display:flex;gap:18px;align-items:end">
  ${[64, 48, 36, 24].map(s => cell(adaptive(s, '50%'), s + ' px')).join('')}</div>
 <div style="padding:14px 20px;border-radius:16px;background:#202124;display:flex;gap:18px;align-items:center">
  ${[48, 24, 18].map(s => `<div style="display:grid;justify-items:center">${notif(s)}<div style="font:500 11px system-ui;color:#9aa0a6;margin-top:6px">${s} px</div></div>`).join('')}
  <div style="color:#e8eaed;font:13px system-ui;max-width:130px">Notification<br><span style="color:#9aa0a6">barre d’état</span></div></div>
 <div style="display:flex;align-items:center;gap:8px;background:#fff;border-radius:28px;padding:5px 18px 5px 5px;box-shadow:0 4px 14px rgba(0,0,0,.12)">
  <span style="width:40px;height:40px;border-radius:50%;overflow:hidden;display:block"><img src="${logo}" style="width:100%;height:100%"></span>
  <span style="color:#68869b;font-size:16px">Rechercher un lieu…</span></div>
</div></body>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 560 }, deviceScaleFactor: 2 });
  await p.setContent(html);
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(dir, 'planche-A-finale.png'), fullPage: true });
  for (const s of [192, 512]) {
    const q = await b.newPage({ viewport: { width: s, height: s } });
    await q.setContent(`<body style="margin:0"><img src="${logo}" style="width:${s}px;height:${s}px;display:block">`);
    await q.waitForTimeout(100);
    await q.screenshot({ path: path.join(assets, `icon-${s}.png`), omitBackground: true });
  }
  await b.close();
})();
