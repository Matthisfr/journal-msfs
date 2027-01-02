(() => {
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>v!=null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const fmt=(v,s='')=>num(v)==null?'—':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:0})+s;
const seconds=v=>typeof v==='string'&&/^\d+:\d+:\d+$/.test(v)?v.split(':').reduce((a,b)=>a*60+Number(b),0):null;
const duration=v=>v==null?'—':Math.floor(v/60)+' h '+String(Math.round(v%60)).padStart(2,'0');
const utc=v=>Number.isFinite(Date.parse(v))?new Date(v).toISOString().slice(0,16).replace('T',' ')+' UTC':'—';
const point=p=>p&&num(p.lat)!=null&&num(p.lon)!=null;
const nm=(a,b)=>{const r=Math.PI/180, x=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2;return 3440*2*Math.asin(Math.sqrt(Math.min(1,x)))};
const estimate=(a,b)=>Math.round(52+nm(a,b)*.12);
const context=()=>window.MSFSFlightMap?.context()||{};
const code=id=>$(id)?.value.trim().toUpperCase()||'';
const origin=()=>code('simbrief-departure'),dest=()=>code('simbrief-arrival');
const selected=()=>{const f=context().flight;return f?.origin?.icao===origin()&&f?.destination?.icao===dest()?f:null};
const fetchJson=async url=>{const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error(r.status);return r.json()};
let met={tafs:{},history:{}},owned=new Set(),latest=null,loaded=false,weatherPoints=[],forecastRun=0,forecastPendingKey='',lastRoute='',radarBusy=false,radarLayer=false;
const dataLoad=async()=>{if(loaded)return;loaded=true;await Promise.allSettled([
 fetchJson('flight_weather.json').then(x=>met=x),
 fetchJson('airports.json').then(x=>owned=new Set((Array.isArray(x)?x:x.airports||[]).map(a=>a.icao))),
 fetchJson('simbrief_last.json').then(x=>{if(!latest||Date.parse(x.generated_at)>=Date.parse(latest.generated_at))latest=x})
]);render();window.MSFSFlightMap?.refreshPopup()};
function departureDate(){const v=$('efb-departure-time')?.value;return v?new Date(v):new Date()}
function etaFor(code){const c=context().coordinates||{},f=selected(),t=departureDate().getTime();if(code===origin())return t;if(code===dest()&&point(c[origin()])&&point(c[dest()]))return t+(seconds(f?.block_time)??estimate(c[origin()],c[dest()])*60)*1000;return null}
const worldTafs={},tafLoads={},tafStatuses={};
const tafPartition=code=>code[0]<='M'?'a-m':'n-z';
function tafFor(code){const local=met.tafs?.[code],global=worldTafs[code];return global&&(!local||Date.parse(global.issued)>Date.parse(local.issued))?global:local}
function tafStatus(code){return tafStatuses[tafPartition(code)]||'idle'}
function ensureTAF(code){
 if(!/^[A-Z0-9]{4}$/.test(code))return;
 const key=tafPartition(code);if(tafLoads[key])return tafLoads[key];
 // The local inventory cache can be valid but older than the globally collected bulletin.
 tafStatuses[key]='loading';
 tafLoads[key]=fetchJson('taf_world_'+key+'.json').then(rows=>{
  const iso=n=>n?new Date(n*1000).toISOString():null;
  for(const [id,row] of Object.entries(rows)){
   if(!Array.isArray(row)||!Array.isArray(row[4]))continue;
   const [raw,i,f,t,segments]=row;
   worldTafs[id]={raw,issued:iso(i),from:iso(f),to:iso(t),segments:segments.map(([a,b,change,becoming,wind_dir,wind_kt,gust_kt,visibility_sm,wx,clouds])=>({from:iso(a),to:iso(b),change,becoming:iso(becoming),wind_dir,wind_kt,gust_kt,visibility_sm,wx,clouds:(clouds||[]).map(([cover,base_ft])=>({cover,base_ft}))}))};
  }
  tafStatuses[key]='ready';
 }).catch(()=>{tafStatuses[key]='error';delete tafLoads[key]}).finally(()=>{window.MSFSFlightMap?.refreshAirport(code);window.MSFSFlightMap?.refreshPopup();render()});
 return tafLoads[key];
}
function tafVisibility(value){
 const raw=String(value??'').trim().toUpperCase().replace(/SM$/,'');
 const more=raw.startsWith('P')||raw.endsWith('+'),less=raw.startsWith('M')||raw.endsWith('-');
 const s=raw.replace(/^[PM]/,'').replace(/[+-]$/,'').trim();
 if(!s)return null;
 const n=s.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
 const miles=n?(Number(n[1]||0)+Number(n[2])/Number(n[3])):Number(s);
 if(!Number.isFinite(miles)||miles<0)return null;
 const km=miles*1.609344;
 return {meters:km*1000,text:(more?'Au moins ':less?'Moins de ':'')+km.toLocaleString('fr-FR',{maximumFractionDigits:1})+' km'};
}
function tafSelection(code){const t=tafFor(code),when=etaFor(code)??Date.now();if(!t||when<Date.parse(t.from)||when>=Date.parse(t.to))return null;
 const seg=(t.segments||[]).filter(s=>!s.change||['FM','BECMG'].includes(s.change)).filter(s=>Date.parse(s.change==='BECMG'&&s.becoming?s.becoming:s.from)<=when).sort((a,b)=>Date.parse(a.change==='BECMG'&&a.becoming?a.becoming:a.from)-Date.parse(b.change==='BECMG'&&b.becoming?b.becoming:b.from));
 if(!seg.length)return null;const p=Object.assign({},...seg.map(s=>Object.fromEntries(Object.entries(s).filter(([k,v])=>v!=null&&(k!=='clouds'||v.length)))));
 const wind=p.wind_dir!=null&&p.wind_kt!=null?(String(p.wind_dir).toUpperCase()==='VRB'?'VRB':String(p.wind_dir).padStart(3,'0'))+String(p.wind_kt).padStart(2,'0')+(p.gust_kt?'G'+String(p.gust_kt).padStart(2,'0'):'')+'KT':'';
 const clouds=(p.clouds||[]).map(c=>c.cover+(num(c.base_ft)!=null?String(Math.round(c.base_ft/100)).padStart(3,'0'):'')).join(' ');
 const data=window.MSFSWeatherProfile?.parse([wind,p.wx,clouds].filter(Boolean).join(' '));if(!data)return null;
 const vis=tafVisibility(p.visibility_sm);if(vis)data.visibility=vis;
 // NOAA encodes CAVOK/9999 as 6+ statute miles. Preserve the lower bound,
 // and recover the exact 10 km convention when the raw bulletin establishes it.
 if(vis&&String(p.visibility_sm)==='6+'&&/\b(?:CAVOK|9999)\b/.test(t.raw||'')&&!/\bP?6SM\b/.test(t.raw||''))data.visibility={meters:10000,text:'10 km ou plus'};
 const temporary=(t.segments||[]).filter(s=>s.change&&!['FM','BECMG'].includes(s.change)&&Date.parse(s.from)<=when&&when<Date.parse(s.to));
 return {source:'taf',data,observedAt:Date.parse(t.issued),forecastLabel:new Date(when).toISOString().slice(0,16).replace('T',' ')+' UTC',reason:'Conditions dominantes prévues'+(temporary.length?' · variations temporaires possibles (voir bulletin)':''),when,temporary};
}
function tafBriefing(code,selection){
 const t=tafFor(code),status=tafStatus(code),eta=etaFor(code),when=eta??Date.now();
 const msg=status==='loading'?'⏳ Recherche du dernier TAF NOAA…':status==='error'?'Vérification mondiale indisponible : bulletin en cache conservé.':'';
 if(!t)return '<section class="efb-airport"><h4>TAF NOAA · '+esc(code)+'</h4><p role="status">'+esc(msg||'Aucun TAF disponible pour cet aéroport.')+'</p></section>';
 const valid=when>=Date.parse(t.from)&&when<Date.parse(t.to);
 const temporary=selection?.temporary||[];
 const extras=temporary.length?'<p><strong>Variations possibles à cette heure :</strong> '+temporary.map(s=>esc((s.change||'TEMPO')+' · '+[s.wx,...(s.clouds||[]).map(c=>c.cover+(num(c.base_ft)!=null?' '+c.base_ft+' ft':''))].filter(Boolean).join(' / '))).join(' · ')+'</p>':'';
 return '<section class="efb-airport"><h4>TAF NOAA · Bulletin original</h4>'+(msg?'<p role="status">'+esc(msg)+'</p>':'')+'<p><b>Émis :</b> '+esc(utc(t.issued))+'<br><b>Validité :</b> '+esc(utc(t.from))+' → '+esc(utc(t.to))+'<br><b>'+ (eta!=null?'Heure prévue':'Heure consultée')+' :</b> '+esc(utc(new Date(when).toISOString()))+'</p><pre class="wx-metar-raw">'+esc(t.raw)+'</pre>'+(valid?extras:'<p><strong>Pas de prévision couvrant cette heure.</strong> Bulletin conservé à titre informatif.</p>')+'</section>';
}
function airportDetails(code,hideTaf=false){
 const t=tafFor(code),eta=etaFor(code),parts=t?.segments?.filter(s=>eta!=null&&Date.parse(s.from)<=eta&&eta<Date.parse(s.to))||[];
 const airport=[selected()?.origin,selected()?.destination,...(selected()?.alternates||[])].find(a=>a?.icao===code);
 const h=met.history?.[code]||[];
 const segment=s=>'<div class="efb-forecast-segment"><b>'+esc(s.change||'Conditions dominantes')+'</b> · '+esc(utc(s.from))+' → '+esc(utc(s.to))+'<br>Vent '+esc(s.wind_dir??'—')+'° / '+esc(s.wind_kt??'—')+' kt'+(s.gust_kt?' · rafales '+esc(s.gust_kt)+' kt':'')+' · VIS '+esc(tafVisibility(s.visibility_sm)?.text||'—')+' '+esc(s.wx||'')+' '+(s.clouds||[]).map(c=>esc(c.cover)+' '+esc(c.base_ft??'')+' ft').join(' / ')+'</div>';
 return '<div class="efb-airport">'+(hideTaf?'':'<details open><summary>TAF · Prévision NOAA</summary>'+(eta!=null?'<p>Heure prévue : '+esc(utc(new Date(eta).toISOString()))+'</p>':'')+(parts.length?parts.map(segment).join(''):eta!=null?'<p>Pas de prévision couvrant cette heure.</p>':'')+(t?'<pre class="wx-metar-raw">'+esc(t.raw)+'</pre><small>Émis : '+esc(utc(t.issued))+' · Validité jusqu’à '+esc(utc(t.to))+'</small>':'<p>Aucun TAF local disponible dans le cache NOAA.</p>')+'</details>')+'<details><summary>Historique METAR ('+h.length+')</summary>'+(h.length?h.map(r=>'<p><small>'+esc(utc(r.observed_at))+'</small><br>'+esc(r.raw)+'</p>').join(''):'<p>Historique en cours de constitution.</p>')+'</details>'+(airport?'<p>OFP : altitude '+fmt(airport.elevation_ft,' ft')+' · TA '+fmt(airport.transition_altitude_ft,' ft')+' · TL '+fmt(airport.transition_level_ft,' ft')+' · piste prévue '+esc(airport.plan_rwy)+'</p>':'')+'<div class="efb-links"><a href="https://charts.navigraph.com/" target="_blank" rel="noopener">Navigraph ↗</a><a href="https://notams.aim.faa.gov/notamSearch/" target="_blank" rel="noopener">NOTAM ↗</a></div></div>';
}
window.MSFSFlightEFB={trackingPosition:setTrackingFlight,airportDetails,ensureTAF,hasTAF:code=>!!tafFor(code),tafSelection,tafBriefing,tafStatus};
function renderSummary(){
 const f=selected(),c=context().coordinates||{},a=origin(),b=dest(),available=latest?.state==='ok';
 const m=$('efb-summary');if(!m)return;
 m.innerHTML=f?'<div class="efb-route"><strong>'+esc(a)+'</strong><span>✈</span><strong>'+esc(b)+'</strong><small>'+esc((f.airline||'')+(f.flight_number||''))+' · '+esc(f.aircraft)+'</small></div><div class="efb-metrics">'+[
 ['Temps bloc',duration(seconds(f.block_time)==null?null:seconds(f.block_time)/60)],['En vol',duration(seconds(f.enroute_time)==null?null:seconds(f.enroute_time)/60)],['Distance',fmt(f.route_distance_nm,' NM')],['Croisière',num(f.altitude)!=null?'FL'+Math.round(Number(f.altitude)/100):'—'],['Dégagement',(f.alternates||[]).map(x=>x.icao).join(', ')||'—'],['Carburant départ',fmt(f.fuel?.ramp,' '+(f.fuel?.units||''))]
 ].map(([k,v])=>'<div><small>'+esc(k)+'</small><b>'+esc(v)+'</b></div>').join('')+'</div><p class="efb-muted">OFP SimBrief : '+esc(utc(f.generated_at))+' · SID '+esc(f.sid)+' · STAR '+esc(f.star)+'</p>':a&&b&&point(c[a])&&point(c[b])?'<div class="efb-route"><strong>'+esc(a)+'</strong> ✈ <strong>'+esc(b)+'</strong></div><p>'+fmt(nm(c[a],c[b]),' NM')+' direct · '+duration(estimate(c[a],c[b]))+' (estimation temps bloc)</p>':'<p class="efb-muted">Choisissez deux aéroports ou chargez le dernier OFP'+(available?' (aperçu enregistré : '+esc(latest.origin.icao)+' → '+esc(latest.destination.icao)+')':'')+'.</p>';
}
function renderFinder(){
 const target=$('efb-results');if(!target)return;
 const c=context(),a=c.coordinates?.[origin()];if(!point(a)){target.textContent='Choisissez un aéroport de départ.';return}
 const wanted=Number($('flight-duration')?.value||120),tol=Number($('efb-tolerance').value),length=Number($('efb-runway-min').value),cat=$('efb-category').value,country=$('efb-country').value.trim().toUpperCase(),own=$('efb-owned').checked;
 const records=(c.reports||[]).map(x=>{const p=c.coordinates?.[x.icao];if(!point(p)||x.icao===origin())return null;const runway=Math.max(0,...(c.runways?.[x.icao]||[]).filter(r=>!r.closed).map(r=>Number(r.length_m)||0));return {...x,p,runway,minutes:estimate(a,p),distance:nm(a,p)}}).filter(Boolean).filter(x=>Math.abs(x.minutes-wanted)<=tol&&(!own||owned.has(x.icao))&&(!length||x.runway>=length)&&(!cat||(!x.report?.approximate&&String(x.flight).toUpperCase()===cat))&&(!country||x.p.country_code===country)).sort((a,b)=>Math.abs(a.minutes-wanted)-Math.abs(b.minutes-wanted));
 target.innerHTML=records.slice(0,15).map(x=>'<button type="button" class="efb-result" data-efb-airport="'+esc(x.icao)+'"><b>'+esc(x.icao)+'</b><span>'+esc(x.p.name||x.name||'')+' · '+esc(x.p.country_code||'—')+'</span><small>'+duration(x.minutes)+' · '+fmt(x.distance,' NM')+' · '+(x.runway?fmt(x.runway,' m'):'piste inconnue')+' · '+esc(x.flight||'météo inconnue')+(x.report?.approximate?'*':'')+'</small></button>').join('')||'Aucune destination correspondant à ces filtres.';
 if(records.length>15)target.insertAdjacentHTML('beforeend','<small>'+records.length+' résultats · 15 les plus proches du temps choisi.</small>');
}
const WX_PALETTE=[
 {label:'Route',items:[['efb-waypoints','◇','Waypoints OFP']]},
 {label:'À l’altitude prévue',items:[['efb-clouds','☁️','Couverture nuageuse'],['efb-winds','💨','Vent'],['efb-temp','🌡️','Température'],['efb-humidity','💧','Humidité relative'],['efb-cold','❄️','Conditions froides et humides (indication seulement)']]},
 {label:'Surface',items:[['efb-precip','🌧️','Précipitations au sol'],['efb-storms','⛈️','Orages prévus / METAR'],['efb-radar','◉','Radar pluie (carte uniquement)']]}
];
function paletteBulk(){return '<span class="efb-wx-bulk" role="group" aria-label="Commandes de la palette"><button type="button" class="efb-wx-bulk-btn" data-wx-all="on" title="Tout activer" aria-label="Tout activer">✓ <span>Tout activer</span></button><button type="button" class="efb-wx-bulk-btn" data-wx-all="off" title="Tout désactiver" aria-label="Tout désactiver">× <span>Tout désactiver</span></button></span>';}
const WX_TILE_LABELS={'efb-waypoints':'Waypoints','efb-clouds':'Nuages','efb-winds':'Vent','efb-temp':'Temp.','efb-humidity':'Humidité','efb-cold':'Froid humide','efb-precip':'Pluie','efb-storms':'Orages','efb-radar':'Radar'};
function weatherPalette(mirror=false){
 return '<div class="efb-wx-palette" role="group" aria-label="Couches météo">'+WX_PALETTE.map(group=>{
  const items=group.items.filter(([id])=>!mirror||id!=='efb-radar');
  return items.length?'<div class="efb-wx-palette-group" role="group" aria-label="'+esc(group.label)+'"><span class="efb-wx-palette-label">'+esc(group.label)+'</span><div class="efb-wx-palette-buttons">'+items.map(([id,icon,label])=>mirror?'<button type="button" class="efb-wx-toggle" data-wx-toggle="'+id+'" aria-pressed="false" aria-label="'+esc(label)+'" title="'+esc(label)+'"><span aria-hidden="true">'+icon+'</span><small class="wx-tile-label" aria-hidden="true">'+WX_TILE_LABELS[id]+'</small></button>':'<label class="efb-wx-toggle" title="'+esc(label)+'"><input id="'+id+'" type="checkbox" aria-label="'+esc(label)+'" '+(id==='efb-waypoints'?'checked':'')+'><span aria-hidden="true">'+icon+'</span><small class="wx-tile-label" aria-hidden="true">'+WX_TILE_LABELS[id]+'</small></label>').join('')+'</div></div>':'';
 }).join('')+(mirror?'':'<button type="button" class="efb-wx-toggle efb-wx-refresh" id="efb-forecast" title="Actualiser les prévisions météo" aria-label="Actualiser les prévisions météo"><span aria-hidden="true">↻</span><small class="wx-tile-label" aria-hidden="true">Actualiser</small></button>')+'</div>';
}
function setPaletteAll(enabled,mirror){
 // The profile is a mirror of the route palette, except for map-only radar.
 const ids=WX_PALETTE.flatMap(group=>group.items.map(([id])=>id)).filter(id=>!mirror||id!=='efb-radar');
 const radarInput=$('efb-radar'),oldRadar=radarInput?.checked;
 ids.forEach(id=>{const input=$(id);if(input)input.checked=enabled});
 if(radarInput&&oldRadar!==radarInput.checked)radar(radarInput.checked);
 refreshPalette();
}
function refreshPalette(){
 syncPalette();overlay();renderProfile();if(forecastEnabled()&&!weatherPoints.length)forecast();
}
function syncPalette(){
 document.querySelectorAll('[data-wx-toggle]').forEach(button=>button.setAttribute('aria-pressed',String(!!$(button.dataset.wxToggle)?.checked)));
}
function forecastEnabled(){return ['efb-clouds','efb-winds','efb-temp','efb-humidity','efb-cold','efb-precip','efb-storms'].some(id=>$(id)?.checked)}
// Both the altitude graph and its weather rows use the same timeline.
const PROFILE_LEFT=90,PROFILE_RIGHT=750,PROFILE_WIDTH=780;
function profileFraction(p,maxT){
 const time=num(p.elapsedSec),fraction=num(p.fraction);
 return Math.max(0,Math.min(1,maxT>0&&time!=null?time/maxT:fraction??0));
}
function profileX(p,maxT){return PROFILE_LEFT+(PROFILE_RIGHT-PROFILE_LEFT)*profileFraction(p,maxT)}
function profileElapsed(s){const m=Math.max(0,Math.round((num(s)??0)/60));return '+'+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
function forecastSamples(f,a,b,orig,destination,total){
 const route=(f?.route_points||[]).filter(p=>point(p)&&seconds(p.time_total)!=null).map(p=>({...p,elapsedSec:seconds(p.time_total)})).sort((a,b)=>a.elapsedSec-b.elapsedSec);
 const track=(p,i,all)=>({...p,trackTrue:window.MSFSFlightWeatherIcons?.trackAt(all,i)??null});
 if(route.length<2){
  // Shortest longitude span for manual, indicative routes across the antimeridian.
  const dl=((Number(b.lon)-Number(a.lon)+540)%360)-180;
  const samples=Array.from({length:6},(_,i)=>({lat:Number(a.lat)+(b.lat-a.lat)*i/5,lon:((Number(a.lon)+dl*i/5+540)%360)-180,name:i===0?orig:i===5?destination:Math.round(i*20)+' %',elapsedSec:total*i/5,estimated:true}));
  return samples.map(track);
 }
 const end=Math.max(total,route.at(-1).elapsedSec,1);
 const first={...a,name:orig,altitude_ft:num(f?.origin?.elevation_ft),elapsedSec:0};
 const last={...b,name:destination,altitude_ft:num(f?.destination?.elevation_ft),elapsedSec:end};
 // Nearest actual OFP fix to each regularly spaced time, with minimum visual/time separation.
 const chosen=[first],sep=end*.085;
 for(let i=1;i<=6;i++){
  const target=end*i/7;
  const candidates=route.filter(p=>p.elapsedSec>=chosen.at(-1).elapsedSec+sep&&p.elapsedSec<=end-sep);
  const nearest=candidates.sort((a,b)=>Math.abs(a.elapsedSec-target)-Math.abs(b.elapsedSec-target))[0];
  if(nearest&&Math.abs(nearest.elapsedSec-target)<=end*.14)chosen.push(nearest);
 }
 chosen.push(last);
 const full=[first,...route,last];
 return chosen.map(q=>track(q,full.indexOf(q),full));
}
function profileGuides(maxT,altitudeY){
 if(!forecastEnabled())return '';
 return weatherPoints.map((p,i)=>{
  const x=profileX(p,maxT),alt=num(p.altitude_ft);
  return '<g data-profile-wx-key="'+i+'" class="efb-wx-guide"><title>'+esc((p.name||'Point')+' · '+profileElapsed(p.elapsedSec))+'</title><line x1="'+x+'" x2="'+x+'" y1="24" y2="249" stroke="#719bb7" stroke-width="1" stroke-dasharray="3 5" opacity=".65"/>'+(altitudeY&&alt!=null?'<circle cx="'+x+'" cy="'+altitudeY(alt)+'" r="3.5" fill="#e1f5ff" stroke="#1d5e83" stroke-width="1.5"/>':'')+'</g>';
 }).join('');
}
function profilePointAltitude(p){return num(p.altitude_ft)!=null?fmt(p.altitude_ft,' ft'):'— ft'}
function profileWeather(maxT){
 if(!forecastEnabled())return '';
 if(!weatherPoints.length)return '<div class="efb-profile-weather efb-wx-aligned"><small>Prévision en attente ou indisponible.</small></div>';
 const position=p=>(profileFraction(p,maxT)*100).toFixed(4);
 const guides=weatherPoints.map((p,i)=>'<i class="efb-wx-column-line" data-profile-wx-key="'+i+'" style="left:'+position(p)+'%" aria-hidden="true"></i>').join('');
 const definitions=[['efb-clouds','Nuages','☁️','clouds',p=>num(p.cloud)>10],['efb-winds','Vent','💨','winds',p=>num(p.wind)!=null],['efb-temp','Temp.','🌡️','temp',p=>num(p.temp)!=null],['efb-humidity','Humidité','💧','humidity',p=>num(p.humidity)!=null],['efb-cold','Froid + humide','❄️','cold',p=>p.coldHumid===true],['efb-precip','Pluie/neige sol','🌧️','precip',p=>num(p.precip)>0],['efb-storms','Orages zone','⛈️','storms',p=>[95,96,99].includes(p.wxCode)]];
 const pointRow='<div class="efb-profile-wx-row efb-wx-points-row"><span>Point</span><div>'+guides+weatherPoints.map((p,i)=>'<button type="button" class="efb-wx-point" data-profile-wx-key="'+i+'" style="left:'+position(p)+'%" title="'+esc((p.name||'Point')+' · '+profileElapsed(p.elapsedSec)+' · Altitude OFP : '+profilePointAltitude(p))+'"><b>'+esc(p.name||('Point '+(i+1)))+'</b><small>'+esc(profileElapsed(p.elapsedSec))+'</small><small class="efb-wx-point-altitude">'+esc(profilePointAltitude(p))+'</small></button>').join('')+'</div></div>';
 const rows=definitions.filter(([id])=>$(id)?.checked).map(([id,label,icon,kind,filter])=>'<div class="efb-profile-wx-row"><span>'+label+'</span><div>'+guides+weatherPoints.map((p,i)=>filter(p)?'<span class="efb-wx-symbol '+kind+'" data-profile-wx-key="'+i+'" style="left:'+position(p)+'%" title="'+esc((p.name||'Point')+' · '+(kind==='winds'?window.MSFSFlightWeatherIcons?.relativeLabel(p)||label:window.MSFSFlightWeatherIcons?.label(kind,p)||label)+' · '+p.detail)+'">'+((kind==='winds'?window.MSFSFlightWeatherIcons?.profileWind(p):window.MSFSFlightWeatherIcons?.render(kind,p))||(kind==='precip'&&p.snow?'🌨️':icon))+'</span>':'').join('')+'</div></div>').join('');
 return '<div class="efb-profile-weather efb-wx-aligned">'+pointRow+rows+($('efb-winds')?.checked?'<div class="efb-relative-legend"><span class="efb-relative-head">← Face</span><span class="efb-relative-tail">Arrière →</span><span class="efb-relative-cross">Travers G/D (provenance)</span><span>par rapport à la route vraie →</span></div>':'')+'<div class="efb-profile-wx-info" id="efb-profile-wx-info" aria-live="polite">Touchez un repère pour les détails météo du point. Temps écoulé depuis le départ.</div><small>Open-Meteo · Vent, température, humidité et couverture nuageuse interpolés à l’altitude OFP lorsque disponible. Altitude OFP assimilée à hauteur MSL (approximation). Près du sol : données 2/10 m et nuages bas. Pluie/neige, orages et radar : surface/zone, pas à l’altitude du vol. Froid + humide : simple indicateur, pas un diagnostic de givrage. Vent du profil relatif au trajet (départ à gauche, arrivée à droite).</small></div>';
}
function selectProfileWeatherPoint(key){
 const p=weatherPoints[Number(key)],box=$('efb-profile'),info=$('efb-profile-wx-info');if(!p||!box||!info)return;
 for(const el of box.querySelectorAll('[data-profile-wx-key]'))el.classList.toggle('efb-wx-selected',el.dataset.profileWxKey===String(key));
 const wind=window.MSFSFlightWeatherIcons?.relativeLabel(p)||'Vent '+fmt(p.wind,' kt');
 info.textContent=(p.name||'Point')+' · '+profileElapsed(p.elapsedSec)+' · '+(p.estimated?'position indicative · ':'')+'Altitude prévue '+profilePointAltitude(p)+' · '+p.levelLabel+' · Nuages '+fmt(p.cloud,'%')+' ('+p.cloudSource+') · '+wind+' · Temp. '+fmt(p.temp,' °C')+' · Humidité '+fmt(p.humidity,'%')+(p.coldHumid?' · Conditions froides et humides (indicatives)':'')+' · Précip. au sol '+(num(p.precip)==null?'—':Number(p.precip).toLocaleString('fr-FR',{maximumFractionDigits:2})+' mm')+' · '+p.detail;
}
function profileCanvasOpen(){return '<div class="efb-profile-scroll'+(forecastEnabled()&&weatherPoints.length?' efb-profile-has-weather':'')+'"><div class="efb-profile-canvas">'}
const profileCanvasClose='</div></div>';
let trackingFlight=null,trackingModel=null;
function projectTracking(f,model){
 if(!f||!model||f.origin!==model.origin||f.destination!==model.destination)return null;
 const pts=model.points;
 const rad=Math.PI/180,lonDelta=(a,b)=>((a-b+540)%360)-180;
 let best=null,total=0;
 for(let i=1;i<pts.length;i++){
  const a=pts[i-1],b=pts[i],scale=Math.cos((Number(a.lat)+Number(b.lat)+Number(f.lat))/3*rad);
  const ax=lonDelta(Number(a.lon),Number(f.lon))*60*scale,ay=(Number(a.lat)-Number(f.lat))*60;
  const dx=lonDelta(Number(b.lon),Number(a.lon))*60*scale,dy=(Number(b.lat)-Number(a.lat))*60,len=Math.hypot(dx,dy);
  if(len<.001)continue;
  const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(len*len))),dist=Math.hypot(ax+t*dx,ay+t*dy);
  if(!best||dist<best.dist)best={dist,along:total+t*len,elapsed:a.t+t*(b.t-a.t)};
  total+=len;
 }
 if(!best||best.dist>30||!total)return null;
 return {...best,progress:best.along/total};
}
function drawTracking(){
 const g=$('efb-tracking-marker');if(!g)return null;g.replaceChildren();
 const f=trackingFlight,m=trackingModel,p=projectTracking(f,m);if(!p||num(f.altitude_ft)==null)return null;
 const x=profileX({elapsedSec:p.elapsed},m.maxT),y=Math.max(12,Math.min(220,220-190*Number(f.altitude_ft)/m.maxH));
 const svg='http://www.w3.org/2000/svg',create=(type,attrs)=>{const e=document.createElementNS(svg,type);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e};
 g.append(create('line',{x1:x,x2:x,y1:y,y2:220,stroke:'#ffda66','stroke-dasharray':'4 4',opacity:.7}));
 const dot=create('circle',{cx:x,cy:y,r:6,fill:'#ffda66',stroke:'#182c40','stroke-width':2});if(f.stale)dot.setAttribute('opacity','.45');g.append(dot);
 const label=create('text',{x:x>690?x-9:x+9,y:Math.max(14,y-10),'text-anchor':x>690?'end':'start',class:'si-profile-live-label'});label.textContent=(f.stale?'Dernière pos. ':'✈ ')+Math.round(f.altitude_ft).toLocaleString('fr-FR')+' ft';g.append(label);
 const title=create('title',{});title.textContent='Position SI projetée sur le trajet OFP (écart '+p.dist.toFixed(1)+' NM)';g.append(title);return p.progress;
}
function setTrackingFlight(f){trackingFlight=f;return drawTracking()}
function renderProfile(){
 trackingModel=null;
 const box=$('efb-profile');if(!box)return;
 const a=origin(),b=dest(),coords=context().coordinates||{};
 const matches=latest?.state==='ok'&&latest.origin?.icao===a&&latest.destination?.icao===b;
 // Ne jamais présenter le dernier OFP comme le profil d'un autre trajet.
 const current=selected()||(matches?latest:null);
 const preview=!a&&!b&&latest?.state==='ok';
 const f=current||(preview?latest:null);
 const pts=(f?.route_points||[]).filter(p=>num(p.altitude_ft)!=null&&seconds(p.time_total)!=null).sort((a,b)=>seconds(a.time_total)-seconds(b.time_total));
 const openButton='<button type="button" data-efb-load-profile>Charger le dernier OFP</button>';
 if(pts.length<2){
  if(a&&b&&a!==b&&point(coords[a])&&point(coords[b])){
   box.innerHTML='<div class="efb-profile-heading"><b>'+esc(a)+' → '+esc(b)+'</b><span class="efb-profile-tag">SCHÉMA INDICATIF</span></div>'+profileCanvasOpen()+'<svg class="efb-profile-svg" width="780" height="250" viewBox="0 0 780 250" role="img" aria-label="Schéma indicatif des phases de vol, sans altitude calculée">'+profileGuides(null,null)+'<path d="M90 207 H750" stroke="#465161"/><path d="M90 207 L245 52 L545 52 L750 207" fill="none" stroke="#38bcfa" stroke-width="3" stroke-dasharray="8 5"/><text x="155" y="115" text-anchor="middle" transform="rotate(-40 155 115)">Montée</text><text x="390" y="38" text-anchor="middle">Croisière</text><text x="635" y="115" text-anchor="middle" transform="rotate(40 635 115)">Descente</text><text x="90" y="240">'+esc(a)+'</text><text x="750" y="240" text-anchor="end">'+esc(b)+'</text></svg>'+profileWeather(null)+profileCanvasClose+'<p class="efb-muted">Temps bloc estimé : '+duration(estimate(coords[a],coords[b]))+'. Schéma non calculé : aucune altitude, aucun relief ni TOC/TOD réels sans OFP correspondant.</p>'+openButton;
  }else box.innerHTML='<p class="efb-muted">'+(f?'Cet OFP ne contient pas assez de points verticaux. ':'Choisissez les deux aéroports ou chargez le dernier OFP.')+'</p>'+openButton;
  return;
 }
 const points=[...pts];
 const startAlt=num(f.origin?.elevation_ft),endAlt=num(f.destination?.elevation_ft),endTime=seconds(f.enroute_time);
 if(startAlt!=null&&seconds(points[0].time_total)>0)points.unshift({time_total:'00:00:00',altitude_ft:startAlt,ground_height_ft:startAlt});
 if(endAlt!=null&&endTime!=null&&endTime>seconds(points.at(-1).time_total))points.push({time_total:f.enroute_time,altitude_ft:endAlt,ground_height_ft:endAlt});
 const maxT=Math.max(1,endTime??0,...(f.route_points||[]).map(p=>seconds(p.time_total)??0),...points.map(p=>seconds(p.time_total))),maxH=Math.max(40000,...points.map(p=>p.altitude_ft))*1.12;
 const trackPoints=(f.route_points||[]).filter(p=>point(p)&&seconds(p.time_total)!=null).map(p=>({...p,t:seconds(p.time_total)})).sort((a,b)=>a.t-b.t);
 trackingModel={origin:f.origin.icao,destination:f.destination.icao,points:trackPoints,maxT,maxH};
 const x=p=>profileX({elapsedSec:seconds(p.time_total)},maxT),y=h=>220-190*h/maxH, line=points.map(p=>x(p)+','+y(p.altitude_ft)).join(' ');
 const labels=points.filter(p=>/^(TOC|TOD|T\/C|T\/D)$/i.test(p.name||''));
 const terrain=points.filter(p=>num(p.ground_height_ft)!=null);const bars=terrain.map(p=>'<line x1="'+x(p)+'" x2="'+x(p)+'" y1="220" y2="'+y(p.ground_height_ft)+'" stroke="#828b77" opacity=".8" stroke-width="3"/>').join('');
 box.innerHTML='<div class="efb-profile-heading"><b>'+esc(f.origin.icao)+' → '+esc(f.destination.icao)+'</b><span class="efb-profile-tag '+(preview?'':'efb-profile-real')+'">'+(preview?'APERÇU DU DERNIER OFP':'OFP SIMBRIEF')+'</span><small>'+esc(utc(f.generated_at))+'</small></div>'+profileCanvasOpen()+'<svg class="efb-profile-svg" width="780" height="250" viewBox="0 0 780 250" role="img" aria-label="Profil vertical OFP SimBrief">'+[0,10000,20000,30000,40000].map(h=>'<path d="M90 '+y(h)+' H750" stroke="#465161" stroke-dasharray="3 5"/><text x="84" y="'+(y(h)+4)+'" text-anchor="end">'+(h/1000)+'k</text>').join('')+bars+profileGuides(maxT,null)+($('efb-waypoints')?.checked?points.filter(p=>p.name&&!/^(TOC|TOD|T\/C|T\/D)$/i.test(p.name)).map(p=>'<circle cx="'+x(p)+'" cy="'+y(p.altitude_ft)+'" r="2.5" fill="#70d9ff"><title>'+esc(p.name)+'</title></circle>').join(''):'')+'<polyline points="'+line+'" fill="none" stroke="#38bcfa" stroke-width="3"/>'+ (forecastEnabled()?weatherPoints.map((p,i)=>num(p.altitude_ft)!=null?'<circle class="efb-wx-profile-dot" data-profile-wx-key="'+i+'" cx="'+profileX(p,maxT)+'" cy="'+y(p.altitude_ft)+'" r="3.5" fill="#e1f5ff" stroke="#1d5e83" stroke-width="1.5"><title>'+esc((p.name||'Point')+' · '+profileElapsed(p.elapsedSec))+'</title></circle>':'').join(''):'')+labels.map(p=>'<circle cx="'+x(p)+'" cy="'+y(p.altitude_ft)+'" r="3" fill="#f3faff" stroke="#142f46" stroke-width="1"/><g transform="translate('+(x(p)-12)+' '+Math.max(1,y(p.altitude_ft)-30)+') scale(.82)">'+(window.MSFSFlightMap?.milestoneArrow(p.name)||'')+'<title>'+esc(p.name)+' · '+fmt(p.altitude_ft,' ft')+' · '+esc(p.time_total)+'</title></g>').join('')+'<g id="efb-tracking-marker"></g><text x="90" y="242">'+esc(f.origin.icao)+'</text><text x="750" y="242" text-anchor="end">'+esc(f.destination.icao)+'</text></svg>'+profileWeather(maxT)+profileCanvasClose+'<p class="efb-muted">Bleu : altitude planifiée (ft) · gris : terrain aux points OFP, pas un profil continu. Les prévisions en altitude sont des estimations du modèle, pas des données opérationnelles.</p>'+(preview||!selected()?openButton:'');
 drawTracking();
}
function overlay(){
 const f=selected(),c=context();const layers=window.MSFSFlightMap;if(!layers)return;
 const way=$('efb-waypoints')?.checked?(f?.route_points||[]).filter(p=>point(p)&&!/^(TOC|TOD|T\/C|T\/D)$/i.test(p.name||'')).map(p=>({...p,label:p.name,detail:[p.airway,fmt(p.altitude_ft,' ft'),fmt(p.wind_dir,'°')+' / '+fmt(p.wind_kt,' kt'),fmt(p.oat_c,' °C')].join(' · ')})):[];
 layers.overlay('waypoints',way,'#70d9ff');
 const storms=$('efb-storms')?.checked?(c.reports||[]).filter(r=>r.report&&!r.report.approximate&&/\b(?:[+-]?TS[A-Z]*|VCTS)\b/.test(r.report.raw||'')).map(r=>({...c.coordinates[r.icao],label:r.icao+' · orage',detail:r.report.raw})):[];
 // The observed airport storms remain a separate map layer. All forecast values
 // at a route sample share a single, collision-aware map marker.
 layers.overlay('storms',storms,'#ffb347');
 const definitions=[
  ['efb-clouds','clouds',p=>num(p.cloud)>10],
  ['efb-winds','winds',p=>num(p.wind)!=null],
  ['efb-precip','precip',p=>num(p.precip)>0],
  ['efb-storms','storms',p=>[95,96,99].includes(p.wxCode)],
  ['efb-temp','temp',p=>num(p.temp)!=null],
  ['efb-humidity','humidity',p=>num(p.humidity)!=null],
  ['efb-cold','cold',p=>p.coldHumid]
 ];
 layers.routeWeather?.(weatherPoints.map(p=>({...p,kinds:definitions.filter(([id,kind,test])=>$(id)?.checked&&test(p)).map(([,kind])=>kind)})).filter(p=>p.kinds.length));
}
// Les deux encadrés partagent le rendu et les données de la carte.
function renderAirportBriefings(onlyCode){
 const zone=$('efb-airport-brief');if(!zone)return;
 const c=context(),f=selected(),bridge=window.MSFSFlightMap;
 for(const [role,id,icao] of [['Départ','efb-airport-departure',origin()],['Arrivée','efb-airport-arrival',dest()]]){
  const panel=$(id);if(!panel)continue;
  const summary=panel.querySelector('summary'),body=panel.querySelector('.efb-airport-content');
  if(panel.dataset.icao!==icao){panel.dataset.icao=icao;panel.dataset.requested='';panel.open=false;body.innerHTML='';body.dataset.content=''}
  if(onlyCode&&onlyCode!==icao)continue;
  const apt=c.coordinates?.[icao]||[f?.origin,f?.destination].find(a=>a?.icao===icao),report=(c.reports||[]).find(x=>x.icao===icao);
  summary.innerHTML='<span class="efb-airport-role '+(id.endsWith('departure')?'departure':'arrival')+'">'+esc(role)+'</span><strong>'+esc(icao||'—')+'</strong><span class="efb-airport-name">'+esc(apt?.name||'')+'</span>'+(report?.flight?'<span class="efb-airport-condition">'+esc(report.flight)+(report.report?.approximate?' ★':'')+'</span>':'');
  if(!panel.open)continue;
  if(!icao){body.innerHTML='<p class="efb-muted">Choisissez un aéroport '+(id.endsWith('departure')?'de départ':'d’arrivée')+'.</p>';continue}
  // Garder les détails imbriqués (TAF, historique) ouverts même durant la mise à jour.
  const expanded=[...body.querySelectorAll('details')].map(d=>({label:d.querySelector('summary')?.textContent,open:d.open}));
  const html=bridge?.airportBriefing(icao);
  if(html){
   if(body.dataset.content!==html){
    body.innerHTML=html;body.dataset.content=html;
    for(const d of body.querySelectorAll('details')){const prior=expanded.find(x=>x.label===d.querySelector('summary')?.textContent);if(prior)d.open=prior.open}
   }
   if(panel.dataset.requested!==icao&&bridge?.hasAirport(icao)){panel.dataset.requested=icao;queueMicrotask(()=>{if(panel.open&&panel.dataset.icao===icao)bridge.openAirportBriefing(icao)})}
  }else if(!body.innerHTML)body.innerHTML='<p class="efb-muted">Données de l’aéroport en cours de chargement…</p>';
 }
}

