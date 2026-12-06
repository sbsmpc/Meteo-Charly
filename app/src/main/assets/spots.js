'use strict';
(() => {
const manager=$('spotManager'), editor=$('spotEditor');
let editing=null, picking=false, returnToManager=false, suppressClickUntil=0;
const notice=t=>{$('spotNotice').textContent=t;};
function persist(next){
  try{SpotData.save(next);}catch(e){notice('Stockage indisponible : modification non enregistrée.');return false;}
  const old=selected&&selected.kind==='spot'?selected.spotId:null;
  SPOTS.splice(0,SPOTS.length,...next);
  if(old){const i=SPOTS.findIndex(x=>x.id===old);if(i<0)closePlace();else{
    const d=SPOTS[i];selected={...selected,name:d.name,sub:'◆ '+d.country,lat:d.lat,lon:d.lon,index:i,spotId:d.id,description:d.description};store.set('charly-last-place',selected);
    if(stale(selected))fetchMany([selected]).then(draw).catch(()=>{});
  }}
  updateSpots();hideResults();draw();schedule();render();return true;
}
function render(){
  const countries=[...new Set(SPOTS.map(d=>d.country))].sort((a,b)=>a.localeCompare(b,'fr'));
  const select=$('spotCountryFilter'), previous=select.value;
  const options=[new Option('Tous les pays',''),...countries.map(c=>new Option(c+' ('+SPOTS.filter(d=>d.country===c).length+')',c))];
  select.replaceChildren(...options);select.value=countries.includes(previous)?previous:'';
  const q=norm($('spotSearch').value.trim()), filtered=SPOTS.filter(d=>(!select.value||d.country===select.value)&&(!q||norm(d.name+' '+d.country+' '+d.description).includes(q))).sort((a,b)=>a.country.localeCompare(b.country,'fr')||a.name.localeCompare(b.name,'fr'));
  $('spotCount').textContent=filtered.length+' / '+SPOTS.length+' spots';
  const list=$('spotList');list.replaceChildren();
  if(!filtered.length){list.append(h('p','muted',SPOTS.length?'Aucun spot trouvé.':'Bienvenue ! Ajoute ton premier spot ou importe un fichier GPX.'));return;}
  let country=null;
  for(const d of filtered){
    if(country!==d.country){country=d.country;list.append(h('h3','spot-group',country));}
    const row=h('div','spot-row'), main=btn('spot-main',null,()=>{
      manager.close();showSpots=true;store.set('charly-show-spots',true);applySpotsVisibility();selectSpot(SPOTS.findIndex(x=>x.id===d.id));
    },'Voir la météo de '+d.name);
    main.append(h('strong',null,d.name),h('small',null,d.lat.toFixed(6)+', '+d.lon.toFixed(6)));
    if(d.description)main.append(h('small','spot-desc',d.description));
    const actions=h('div','spot-row-actions');
    actions.append(btn('spot-mini','GPS',async()=>{
      const v=d.lat.toFixed(6)+', '+d.lon.toFixed(6);
      try{const ok=window.CharlyBridge?window.CharlyBridge.copy(v):(await navigator.clipboard.writeText(v),true);notice(ok?'Coordonnées copiées.':'Copie impossible.');}catch{notice('Copie impossible.');}
    },'Copier les coordonnées de '+d.name),btn('spot-mini','✎',()=>openEditor(d,true),'Modifier '+d.name),btn('spot-mini danger','✕',()=>{
      if(!confirm('Supprimer « '+d.name+' » ?'))return;
      if(persist(SPOTS.filter(x=>x.id!==d.id)))notice('Spot supprimé.');
    },'Supprimer '+d.name));
    row.append(main,actions);list.append(row);
  }
}
function openManager(){render();notice('');if(!manager.open)manager.showModal();}
function openEditor(d=null,fromManager=false){
  editing=d?.id||null;returnToManager=fromManager;
  $('spotEditorTitle').textContent=editing?'Modifier le spot':'Ajouter un spot';
  $('spotName').value=d?.name||'';$('spotCountry').value=d?.country||'';
  $('spotLat').value=d?.lat??'';$('spotLon').value=d?.lon??'';$('spotDescription').value=d?.description||'';
  $('spotError').textContent='';if(manager.open)manager.close();if(!editor.open)editor.showModal();
}
function closeEditor(){editor.close();picking=false;if(returnToManager)openManager();}
$('manageSpots').onclick=openManager;$('spotClose').onclick=()=>manager.close();
$('spotSearch').oninput=render;$('spotCountryFilter').onchange=render;
$('spotAdd').onclick=()=>openEditor(null,true);$('spotCancel').onclick=closeEditor;
editor.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
$('spotForm').onsubmit=e=>{
  e.preventDefault();
  const num=id=>{const v=$(id).value.trim().replace(',','.');return v?Number(v):NaN;};
  const d={id:editing||SpotData.id(),name:$('spotName').value,country:$('spotCountry').value,lat:num('spotLat'),lon:num('spotLon'),description:$('spotDescription').value};
  if(!SpotData.valid(d)){$('spotError').textContent='Renseigne un nom et des coordonnées valides (latitude ±90, longitude ±180).';return;}
  if(SpotData.duplicate(SPOTS.filter(x=>x.id!==editing),d)&&!confirm('Un spot existe déjà à ces coordonnées. Enregistrer quand même ?'))return;
  const n=SpotData.normalize(d,d.id),next=SPOTS.slice();
  const i=next.findIndex(x=>x.id===editing);if(i>=0)next[i]=n;else next.push(n);
  if(!persist(next)){$('spotError').textContent='Impossible de sauvegarder le spot.';return;}
  closeEditor();status('◆ Spot enregistré',2500);
};
$('spotGPS').onclick=()=>{
  if(!navigator.geolocation){$('spotError').textContent='Géolocalisation indisponible.';return;}
  $('spotError').textContent='Recherche de la position…';
  navigator.geolocation.getCurrentPosition(p=>{$('spotLat').value=p.coords.latitude.toFixed(7);$('spotLon').value=p.coords.longitude.toFixed(7);$('spotError').textContent='';},()=>{$('spotError').textContent='Position indisponible ou refusée.';},{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
};
$('spotMap').onclick=()=>{if(!map){$('spotError').textContent='Carte indisponible.';return;}editor.close();picking=true;status('Touche la carte pour choisir le spot. Retour pour annuler.');};
window.addSpotAt=(lat,lon,name='')=>openEditor({lat,lon,name},false);
window.editSpotById=id=>{const d=SPOTS.find(x=>x.id===id);if(d)openEditor(d,false);};
window.spotBack=()=>{if(picking){picking=false;status('');editor.showModal();return true;}if(editor.open){closeEditor();return true;}if(manager.open){manager.close();return true;}return false;};
window.installSpotMapActions=()=>{
  const el=map.getCanvas();let timer=null,start=null,pressed=false;
  function cancel(){clearTimeout(timer);timer=null;start=null;}
  el.addEventListener('pointerdown',e=>{
    if(picking||e.button!==0||start){cancel();return;}
    start={x:e.clientX,y:e.clientY};pressed=false;
    timer=setTimeout(()=>{
      if(!start)return;const r=el.getBoundingClientRect(),ll=map.unproject([start.x-r.left,start.y-r.top]);
      pressed=true;suppressClickUntil=Date.now()+900;cancel();window.addSpotAt(ll.lat,ll.lng);
    },650);
  });
  el.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>12)cancel();});
  for(const evt of ['pointerup','pointercancel','pointerleave'])el.addEventListener(evt,cancel);
  map.on('dragstart',cancel);map.on('zoomstart',cancel);
  map.on('click',e=>{
    if(!picking)return;picking=false;suppressClickUntil=Date.now()+300;
    $('spotLat').value=e.lngLat.lat.toFixed(7);$('spotLon').value=e.lngLat.lng.toFixed(7);status('');editor.showModal();
  });
  el.addEventListener('contextmenu',e=>{e.preventDefault();if(pressed||picking||editor.open)return;const r=el.getBoundingClientRect(),ll=map.unproject([e.clientX-r.left,e.clientY-r.top]);suppressClickUntil=Date.now()+900;window.addSpotAt(ll.lat,ll.lng);});
};
window.spotMapClickBlocked=()=>picking||Date.now()<suppressClickUntil||editor.open||manager.open;
$('spotImport').onclick=()=>{if(window.CharlyBridge?.importGPX)window.CharlyBridge.importGPX();else notice('Import disponible dans l’application Android.');};
$('spotExport').onclick=()=>{if(window.CharlyBridge?.exportGPX)window.CharlyBridge.exportGPX(SpotData.exportGPX(SPOTS));else notice('Export disponible dans l’application Android.');};
window.charlyImportGPX=text=>{
  try{
    const {points,invalid}=SpotData.parseGPX(text),next=SPOTS.slice();let added=0,dupes=0;
    for(const d of points){if(SpotData.duplicate(next,d)){dupes++;continue;}next.push(d);added++;}
    if(!points.length){notice('Aucun point GPX valide (waypoint) trouvé.');return;}
    if(added&&!persist(next))return;
    notice(added+' ajoutés · '+dupes+' doublons ignorés'+(invalid?' · '+invalid+' invalides':'')+'.');
  }catch(e){notice(e.message||'Import impossible.');}
};
window.charlyGPXNotice=notice;
})();
