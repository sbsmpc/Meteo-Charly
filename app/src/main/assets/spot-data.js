'use strict';
const SpotData = (() => {
  const KEY='charly-spots-v1';
  const clean=(s,n)=>String(s??'').trim().slice(0,n);
  function valid(d){return d&&typeof d.lat==='number'&&typeof d.lon==='number'&&Number.isFinite(d.lat)&&Number.isFinite(d.lon)&&Math.abs(d.lat)<=90&&Math.abs(d.lon)<=180&&clean(d.name,160);}
  function normalize(d,id){return {id:clean(d.id||id,100),name:clean(d.name,160),country:clean(d.country,80)||'Non renseigné',lat:d.lat,lon:d.lon,description:clean(d.description,4000)}}
  function load(seed){
    try{const raw=localStorage.getItem(KEY);if(raw!==null){const a=JSON.parse(raw);if(Array.isArray(a)&&a.every(valid))return a.map((d,i)=>normalize(d,'saved-'+i));}}catch{}
    const out=seed.filter(valid).map((d,i)=>normalize(d,'initial-'+i));
    try{save(out)}catch{}return out;
  }
  function save(a){localStorage.setItem(KEY,JSON.stringify(a));}
  function id(){return 'spot-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);}
  const duplicate=(a,d)=>a.some(x=>Math.abs(x.lat-d.lat)<=0.00001&&Math.abs(x.lon-d.lon)<=0.00001);
  const xml=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  function exportGPX(a){return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Météo Charly" xmlns="http://www.topografix.com/GPX/1/1" xmlns:charly="https://meteo-charly.local/gpx">\n'+a.map(d=>'<wpt lat="'+d.lat+'" lon="'+d.lon+'"><name>'+xml(d.name)+'</name><desc>'+xml(d.description)+'</desc><extensions><charly:country>'+xml(d.country)+'</charly:country></extensions></wpt>').join('\n')+'\n</gpx>';}
  function parseGPX(text){
    if(typeof text!=='string'||text.length>10000000||/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('Fichier GPX invalide ou trop volumineux.');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!=='gpx')throw Error('Ce fichier n’est pas un GPX valide.');
    const nodes=Array.from(doc.getElementsByTagNameNS('*','wpt'));if(nodes.length>10000)throw Error('Maximum 10 000 points par import.');
    const child=(n,name)=>Array.from(n.children).find(e=>e.localName===name)?.textContent||'';
    let invalid=0;const points=[];
    for(const n of nodes){const lat=n.getAttribute('lat'),lon=n.getAttribute('lon');const ext=Array.from(n.getElementsByTagNameNS('*','country'))[0];const d={name:child(n,'name')||'Spot importé',country:ext?.textContent||'Non renseigné',lat:lat==null||!lat.trim()?NaN:Number(lat),lon:lon==null||!lon.trim()?NaN:Number(lon),description:child(n,'desc')};if(valid(d))points.push(normalize(d,id()));else invalid++;}
    return {points,invalid};
  }
  return {load,save,id,valid,normalize,duplicate,exportGPX,parseGPX};
})();
