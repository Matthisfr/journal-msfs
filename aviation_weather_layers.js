(()=>{'use strict';
const $=id=>document.getElementById(id), mapRef=()=>window.MSFSFlightMap?.aviationMap?.();
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nn=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const norm=x=>((x+180)%360+360)%360-180;
const LEVELS={0:['Sol','10m','2m'],100:['FL100','700hPa','700hPa'],200:['FL200','450hPa','450hPa'],300:['FL300','300hPa','300hPa'],350:['FL350','250hPa','250hPa'],400:['FL400','200hPa','200hPa']};
const OPTIONS=[['radar','◉','Radar animé'],['satellite','🛰️','Satellite IR'],['wind','💨','Vent'],['storm','⚡','Orages'],['turb','〰️','Turbulences'],['ice','❄️','Givrage'],['temp','🌡️','Temp.'],['pressure','◎','Isobares']];
const state={active:new Set(),map:null,groups:{},timers:{},grid:null,gridKey:'',gridRun:0,gridPending:null,sig:null,sigAt:0,sigPending:null,satAt:0,satPending:null,satTimes:{},status:{}};
const rel='https://journal-msfs-suivi-prive.bushypapaya16.chatgpt.site/api/aviation-sigmet';
const wms='https://view.eumetsat.int/geoserver/wms';
const satId={satellite:'mumi:worldcloudmap_ir108',lightning:'mtg_fd:li_afa'};
const selectedLevel=()=>Number($('avi-fl')?.value??350),selectedTime=()=>Date.now()+Number($('avi-offset')?.value||0)*3600000;
const utc=t=>new Date(t).toLocaleTimeString('fr-FR',{timeZone:'UTC',hour:'2-digit',minute:'2-digit'})+' UTC';
function report(k,m){state.status[k]=m;const box=$('avi-status');if(box)box.textContent=[...state.active].map(k=>state.status[k]).filter(Boolean).join(' · ')}
function has(k){return state.active.has(k)}
function group(name,z){const m=state.map;if(!m)return null;const pane='avi-'+name;if(!m.getPane(pane)){const el=m.createPane(pane);el.style.zIndex=String(z);if(name!=='sig')el.style.pointerEvents='none'}return pane}
function remove(k){const m=state.map,layer=state.groups[k];if(layer&&m)m.removeLayer(layer);delete state.groups[k]}
function setLayer(k,l){remove(k);if(l&&state.map){state.groups[k]=l;l.addTo(state.map)}}
async function json(url){const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),18000);try{const r=await fetch(url,{signal:ctrl.signal,credentials:'omit',cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(timeout)}}
function attach(){const m=mapRef();if(!m)return false;if(m===state.map)return true;state.map=m;m.on('moveend',()=>{if(modelOn()){clearTimeout(state.timers.move);state.timers.move=setTimeout(()=>model(),900)}});return true}
async function satelliteTimes(){
 if(state.satAt&&Date.now()-state.satAt<300000)return state.satTimes;
 if(state.satPending)return state.satPending;
 state.satPending=(async()=>{try{const r=await fetch(wms+'?service=WMS&version=1.3.0&request=GetCapabilities');if(!r.ok)throw Error('WMS');const xml=new DOMParser().parseFromString(await r.text(),'text/xml');for(const l of [...xml.getElementsByTagNameNS('*','Layer')]){const child=[...l.children],name=child.find(n=>n.localName==='Name')?.textContent;const d=child.find(n=>n.localName==='Dimension'&&n.getAttribute('name')==='time');if(name&&d&&Object.values(satId).includes(name))state.satTimes[name]=d.getAttribute('default')}state.satAt=Date.now();return state.satTimes}finally{state.satPending=null}})();return state.satPending
}
async function imagery(k){
 const toggle=k==='lightning'?'storm':'satellite';if(!has(toggle)){remove(k);return}if(!attach()){report(toggle,'En attente de la carte');return}
 report(toggle,k==='lightning'?'Chargement éclairs MTG…':'Chargement satellite…');
 let times={};try{times=await satelliteTimes()}catch(_){}
 if(!has(toggle))return;
 const time=times[satId[k]],p=group(k,k==='lightning'?365:325);
 const layer=L.tileLayer.wms(wms,{layers:satId[k],format:'image/png',transparent:true,version:'1.1.1',pane:p,opacity:k==='lightning'?.95:Number($('avi-sat-opacity')?.value??60)/100,maxNativeZoom:7,maxZoom:19,attribution:'Satellite © <a href="https://view.eumetsat.int/" target="_blank" rel="noopener">EUMETSAT</a>',...(time?{time}:{})});
 let good=0,bad=0;layer.on('loading',()=>{good=0;bad=0});layer.on('tileload',()=>good++);layer.on('tileerror',()=>bad++);layer.on('load',()=>{if(state.groups[k]!==layer)return;const msg=good?(k==='lightning'?'Éclairs MTG':'Satellite IR mondial')+' '+(time?utc(time):'dernière image')+(bad?' (partiel)':''):(k==='lightning'?'Éclairs MTG indisponibles':'Satellite IR indisponible');if(k==='lightning'){state.status.lightning=msg;updateStormStatus()}else report(toggle,msg)});setLayer(k,layer)
}
function updateStormStatus(){report('storm',[state.status.lightning,state.status.stormSig].filter(Boolean).join(' / '))}
function kind(f){const h=String(f.properties?.hazard||'').toUpperCase();return /TURB|MTW/.test(h)?'turb':/ICE|ICING/.test(h)?'ice':/TS|CONVECT|THUNDER/.test(h)?'storm':null}
function limits(f){const p=f.properties||{};return [nn(p.base??p.altitudeLow1),nn(p.top??p.altitudeHi1)]}
function valid(f,time,ft){const p=f.properties||{},a=Date.parse(p.validTimeFrom),b=Date.parse(p.validTimeTo),[lo,hi]=limits(f);return Number.isFinite(a)&&Number.isFinite(b)&&a<=time&&time<=b&&(ft==null||(lo==null||ft>=lo)&&(hi==null||ft<=hi))}
const hazardOn=()=>['storm','turb','ice'].some(has);
async function sigmets(){
 if(!hazardOn()){remove('sig');profile();return}
 if(state.sig&&Date.now()-state.sigAt<180000){drawSig();return}
 if(state.sigPending)return state.sigPending;
 ['turb','ice'].filter(has).forEach(k=>report(k,'SIGMET : chargement…'));state.status.stormSig='SIGMET : chargement…';if(has('storm'))updateStormStatus();
 state.sigPending=(async()=>{try{const d=await json(rel);if(d.type!=='FeatureCollection'||!Array.isArray(d.features))throw Error('invalid');state.sig=d;state.sigAt=Date.now();drawSig()}catch(_){state.sig=null;remove('sig');for(const k of ['turb','ice'].filter(has))report(k,'SIGMET indisponibles');state.status.stormSig='SIGMET indisponibles';if(has('storm'))updateStormStatus();profile()}finally{state.sigPending=null}})();return state.sigPending
}
const color={storm:'#ff8033',turb:'#dca2ff',ice:'#53dbff'};
function drawSig(){
 if(!attach()||!state.sig||!hazardOn())return;
 const at=selectedTime(),ft=selectedLevel()*100,features=state.sig.features.filter(f=>{const k=kind(f);return k&&has(k)&&valid(f,at,ft)});
 const p=group('sig',395);
 const label=k=>({storm:'Orage',turb:'Turbulences',ice:'Givrage'}[k]);
 const layer=L.geoJSON({type:'FeatureCollection',features},{pane:p,style:f=>({color:color[kind(f)],weight:2,fillOpacity:.17,dashArray:kind(f)==='turb'?'6 5':kind(f)==='ice'?'3 4':null}),onEachFeature:(f,l)=>{const a=f.properties,[lo,hi]=limits(f);l.bindPopup('<strong>'+safe(label(kind(f)))+' · SIGMET '+safe(a.seriesId)+'</strong><br>'+safe(a.firName||a.icaoId||'')+'<br>'+safe(lo==null?'Base ?':lo+' ft')+' – '+safe(hi==null?'Sommet ?':hi+' ft')+'<br>Validité '+safe(utc(a.validTimeFrom))+' → '+safe(utc(a.validTimeTo))+'<pre style="white-space:pre-wrap;max-width:290px">'+safe(a.rawSigmet||a.rawAirSigmet||'')+'</pre>');}});
 setLayer('sig',layer);
 for(const k of ['storm','turb','ice'].filter(has)){const count=features.filter(f=>kind(f)===k).length;const msg=count+' SIGMET '+label(k).toLowerCase()+' · '+utc(at)+(state.sig.partial?' (partiel)':'');if(k==='storm'){state.status.stormSig=msg;updateStormStatus()}else report(k,msg)}profile()
}
function insideRing(lon,lat,ring){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j],x=norm(a[0]-lon),y=norm(b[0]-lon);if(Math.abs(x-y)>180)continue;if((a[1]>lat)!==(b[1]>lat)&&0<(y-x)*(lat-a[1])/(b[1]-a[1])+x)hit=!hit}return hit}
function contains(f,lon,lat){const g=f.geometry;if(!g)return false;const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];return polys.some(p=>p.length&&insideRing(lon,lat,p[0])&&!p.slice(1).some(r=>insideRing(lon,lat,r)))}
function elapsed(v){const a=String(v||'').split(':').map(Number);return a.length===3&&a.every(Number.isFinite)?a[0]*3600+a[1]*60+a[2]:null}
function profile(){
 const el=$('avi-profile');if(!el)return;el.hidden=!hazardOn();if(el.hidden)return;
 if(!state.sig){el.textContent='SIGMET du profil : données indisponibles ou en cours de chargement.';return}
 const f=window.MSFSFlightMap?.context()?.flight,route=(f?.route_points||[]).filter(p=>nn(p.lat)!=null&&nn(p.lon)!=null&&nn(p.altitude_ft)!=null&&elapsed(p.time_total)!=null).sort((a,b)=>elapsed(a.time_total)-elapsed(b.time_total));
 const dep=Date.parse($('efb-departure-time')?.value);if(route.length<2||!Number.isFinite(dep)){el.textContent='SIGMET sur le profil : charge un OFP pour comparer les zones à l’altitude et à l’heure prévues.';return}
 const fs=state.sig.features.filter(x=>has(kind(x))),matches=new Map();for(let i=1;i<route.length;i++){const a=route[i-1],b=route[i],dt=elapsed(b.time_total)-elapsed(a.time_total),n=Math.max(1,Math.min(60,Math.ceil(dt/90)));for(let j=0;j<=n;j++){const q=j/n,lon=norm(Number(a.lon)+norm(Number(b.lon)-Number(a.lon))*q),lat=Number(a.lat)+(Number(b.lat)-Number(a.lat))*q,alt=Number(a.altitude_ft)+(Number(b.altitude_ft)-Number(a.altitude_ft))*q,t=dep+(elapsed(a.time_total)+dt*q)*1000;for(const x of fs){if(valid(x,t,alt)&&contains(x,lon,lat)){const p=x.properties,key=[kind(x),p.icaoId,p.seriesId].join('|');if(!matches.has(key))matches.set(key,{k:kind(x),t,alt,name:a.name||a.ident||'Route'})}}}}
 el.innerHTML='<strong>SIGMET sur le profil (OFP)</strong> '+(matches.size?[...matches.values()].map(q=>'<span style="color:'+color[q.k]+'">'+safe(OPTIONS.find(x=>x[0]===q.k)?.[2])+' · '+safe(q.name)+' · FL'+Math.round(q.alt/100)+' · '+safe(utc(q.t))+'</span>').join(''):'<span>Aucune intersection échantillonnée avec les bulletins sélectionnés.</span>')+'<small>Contrôle indicatif, ne garantit pas l’absence de danger.</small>'
}
const modelOn=()=>['wind','temp','pressure'].some(has);
function gridSpec(){const m=state.map,b=m.getBounds(),n=m.getSize().x<600?5:7,k=m.getSize().y<450?4:6;const west=b.getWest(),span=Math.min(360,b.getEast()-west),south=Math.max(-80,b.getSouth()),north=Math.min(80,b.getNorth());const points=[];for(let y=0;y<k;y++)for(let x=0;x<n;x++)points.push({lat:south+(north-south)*y/(k-1),lon:west+span*x/(n-1)});return {n,k,points}}
function hourKey(t){return new Date(Math.round(t/3600000)*3600000).toISOString().slice(0,13)+':00'}
async function model(){
 if(!modelOn()){remove('model');remove('pressure');return}if(!attach())return;
 const spec=gridSpec(),level=LEVELS[selectedLevel()]||LEVELS[350],hour=hourKey(selectedTime()),key=[level[0],hour,spec.n,spec.k,...spec.points.flatMap(p=>[p.lat.toFixed(1),p.lon.toFixed(1)])].join('|');
 if(state.grid&&key===state.gridKey){drawModel();return}if(state.gridPending===key)return;
 const run=++state.gridRun;state.gridPending=key;
 ['wind','temp','pressure'].filter(has).forEach(k=>report(k,'Modèle : chargement…'));
 const vars=['wind_speed_'+level[1],'wind_direction_'+level[1],'temperature_'+level[2],'pressure_msl'],qs=new URLSearchParams({latitude:spec.points.map(p=>p.lat.toFixed(3)).join(','),longitude:spec.points.map(p=>norm(p.lon).toFixed(3)).join(','),hourly:vars.join(','),wind_speed_unit:'kn',timezone:'GMT',forecast_days:'2'});
 try{const data=await json('https://api.open-meteo.com/v1/forecast?'+qs);if(run!==state.gridRun)return;if(!Array.isArray(data)||data.length!==spec.points.length)throw Error('grid');state.grid={...spec,level:level[0],hour,points:spec.points.map((p,i)=>{const h=data[i].hourly||{},j=h.time?.indexOf(hour)??-1;return {...p,wind:nn(h[vars[0]]?.[j]),direction:nn(h[vars[1]]?.[j]),temp:nn(h[vars[2]]?.[j]),pressure:nn(h[vars[3]]?.[j])}})};state.gridKey=key;drawModel()}
 catch(_){if(run===state.gridRun){remove('model');remove('pressure');['wind','temp','pressure'].filter(has).forEach(k=>report(k,'Modèle indisponible'))}}finally{if(run===state.gridRun)state.gridPending=null}
}
function contours(g){const values=g.points.map(p=>p.pressure).filter(v=>v!=null);if(!values.length)return [];const min=Math.max(880,Math.ceil(Math.min(...values)/4)*4),max=Math.min(1080,Math.floor(Math.max(...values)/4)*4),out=[];for(let h=min;h<=max;h+=4){for(let y=0;y<g.k-1;y++)for(let x=0;x<g.n-1;x++){const i=y*g.n+x,c=[g.points[i],g.points[i+1],g.points[i+g.n+1],g.points[i+g.n]];if(c.some(p=>p.pressure==null))continue;const p=[];for(let j=0;j<4;j++){const a=c[j],b=c[(j+1)%4];if((a.pressure<h)!==(b.pressure<h)){const t=(h-a.pressure)/(b.pressure-a.pressure);p.push([a.lat+(b.lat-a.lat)*t,a.lon+(b.lon-a.lon)*t])}}for(let j=0;j+1<p.length;j+=2)out.push({h,path:[p[j],p[j+1]]})}}return out}
function drawModel(){
 const g=state.grid;if(!g||!attach()||!modelOn())return;const icons=window.MSFSFlightWeatherIcons,mp=group('model',450),pp=group('pressure',380);const markerLayer=L.layerGroup(),pressureLayer=L.layerGroup();
 if(icons&&(has('wind')||has('temp')))for(const p of g.points){const a=has('wind')&&p.wind!=null&&p.direction!=null?icons.render('winds',p):'',b=has('temp')&&p.temp!=null?icons.render('temp',p):'';if(a||b)L.marker([p.lat,p.lon],{pane:mp,interactive:false,keyboard:false,icon:L.divIcon({className:'avi-model-marker',html:'<div>'+a+b+'</div>',iconSize:[80,70],iconAnchor:[40,35]})}).addTo(markerLayer)}
 if(has('pressure')){const seen=new Set();for(const line of contours(g)){L.polyline(line.path,{pane:pp,color:'#f9e08a',opacity:.8,weight:1.6,interactive:false}).addTo(pressureLayer);if(!seen.has(line.h)){seen.add(line.h);const [a,b]=line.path;L.marker([(a[0]+b[0])/2,(a[1]+b[1])/2],{pane:mp,interactive:false,keyboard:false,icon:L.divIcon({className:'avi-pressure-label',html:String(line.h),iconSize:[37,18],iconAnchor:[19,9]})}).addTo(pressureLayer)}}}
 setLayer('model',markerLayer);setLayer('pressure',pressureLayer);for(const k of ['wind','temp','pressure'].filter(has))report(k,(k==='pressure'?'Isobares MSL':g.level+' '+(k==='wind'?'vent':'temp.'))+' · modèle '+utc(g.hour+'Z'))
}
function syncRadar(){const b=$('avi-radar'),r=$('efb-radar');if(!b||!r)return;const on=r.checked;if(on)state.active.add('radar');else state.active.delete('radar');b.setAttribute('aria-pressed',String(on));const controls=$('avi-radar-controls');if(controls)controls.hidden=!on;const info=window.MSFSRainRadar?.info?.();if(info&&$('avi-radar-range')){$('avi-radar-range').max=Math.max(0,info.count-1);$('avi-radar-range').value=info.index;$('avi-radar-play').textContent=info.playing?'Ⅱ':'▶';$('avi-radar-hour').textContent=info.time?utc(info.time*1000):'—'}}
function toggle(k,on){if(on)state.active.add(k);else{state.active.delete(k);delete state.status[k]}$('avi-'+k)?.setAttribute('aria-pressed',String(on));if(k==='radar'){const r=$('efb-radar');if(r&&r.checked!==on){r.checked=on;r.dispatchEvent(new Event('change',{bubbles:true}))}syncRadar();return}
 if(k==='satellite'){$('avi-sat-controls').hidden=!on;if(on)imagery(k);else remove(k)}
 if(k==='storm'){if(on)imagery('lightning');else remove('lightning')}
 if(['storm','turb','ice'].includes(k)){if(hazardOn())sigmets();else{remove('sig');profile()}}
 if(['wind','temp','pressure'].includes(k)){if(modelOn())model();else{state.gridRun++;state.gridPending=null;remove('model');remove('pressure')}}
 report(k,on?state.status[k]||'Chargement…':'');
}
function mount(){
 const host=$('flight-efb-map-tools');if(!host||$('avi-panel'))return;host.classList.add('avi-weather-grid');
 const panel=document.createElement('section');panel.className='efb-panel avi-panel';panel.id='avi-panel';
 panel.innerHTML='<div class="efb-heading efb-palette-heading"><h3>Météo aéronautique</h3><span class="efb-wx-bulk"><button type="button" class="efb-wx-bulk-btn" data-avi-bulk="on">✓ <span>Tout activer</span></button><button type="button" class="efb-wx-bulk-btn" data-avi-bulk="off">× <span>Tout désactiver</span></button></span></div><div class="avi-buttons">'+OPTIONS.map(([id,icon,label])=>'<button type="button" class="avi-toggle" id="avi-'+id+'" data-avi="'+id+'" aria-pressed="false" title="'+safe(label)+'"><span aria-hidden="true">'+icon+'</span><small class="wx-tile-label">'+safe(label)+'</small></button>').join('')+'</div><div class="avi-settings"><label>Niveau <select id="avi-fl">'+Object.entries(LEVELS).map(([v,l])=>'<option value="'+v+'" '+(v==='350'?'selected':'')+'>'+l[0]+(v==='0'?'':' · '+l[1])+'</option>').join('')+'</select></label><label>Prévision <select id="avi-offset"><option value="0">Maintenant</option><option value="1">+1 h</option><option value="2">+2 h</option><option value="3">+3 h</option><option value="6">+6 h</option></select></label></div><div class="avi-radar-controls" id="avi-radar-controls" hidden><button type="button" id="avi-radar-play" aria-label="Lecture / pause du radar">▶</button><input id="avi-radar-range" type="range" min="0" max="0" value="0" aria-label="Image radar"><small id="avi-radar-hour">—</small></div><div class="avi-radar-controls" id="avi-sat-controls" hidden><label for="avi-sat-opacity">Opacité satellite</label><input id="avi-sat-opacity" type="range" min="20" max="90" value="60" aria-label="Opacité satellite"><small id="avi-sat-opacity-value">60 %</small></div><small id="avi-status" aria-live="polite"></small><small class="avi-source">Satellite IR mondial EUMETSAT (mosaïque 3 h, hors pôles) · éclairs MTG Europe/Afrique · SIGMET NOAA · Open-Meteo. Niveau météo approché par pression. Simulation uniquement.</small>';host.append(panel);
 const profilePanel=$('efb-profile-panel');if(profilePanel){const div=document.createElement('div');div.id='avi-profile';div.hidden=true;profilePanel.append(div)}
 panel.addEventListener('click',e=>{const b=e.target.closest('[data-avi]'),bulk=e.target.closest('[data-avi-bulk]');if(b){toggle(b.dataset.avi,!has(b.dataset.avi))}if(bulk)OPTIONS.forEach(([k])=>toggle(k,bulk.dataset.aviBulk==='on'))});
 $('avi-fl').onchange=$('avi-offset').onchange=()=>{if(modelOn())model();if(hazardOn())sigmets()};
 $('avi-sat-opacity').oninput=e=>{const v=Number(e.target.value);$('avi-sat-opacity-value').textContent=v+' %';state.groups.satellite?.setOpacity(v/100)};
 $('avi-radar-play').onclick=()=>window.MSFSRainRadar?.play?.();$('avi-radar-range').oninput=e=>window.MSFSRainRadar?.seek?.(Number(e.target.value));
 $('efb-radar')?.addEventListener('change',syncRadar);document.addEventListener('msfs:radar-frames',syncRadar);syncRadar();
 document.addEventListener('msfs:avi-map-ready',()=>{attach();if(has('satellite'))imagery('satellite');if(has('storm'))imagery('lightning');if(hazardOn())sigmets();if(modelOn())model()});
 document.addEventListener('msfs:flight-plan-change',profile);document.addEventListener('msfs:simbrief-live',profile);$('efb-departure-time')?.addEventListener('change',profile);
 attach();setInterval(()=>{if(document.hidden||location.hash!=='#meteo')return;if(has('satellite'))imagery('satellite');if(has('storm'))imagery('lightning');if(hazardOn())sigmets();if(modelOn())model()},5*60*1000);
}
document.addEventListener('DOMContentLoaded',mount);
})();