function render(){renderSummary();renderFinder();renderProfile();renderAirportBriefings();overlay()}
async function forecast(force=false){
 const f=selected(),c=context().coordinates||{},a=c[origin()],b=c[dest()],msg=$('efb-forecast-status'),module=window.MSFSFlightWeatherLevels;
 if(!point(a)||!point(b)){msg.textContent='Choisissez un itinéraire.';return}
 if(!module){msg.textContent='Module météo indisponible.';return}
 const actualTimes=(f?.route_points||[]).map(q=>seconds(q.time_total)).filter(t=>t!=null);
 const totalSec=Math.max(1,seconds(f?.enroute_time)??estimate(a,b)*60,...actualTimes),start=departureDate().getTime(),total=totalSec*1000;
 if(!Number.isFinite(start)||start<Date.now()-3600000||start+total>Date.now()+6*86400000){msg.textContent='Choisissez un départ entre maintenant et les 6 prochains jours.';return}
 const key=[origin(),dest(),f?.generated_at||'manual',start,totalSec].join('|');
 if(!force&&forecastPendingKey===key)return;
 const run=++forecastRun;forecastPendingKey=key;
 const p=forecastSamples(f,a,b,origin(),dest(),totalSec);
 msg.textContent='⏳ Chargement des niveaux atmosphériques…';
 try{
 const qs=new URLSearchParams({latitude:p.map(x=>Number(x.lat).toFixed(4)).join(','),longitude:p.map(x=>Number(x.lon).toFixed(4)).join(','),hourly:module.variables.join(','),wind_speed_unit:'kn',timezone:'GMT',...module.dateRange(start,start+total)});
 const result=await fetchJson('https://api.open-meteo.com/v1/forecast?'+qs);if(run!==forecastRun)return;
 const rows=Array.isArray(result)?result:[result];
 weatherPoints=p.map((q,i)=>{
  const t=start+q.elapsedSec*1000,m=module.sample(rows[i],t,q.altitude_ft,q.estimated);
  if(!m)return null;
  const alt=profilePointAltitude(q),surface='Précip. sol '+(num(m.precip)==null?'—':Number(m.precip).toLocaleString('fr-FR',{maximumFractionDigits:2})+' mm');
  return {...q,...m,fraction:q.elapsedSec/totalSec,detail:(q.name||'Point')+' · Alt. OFP '+alt+' · '+m.levelLabel+' · '+new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC · '+surface};
 }).filter(Boolean);
 const at=weatherPoints.filter(p=>p.method==='level').length,g=weatherPoints.filter(p=>p.method==='ground'||p.method==='surface').length,na=weatherPoints.length-at-g;
 msg.textContent=weatherPoints.length+' points · '+at+' en altitude'+(g?' · '+g+' surface/proche sol':'')+(na?' · '+na+' sans données altitude':'')+' · Open-Meteo';
 overlay();renderProfile();
 }catch(e){if(run===forecastRun){msg.textContent='Prévision indisponible : '+e.message;renderProfile()}}
 finally{if(run===forecastRun)forecastPendingKey=''}
}
let radarRun=0,radarTimer=null,rainFrames=[],rainIndex=0,rainPlaying=false,rainTick=null,rainFrameRun=0;
function rainNotify(){document.dispatchEvent(new Event('msfs:radar-frames'))}
function rainPause(){clearInterval(rainTick);rainTick=null;rainPlaying=false;rainNotify()}
function rainSeek(i){
 if(!$('efb-radar')?.checked||!rainFrames.length)return;
 rainIndex=Math.max(0,Math.min(rainFrames.length-1,Math.round(Number(i)||0)));const p=rainFrames[rainIndex],run=++rainFrameRun,msg=$('efb-radar-status'),stamp=utc(new Date(p.time*1000).toISOString());
 window.MSFSFlightMap?.radar(p.url,status=>{
  if(run!==rainFrameRun||!$('efb-radar')?.checked)return;
  msg.textContent=status==='loaded'?'Radar actif · '+stamp+' · Précipitations observées (bleu/jaune/rouge), transparence : rien détecté ou hors couverture.':status==='partial'?'Radar partiel · certaines images indisponibles · '+stamp:status==='failed'?'Radar indisponible sur cette zone · réessaie en dézoomant.':status==='waiting'?'Radar : en attente de la carte…':'Chargement des images radar…';
 });rainNotify();
}
window.MSFSRainRadar={info:()=>({index:rainIndex,count:rainFrames.length,time:rainFrames[rainIndex]?.time,playing:rainPlaying}),seek(i){rainPause();rainSeek(i)},play(){if(rainPlaying){rainPause();return}if(rainFrames.length<2)return;rainPlaying=true;rainSeek(rainIndex===rainFrames.length-1?0:rainIndex);rainTick=setInterval(()=>{if(document.hidden||!$('efb-radar')?.checked){rainPause();return}rainSeek((rainIndex+1)%rainFrames.length)},2500);rainNotify()}};
async function radar(enabled){
 const run=++radarRun;clearTimeout(radarTimer);const msg=$('efb-radar-status');if(!msg)return;
 if(!enabled){rainPause();rainFrames=[];rainFrameRun++;window.MSFSFlightMap?.radar(null);msg.textContent='';rainNotify();return}
 msg.textContent='Chargement radar…';
 try{
  const d=await fetchJson('https://api.rainviewer.com/public/weather-maps.json');
  if(d.host!=='https://tilecache.rainviewer.com')throw Error('image indisponible');
  const frames=(d.radar?.past||[]).filter(p=>Number.isFinite(p.time)&&typeof p.path==='string'&&/^\/v2\/radar\/[a-zA-Z0-9_-]+$/.test(p.path)).slice(-6).map(p=>({...p,url:d.host+p.path+'/256/{z}/{x}/{y}/2/1_1.png'}));
  if(!frames.length)throw Error('image indisponible');
  if(run!==radarRun||!$('efb-radar')?.checked)return;
  rainFrames=frames;rainSeek(rainFrames.length-1);
 }catch(e){if(run===radarRun&&$('efb-radar')?.checked){rainPause();msg.textContent='Radar RainViewer indisponible · nouvel essai automatique.'}}
 finally{if(run===radarRun&&$('efb-radar')?.checked)radarTimer=setTimeout(()=>radar(true),5*60*1000)}
}
function mount(){
 if(!$('flight-efb'))return;
 $('flight-efb').innerHTML='<section class="efb-panel"><div class="efb-heading"><h3>Mon briefing de vol</h3><div class="efb-profile-actions"><button type="button" id="efb-load">Charger le dernier OFP</button><button type="button" id="efb-show-profile">Voir le profil de vol ↓</button></div></div><p id="efb-live-status" role="status" aria-live="polite"></p><div id="efb-summary"></div><label class="efb-time">Départ prévu (heure locale) <input type="datetime-local" id="efb-departure-time"></label></section>';
 $('flight-efb-prep').innerHTML='<details class="efb-panel"><summary>Trouver une destination</summary><div class="efb-filters"><label>Tolérance <select id="efb-tolerance"><option value="30">± 30 min</option><option value="15">± 15 min</option><option value="60">± 1 h</option></select></label><label>Piste min. <select id="efb-runway-min"><option value="0">Toutes</option><option value="1800">1 800 m</option><option value="2200" selected>2 200 m</option><option value="2500">2 500 m</option></select></label><label>Météo <select id="efb-category"><option value="">Toutes</option><option>VFR</option><option>MVFR</option><option>IFR</option><option>LIFR</option></select></label><label>Pays ISO <input id="efb-country" placeholder="FR, DE…" maxlength="2"></label><label><input type="checkbox" id="efb-owned" checked> Mes aéroports</label></div><div id="efb-results"></div></details>';
 $('efb-airport-brief').innerHTML='<div class="efb-briefing-airports-title">Aéroports du vol</div><details class="efb-panel efb-airport-accordion" id="efb-airport-departure"><summary>Départ</summary><div class="efb-airport-content"></div></details><details class="efb-panel efb-airport-accordion" id="efb-airport-arrival"><summary>Arrivée</summary><div class="efb-airport-content"></div></details>';
 for(const id of ['efb-airport-departure','efb-airport-arrival'])$(id).addEventListener('toggle',e=>{const panel=e.currentTarget;if(panel.open){panel.dataset.requested='';renderAirportBriefings(panel.dataset.icao)}});
 document.addEventListener('msfs:airport-briefing-refresh',e=>renderAirportBriefings(e.detail?.icao));
 $('flight-efb-map-tools').innerHTML='<section class="efb-panel efb-wx-palette-panel"><div class="efb-heading efb-palette-heading"><h3>Météo en route</h3>'+paletteBulk()+'</div>'+weatherPalette()+'<small id="efb-radar-status"></small><small id="efb-forecast-status" role="status" aria-live="polite"></small></section>';
 $('flight-efb-bottom').innerHTML='<details class="efb-panel" id="efb-profile-panel" open><summary class="efb-palette-heading"><span class="efb-profile-title">Profil vertical du vol</span>'+paletteBulk()+'</summary><div id="efb-profile-palette">'+weatherPalette(true)+'</div><div id="efb-profile"></div></details>';
 const local=new Date(Date.now()-new Date().getTimezoneOffset()*60000);$('efb-departure-time').value=local.toISOString().slice(0,16);
 const loadLatest=()=>window.MSFSFlightMap?.loadLatest();
 $('efb-load').onclick=loadLatest;
 $('efb-show-profile').onclick=()=>{const p=$('efb-profile-panel');p.open=true;p.scrollIntoView({behavior:'smooth',block:'center'})};
 $('efb-profile').addEventListener('click',e=>{if(e.target.closest('[data-efb-load-profile]'))loadLatest();const p=e.target.closest('[data-profile-wx-key]');if(p)selectProfileWeatherPoint(p.dataset.profileWxKey)});
 $('efb-forecast').onclick=()=>forecast(true);$('efb-radar').onchange=e=>radar(e.target.checked);
 $('efb-profile-palette').addEventListener('click',e=>{const b=e.target.closest('[data-wx-toggle]'),input=b&&$(b.dataset.wxToggle);if(input){input.checked=!input.checked;input.dispatchEvent(new Event('change',{bubbles:true}))}});syncPalette();
 $('flight-efb-prep').addEventListener('change',renderFinder);
 $('flight-efb').addEventListener('change',()=>{forecastRun++;forecastPendingKey='';weatherPoints=[];render();if(forecastEnabled())forecast();window.MSFSFlightMap?.refreshPopup()});
 $('flight-efb-map-tools').addEventListener('change',refreshPalette);
 for(const id of ['flight-efb-map-tools','efb-profile-panel'])$(id).addEventListener('click',e=>{const button=e.target.closest('[data-wx-all]');if(button){e.preventDefault();e.stopPropagation();setPaletteAll(button.dataset.wxAll==='on',id==='efb-profile-panel')}});
 $('efb-results').addEventListener('click',e=>{const b=e.target.closest('[data-efb-airport]');if(b)window.MSFSFlightMap?.setAirport('arrival',b.dataset.efbAirport)});
 document.addEventListener('msfs:simbrief-live',e=>{latest=e.detail;render()});
 document.addEventListener('msfs:flight-plan-change',()=>{const route=origin()+':'+dest()+':'+(selected()?.generated_at||'');if(route!==lastRoute){lastRoute=route;forecastRun++;forecastPendingKey='';weatherPoints=[];if(forecastEnabled())setTimeout(forecast,100)}render()});
 document.addEventListener('msfs:weather-data-change',render);
 document.addEventListener('click',e=>{const b=e.target.closest('[data-efb-jump]');if(b)$(b.dataset.efbJump)?.scrollIntoView({behavior:'smooth',block:'start'})});
 const start=()=>{if(location.hash==='#meteo'||!$('meteo')?.hidden&&$('meteo')?.getClientRects().length)dataLoad()};window.addEventListener('hashchange',start);document.addEventListener('click',e=>{if(e.target.closest('[data-view="meteo"],[data-goto="meteo"]'))dataLoad()});start();render();
}
document.addEventListener('DOMContentLoaded',mount);
})();

