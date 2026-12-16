const {chromium}=require('playwright'),fs=require('fs');
const d=[['A-girouette','A · La girouette','Le coq des clochers remplacé par un van : la météo à l’ancienne, version vanlife. Silhouette sur soleil couchant.'],
['B-nuage-van','B · Le nuage-van','Un nuage qui a des roues : Charly voyage avec la météo. Effet verre, ciel méditerranéen, enjoliveurs-soleil.'],
['C-route-soleil','C · La route-soleil','Un « C » de Charly tracé par une route, sur un soleil festonné (formes expressives Material 3). Graphique, très lisible.']];
const u=f=>'data:image/svg+xml;base64,'+fs.readFileSync(f).toString('base64');
// Icône adaptative : seul le centre (72/108) est visible, puis masqué par le lanceur.
const adaptive=(k,size,radius)=>`<div style="width:${size}px;height:${size}px;border-radius:${radius};overflow:hidden;position:relative;box-shadow:0 4px 14px rgba(0,0,0,.25)"><img src="${u(k+'.svg')}" style="position:absolute;width:${size*1.5}px;left:${-size*.25}px;top:${-size*.25}px"></div>`;
const themed=(k,size)=>`<div style="width:${size}px;height:${size}px;border-radius:50%;background:#D6E3F7;overflow:hidden;position:relative"><div style="position:absolute;width:${size*1.5}px;height:${size*1.5}px;left:${-size*.25}px;top:${-size*.25}px;background:#21436B;-webkit-mask:url(${u(k+'-mono.svg')}) center/contain no-repeat;mask-mode:luminance;-webkit-mask-mode:luminance"></div></div>`;
const label=t=>`<div style="color:#fff;font:500 12px system-ui;text-align:center;margin-top:6px;text-shadow:0 1px 3px #0008">${t}</div>`;
let html=`<body style="margin:0;font-family:system-ui;background:#f4f1ec;color:#1c2733"><div style="padding:28px 32px 8px"><div style="font:800 26px system-ui">Météo Charly · trois pistes d’icône</div><div style="color:#5b6875;margin-top:4px">Simulation Android : masques des lanceurs, écran d’accueil, icône thématique (Android 13+) et petite taille.</div></div>`;
for(const [k,t,desc] of d){
 html+=`<div style="display:flex;gap:26px;align-items:center;padding:22px 32px;border-top:1px solid #e2dcd2">
 <div style="width:230px"><div style="font:800 19px system-ui">${t}</div><div style="color:#5b6875;font-size:13.5px;line-height:1.45;margin-top:6px">${desc}</div></div>
 ${adaptive(k,180,'50%')}${adaptive(k,180,'28%')}
 <div style="width:250px;height:180px;border-radius:22px;background:linear-gradient(160deg,#3d5a80,#98c1d9 60%,#e0fbfc);display:flex;gap:18px;align-items:center;justify-content:center">
   <div>${adaptive(k,58,'50%')}${label('Charly')}</div>
   <div>${themed(k,58)}${label('Thématique')}</div>
   <div style="display:grid;gap:10px;justify-items:center">${adaptive(k,32,'50%')}${adaptive(k,22,'50%')}</div>
 </div></div>`;}
html+='</body>';
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1120,height:760},deviceScaleFactor:2});await p.setContent(html);await p.waitForTimeout(300);
await p.screenshot({path:'planche-icones.png',fullPage:true});await b.close();})();
