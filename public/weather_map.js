/* Carte météo des aéroports du Journal — observations réelles uniquement. */
(()=>{'use strict';
let map,layer,loading=false,rangeCircle=null,routeLine=null,routeTimeMarker=null,routeMilestones=null,coordinates={};const weatherMarkers=[];const missingMarkers=[];let nearbyCoverageStatus='';
const $=id=>document.getElementById(id);
let activeSimbriefFlight=null;
let airportDialog=null,expandedAirportCode=null,restoringAirportCode=null;
function simbriefDuration(raw){const m=String(raw||'').match(/^(\d+):(\d{2})(?::\d{2})?$/);return m?Number(m[1])+' h '+m[2]:null}
function validSimbriefPoint(p){return p&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lon))&&Math.abs(Number(p.lat))<=90&&Math.abs(Number(p.lon))<=180}

// The journal weather icons run without an app-level on/off control.
// Clear legacy preference; system reduced-motion CSS remains respected.
document.documentElement.classList.remove('wx-icons-paused');
try{localStorage.removeItem('msfs-weather-icons-animated')}catch(_){}

const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function airportCountrySuffix(c){
 const iso=String(c?.country_code||'').trim().toUpperCase();
 if(!/^[A-Z]{2}$/.test(iso))return '';
 try{return ' ('+(new Intl.DisplayNames(['fr'],{type:'region'}).of(iso)||iso)+')'}catch{return ' ('+iso+')'}
}
// Le nom géographique de référence prime sur un titre de scène ou un code seul.
function airportPopupTitle(icao,c,...fallbacks){
 const code=String(icao||'').trim().toUpperCase();
 const name=[c?.name,...fallbacks].map(value=>String(value??'').trim()).find(value=>value&&value.toUpperCase()!==code);
 return code+(name?' — '+name:'')+airportCountrySuffix(c);
}
function observedMetar(raw){return window.MSFSWeatherProfile?.observation(raw)||String(raw||'').toUpperCase().replace(/=$/,'').split(/\s+(?:RMK|TEMPO|BECMG|NOSIG|PROB(?:30|40)|FM\d{4,6})(?=\s|$)/)[0]}
function conditions(a){
 const raw=observedMetar(a.raw);
 const tokens=raw.split(/\s+/);
 const has=re=>tokens.some(t=>re.test(t));
 const storm=has(/^(\+|-)?(VC)?TS/),snow=has(/^(\+|-)?(VC)?(SH|BL|DR|FZ)?SN|^RASN/);
 const rain=has(/^(\+|-)?(VC)?(SH|FZ)?RA|^(\+|-)?DZ|^RASN/);
 const fog=has(/^(\+|-)?(VC)?(FZ)?FG$/),mist=has(/^BR$/);
 const windToken=tokens.find(t=>/^(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?KT$/.test(t));
 const speed=windToken?Number(windToken.match(/(?:\d{3}|VRB)(\d{2,3})/)[1]):0;
 const gust=windToken?.match(/G(\d{2,3})KT/);
 const windy=speed>=25||(gust&&Number(gust[1])>=25);
 const ceiling=has(/^OVC\d{3}/)?'overcast':has(/^BKN\d{3}/)?'cloudy':has(/^SCT\d{3}/)?'scattered':has(/^FEW\d{3}/)?'few':'clear';
 return {storm,snow,rain,fog,mist,windy,ceiling};
}
function weatherIcon(a){return weatherIconFromConditions(conditions(a))}
function weatherIconFromProfile(p){
 const kinds=new Set(p.phenomena.filter(x=>!x.vicinity).map(x=>x.kind)),layers=new Set(p.clouds.map(x=>x.kind));
 return weatherIconFromConditions({storm:kinds.has('storm'),snow:kinds.has('snow')||kinds.has('hail'),rain:kinds.has('rain'),fog:kinds.has('fog')||layers.has('VV'),mist:kinds.has('mist')||kinds.has('haze'),windy:(p.wind?.speed||0)>=25||(p.wind?.gust||0)>=25,ceiling:layers.has('OVC')?'overcast':layers.has('BKN')?'cloudy':layers.has('SCT')?'scattered':layers.has('FEW')?'few':'clear'});
}
function weatherIconFromConditions(c){
 const dark=c.storm||c.ceiling==='overcast';
 const cloud=dark?'#71859b':'#d8e8f6',shadow=dark?'#344b66':'#89a7c3';
 const hasCloud=c.storm||c.snow||c.rain||c.fog||c.mist||c.ceiling!=='clear';
 const sun=!c.storm&&!c.snow&&!c.rain&&!c.fog&&!c.mist&&(c.ceiling==='clear'||c.ceiling==='few'||c.ceiling==='scattered');
 const parts=[];
 if(sun){
  parts.push('<g class="wx-rays" stroke="#ffce35" stroke-width="3.2" stroke-linecap="round">');
  for(let i=0;i<8;i++){const t=i*Math.PI/4;parts.push('<path d="M'+(32+Math.cos(t)*16).toFixed(1)+' '+(22+Math.sin(t)*16).toFixed(1)+' L'+(32+Math.cos(t)*21).toFixed(1)+' '+(22+Math.sin(t)*21).toFixed(1)+'"/>')}
  parts.push('</g><circle class="wx-sun" cx="32" cy="22" r="12" fill="#ffcf2d" stroke="#ffac15" stroke-width="1.5"/>');
 }
 if(hasCloud){
  const x=sun?32:13;
  parts.push('<g class="wx-cloud"><path d="M'+x+' 40 C'+(x-6)+' 40 '+(x-7)+' 28 '+(x+2)+' 26 C'+(x+4)+' 14 '+(x+20)+' 13 '+(x+26)+' 24 C'+(x+40)+' 19 '+(x+48)+' 31 '+(x+42)+' 40 Z" fill="'+shadow+'"/><path d="M'+x+' 37 C'+(x-6)+' 37 '+(x-5)+' 28 '+(x+4)+' 28 C'+(x+8)+' 17 '+(x+21)+' 18 '+(x+26)+' 28 C'+(x+39)+' 24 '+(x+43)+' 33 '+(x+40)+' 37 Z" fill="'+cloud+'"/></g>');
 }
 if(c.rain||c.storm)parts.push('<g class="wx-rain" stroke="#31b8ff" stroke-width="3.5" stroke-linecap="round"><path d="M24 45l-5 9 M37 45l-5 9 M50 45l-5 9"/></g>');
 if(c.snow)parts.push('<g class="wx-snow" stroke="#effaff" stroke-width="2" stroke-linecap="round"><path d="M39 44v13 M33 50.5h12 M34.5 46l9 9 M43.5 46l-9 9"/></g>');
 if(c.storm)parts.push('<path class="wx-lightning" d="M40 37L31 48h8l-5 12 17-17h-9l5-6z" fill="#ffd22f" stroke="#e89d0c" stroke-width="1"/>');
 if(c.fog||c.mist){
  const op=c.fog?'0.96':'0.62';
  parts.push('<g class="wx-fog" stroke="#eef7ff" stroke-width="'+(c.fog?'4':'3')+'" opacity="'+op+'" stroke-linecap="round"><path d="M13 43h45 M8 50h49 M17 57h38"/></g>');
 }
 if(c.windy)parts.push('<g class="wx-wind" fill="none" stroke="#e9f7ff" stroke-width="2.9" stroke-linecap="round"><path d="M49 12h14q8 0 6-6 M51 19h17q9 0 7 8 M54 26h9q7 0 5 6"/></g>');
 const desc=[c.storm?'orage':null,c.snow?'neige':null,c.rain?'pluie':null,c.fog?'brouillard':c.mist?'brume':null,c.windy?'vent fort':null].filter(Boolean);
 if(!desc.length)desc.push(({clear:'ciel dégagé',few:'peu nuageux',scattered:'nuageux',cloudy:'nuageux',overcast:'couvert'})[c.ceiling]);
 return {html:'<svg class="wx-art" viewBox="0 0 82 64" width="66" height="52" role="img" aria-label="'+safe(desc.join(', '))+'">'+parts.join('')+'</svg>',label:desc.join(' + ')};
}
function decode(raw){
 const s=observedMetar(raw),lines=[];
 const w=s.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/);
 if(w)lines.push('Vent : '+(w[1]==='VRB'?'variable':w[1]+'°')+' à '+Number(w[2])+' kt'+(w[3]?', rafales '+Number(w[3])+' kt':''));
 const v=window.MSFSWeatherProfile?.parse(s).visibility;
 if(v)lines.push('Visibilité : '+v.text);
 const clouds=[...s.matchAll(/\b(FEW|SCT|BKN|OVC)(\d{3})(?:CB|TCU)?\b/g)];
 const labels={FEW:'quelques nuages',SCT:'nuages épars',BKN:'nuageux',OVC:'couvert'};
 if(clouds.length)lines.push('Nuages : '+clouds.map(c=>labels[c[1]]+' à '+Number(c[2])*100+' ft').join(' ; '));
 else if(/\b(CAVOK|SKC|CLR|NSC|NCD)\b/.test(s))lines.push('Ciel : dégagé ou sans nuage significatif signalé');
 const t=s.match(/\b(M?\d{2})\/(M?\d{2})\b/);
 if(t){const n=x=>x[0]==='M'?'-'+Number(x.slice(1)):String(Number(x));lines.push('Température : '+n(t[1])+' °C · point de rosée : '+n(t[2])+' °C')}
 const q=s.match(/\bQ(\d{4})\b/);if(q)lines.push('QNH : '+Number(q[1])+' hPa');
 if(/\bTS/.test(s))lines.push('Phénomène : orage signalé');
 if(/\b(?:FG|BR)\b/.test(s))lines.push('Phénomène : brouillard ou brume');
 if(/\b(?:RA|SHRA|DZ)\b/.test(s))lines.push('Phénomène : précipitations liquides');
 if(/\bSN\b/.test(s))lines.push('Phénomène : neige');
 return lines.length?lines.map(x=>'<div>'+safe(x)+'</div>').join(''):'Décodage automatique partiel indisponible : consulter le METAR brut.';
}
const WX_CATEGORY_COLORS={VFR:'#52d394',MVFR:'#66baff',IFR:'#ff787f',LIFR:'#d7a2ff'};
function flightCategory(a){
 const raw=observedMetar(a.raw);
 const ceiling=[...raw.matchAll(/\b(?:BKN|OVC|VV)(\d{3})\b/g)].map(x=>Number(x[1])*100);
 const c=ceiling.length?Math.min(...ceiling):Infinity;
 let visibility=Infinity;
 if(/\bCAVOK\b/.test(raw))visibility=10/1.609344;
 const tokens=raw.split(/\s+/);const windIndex=tokens.findIndex(t=>/^(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?KT$/.test(t));
 const visibilityToken=windIndex>=0?tokens.slice(windIndex+1,windIndex+4).find(t=>/^(?:9999|\d{4})(?:NDV)?$/.test(t)):null;
 const meters=visibilityToken?[Number(visibilityToken.slice(0,4))]:[];
 if(meters.length)visibility=Math.min(visibility,Math.min(...meters.map(x=>x===9999?10000:x))/1609.344);
 const sm=raw.match(/\b(?:(\d+)\s+)?(\d+\/\d+|\d+)SM\b/);
 if(sm){const frac=sm[2].includes('/')?sm[2].split('/').reduce((a,b)=>Number(a)/Number(b)):Number(sm[2]);visibility=Math.min(visibility,Number(sm[1]||0)+frac)}
 if(c<500||visibility<1)return 'LIFR';
 if(c<1000||visibility<3)return 'IFR';
 if(c<=3000||visibility<=5)return 'MVFR';
 return 'VFR';
}
function weatherKinds(a){
 const c=conditions(a),out=[];
 if(c.storm)out.push('storm');if(c.snow)out.push('snow');if(c.rain)out.push('rain');
 if(c.fog||c.mist)out.push('fog');if(c.windy)out.push('wind');
 if(c.ceiling==='clear'||c.ceiling==='few')out.push('sun');
 if(c.ceiling!=='clear')out.push('cloud');
 return out;
}
function applyFilters(){
 if(!layer)return;
 const wx=new Set([...document.querySelectorAll('#wx-phenomena input:checked')].map(x=>x.value));
 const fc=new Set([...document.querySelectorAll('#wx-flight input:checked')].map(x=>x.value));
 const categoryCounts={VFR:0,MVFR:0,IFR:0,LIFR:0};
 for(const item of weatherMarkers)if(Object.hasOwn(categoryCounts,item.flight))categoryCounts[item.flight]++;
 for(const [category,total] of Object.entries(categoryCounts)){const n=document.querySelector('[data-wx-category-count="'+category+'"]');if(n){n.textContent=String(total);const label=n.closest('label');label.title=category+' · '+total+' aéroports (METAR locaux et voisins)';label.querySelector('input')?.setAttribute('aria-label',category+' · '+total+' aéroports')}}
 let shown=0,shownNearby=0;
 const showNearby=$('wx-nearby-enabled')?.checked!==false;
 const visible=(item,show)=>{show=show||selectedAirportCodes().includes(item.icao)||item.marker.isPopupOpen()||item.icao===expandedAirportCode||item.icao===restoringAirportCode;if(show&&!layer.hasLayer(item.marker))layer.addLayer(item.marker);else if(!show&&layer.hasLayer(item.marker))layer.removeLayer(item.marker)};
 for(const x of weatherMarkers){const show=(!x.approximate||showNearby)&&fc.has(x.flight)&&x.kinds.some(k=>wx.has(k));visible(x,show);if(show){shown++;if(x.approximate)shownNearby++}}
 for(const item of missingMarkers)visible(item,wx.size===7&&fc.size===4);
 const count=$('weather-map-count');if(count){const nearby=weatherMarkers.filter(x=>x.approximate).length;count.textContent=shown+' météos affichées (dont '+shownNearby+' approximatives) · '+(weatherMarkers.length-nearby)+' METAR locaux · '+nearby+' météos voisines · '+missingMarkers.length+' sans météo'+(nearbyCoverageStatus==='partial'?' · Cache mondial indisponible : stations du Journal seulement':nearbyCoverageStatus==='unavailable'?' · Météo voisine indisponible':'');}
}
document.addEventListener('change',e=>{if(e.target.closest('#wx-filters'))applyFilters()});
document.addEventListener('click',e=>{const button=e.target.closest('#wx-filters [data-wx-filter-all]');if(button){document.querySelectorAll('#wx-filters input[type=checkbox]').forEach(x=>x.checked=button.dataset.wxFilterAll==='on');applyFilters()}});

// Modèle exploratoire A320 non calibré sur des OFP SimBrief. Temps bloc indicatif.
// Estimation bloc A320 calibree sur trois OFP SimBrief (EIDW-LFPG, KSEA-KLAS, LFPG-LGMK).
// Ajustement indicatif : 52 min fixes + 0,12 min par NM orthodromique.
// Ne remplace pas un OFP : vents, routage, roulage et contraintes ATC non modelises.
const RANGE_FIXED_MIN=52;
const RANGE_MIN_PER_NM=0.12;
const distanceForMinutes=minutes=>Math.max(0,(minutes-RANGE_FIXED_MIN)/RANGE_MIN_PER_NM);
const minutesForDistance=nm=>Math.round(RANGE_FIXED_MIN+nm*RANGE_MIN_PER_NM);
function airportPoint(code){
 const icao=String(code||'').trim().toUpperCase();
 const c=coordinates[icao]||[activeSimbriefFlight?.origin,activeSimbriefFlight?.destination].find(a=>a?.icao===icao);
 return c&&Number.isFinite(Number(c.lat))&&Number.isFinite(Number(c.lon))?[Number(c.lat),Number(c.lon)]:null;
}
function haversineNm(a,b){
 const rad=Math.PI/180,lat1=a[0]*rad,lat2=b[0]*rad,dlat=(b[0]-a[0])*rad,dlon=(b[1]-a[1])*rad;
 const h=Math.sin(dlat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dlon/2)**2;
 return 3440.065*2*Math.asin(Math.min(1,Math.sqrt(h)));
}
function flightMidpoint(a,b){
 const toRad=Math.PI/180,toDeg=180/Math.PI;
 const v=([lat,lon])=>[Math.cos(lat*toRad)*Math.cos(lon*toRad),Math.cos(lat*toRad)*Math.sin(lon*toRad),Math.sin(lat*toRad)];
 const x=v(a),y=v(b),m=x.map((n,i)=>n+y[i]),norm=Math.hypot(...m);
 if(norm<1e-8)return [(a[0]+b[0])/2,(a[1]+b[1])/2];
 return [Math.atan2(m[2],Math.hypot(m[0],m[1]))*toDeg,Math.atan2(m[1],m[0])*toDeg];
}
function updateAirportLabelColors(){
 const orig=$('simbrief-departure')?.value.trim().toUpperCase()||'';
 const dest=$('simbrief-arrival')?.value.trim().toUpperCase()||'';
 for(const item of weatherMarkers){
  const node=item.marker.getElement();if(!node)continue;
  node.classList.toggle('wx-is-departure',!!orig&&item.icao===orig);
  node.classList.toggle('wx-is-arrival',!!dest&&item.icao===dest);
 }
 for(const item of missingMarkers){
  const node=item.marker.getElement();if(!node)continue;
  node.classList.toggle('wx-is-departure',!!orig&&item.icao===orig);
  node.classList.toggle('wx-is-arrival',!!dest&&item.icao===dest);
 }
}
// Une jambe du NAVLOG utilise la procédure indiquée au waypoint d'arrivée.
// On n'infère jamais SID/STAR depuis la seule phase CLB/DSC.
function procedureLegs(f,origin,destination){
 const fixes=(f?.route_points||[]).filter(p=>p&&p.lat!=null&&p.lon!=null&&validSimbriefPoint(p));
 const norm=v=>String(v||'').trim().toUpperCase();
 const sid=norm(f?.sid),star=norm(f?.star),groups=[];
 let previous=origin;
 for(const p of fixes){
  const next=[Number(p.lat),Number(p.lon)],airway=norm(p.airway);
  const kind=sid&&airway===sid?'sid':star&&airway===star?'star':'route';
  if(previous[0]!==next[0]||previous[1]!==next[1]){
   const last=groups[groups.length-1];
   if(last?.kind===kind)last.points.push(next);else groups.push({kind,points:[previous,next]});
  }
  previous=next;
 }
 // Une éventuelle connexion finale non renseignée reste une liaison neutre.
 if(previous[0]!==destination[0]||previous[1]!==destination[1]){const last=groups[groups.length-1];if(last?.kind==='route')last.points.push(destination);else groups.push({kind:'route',points:[previous,destination]})}
 return groups;
}
const procedureColors={sid:'#30e39b',route:'#20b6f3',star:'#ffad4d'};
let routeLegend=null;
function updateRouteLegend(f,legs){
 if(!map)return;
 if(routeLegend){routeLegend.remove();routeLegend=null}
 if(!f||!legs.length)return;
 const entries=[['sid','SID',f.sid],['route','En route',''],['star','STAR',f.star]].filter(([kind])=>legs.some(l=>l.kind===kind));
 if(!entries.length)return;
 routeLegend=L.control({position:'bottomleft'});
 routeLegend.onAdd=()=>{const el=L.DomUtil.create('div','wx-procedure-legend');el.innerHTML=entries.map(([kind,label,name])=>'<span><i style="background:'+procedureColors[kind]+'"></i>'+safe(label+(name?' · '+name:''))+'</span>').join('');L.DomEvent.disableClickPropagation(el);return el};
 routeLegend.addTo(map);
}

function milestoneArrow(name){
 const climb=/^(TOC|TC|T\/C)$/i.test(String(name||''));
 const path=climb?'M4 23 H9 L24 8 M16 8 H24 V16':'M4 7 H9 L24 22 M16 22 H24 V14';
 const description=climb?'TOC – Fin de montée':'TOD – Début de descente';
 return '<g class="efb-nd-arrow" aria-label="'+description+'"><title>'+description+'</title><path d="'+path+'" fill="none" stroke="#142f46" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/><path d="'+path+'" fill="none" stroke="#f8fcff" stroke-width="2.55" stroke-linecap="round" stroke-linejoin="round"/></g>';
}
function updateFlightRange(){
 const info=$('flight-range-info'),orig=$('simbrief-departure')?.value.trim().toUpperCase()||'',dest=$('simbrief-arrival')?.value.trim().toUpperCase()||'';
 if(map&&layer){for(const code of [orig,dest])if(code)ensureSelectedAirport(code);for(const code of dynamicAirports)if(![orig,dest].includes(code)){const item=markerItem(code);if(item&&!item.marker.isPopupOpen()&&code!==expandedAirportCode){layer.removeLayer(item.marker);for(const list of [weatherMarkers,missingMarkers]){const i=list.indexOf(item);if(i>=0)list.splice(i,1)}dynamicAirports.delete(code)}}}
 updateAirportLabelColors();
 const minutes=Number($('flight-duration')?.value||120),nm=distanceForMinutes(minutes);
 const forecast=$('simbrief-estimated-time');
 if(forecast){const from=airportPoint(orig),to=airportPoint(dest);if(from&&to){const estimate=minutesForDistance(haversineNm(from,to));const exact=activeSimbriefFlight?.origin?.icao===orig&&activeSimbriefFlight?.destination?.icao===dest?simbriefDuration(activeSimbriefFlight.block_time||activeSimbriefFlight.enroute_time):null;forecast.textContent=exact||(Math.floor(estimate/60)+' h '+String(estimate%60).padStart(2,'0'))}else forecast.textContent='—'}
 if(!info)return;
 if(map&&rangeCircle){map.removeLayer(rangeCircle);rangeCircle=null}
 if(map&&routeLine){map.removeLayer(routeLine);routeLine=null}
 if(map&&routeMilestones){map.removeLayer(routeMilestones);routeMilestones=null}
 if(map)updateRouteLegend(null,[]);
 if(map&&routeTimeMarker){map.removeLayer(routeTimeMarker);routeTimeMarker=null}
 const a=airportPoint(orig),b=airportPoint(dest);
 const exact=activeSimbriefFlight&&activeSimbriefFlight.origin?.icao===orig&&activeSimbriefFlight.destination?.icao===dest?activeSimbriefFlight:null;
 if(a&&b){
  const dist=haversineNm(a,b);
  if(map){
   const fixes=exact?(exact.route_points||[]).filter(validSimbriefPoint).map(p=>[Number(p.lat),Number(p.lon)]):[];
   const points=fixes.length>=2?[a,...fixes,b]:[a,b];
   if(exact&&fixes.length>=2){
    const legs=procedureLegs(exact,a,b);
    routeLine=L.featureGroup(legs.map(l=>L.polyline(l.points,{color:procedureColors[l.kind],weight:l.kind==='route'?3:4,opacity:.95,interactive:false}))).addTo(map);
    routeMilestones=L.layerGroup().addTo(map);
    for(const p of exact.route_points||[]){const name=String(p.name||'').toUpperCase().replace('/','');if(!validSimbriefPoint(p)||!['TOC','TOD','TC','TD'].includes(name))continue;const label=['TOC','TC'].includes(name)?'TOC':'TOD';L.marker([+p.lat,+p.lon],{zIndexOffset:1300,icon:L.divIcon({className:'efb-milestone',html:'<svg class="efb-nd-milestone" viewBox="0 0 30 30" role="img" aria-label="'+label+'">'+milestoneArrow(label)+'</svg>',iconSize:[34,34],iconAnchor:[17,17]})}).bindTooltip(label+' · '+safe(p.altitude_ft??'—')+' ft · '+safe(p.time_total||'—')).addTo(routeMilestones)}
    updateRouteLegend(exact,legs);
   }else routeLine=L.polyline(points,{color:procedureColors.route,weight:3,dashArray:'8 6',interactive:false}).addTo(map);
   const duration=minutesForDistance(dist);
   const label=(exact&&simbriefDuration(exact.enroute_time))||(Math.floor(duration/60)+' h '+String(duration%60).padStart(2,'0'));
   const middle=points[Math.floor((points.length-1)/2)];
   const labelPoint=points.length>2?flightMidpoint(middle,points[Math.min(points.length-1,Math.floor((points.length-1)/2)+1)]):flightMidpoint(a,b);
   routeTimeMarker=L.marker(labelPoint,{interactive:false,keyboard:false,zIndexOffset:1000,icon:L.divIcon({className:'wx-route-time-marker',html:'<span class="wx-route-time-label" aria-label="Temps de vol '+(exact?'SimBrief':'estimé')+' : '+label+'">'+label+'</span>',iconSize:[92,32],iconAnchor:[46,16]})}).addTo(map);
   map.fitBounds(routeLine.getBounds(),{padding:[60,60],maxZoom:7});
  }
  const estimate=minutesForDistance(dist);
  const fmt=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');
  const uncertainty=Math.max(15,Math.round(estimate*.12));
  info.textContent=exact&&simbriefDuration(exact.enroute_time)?orig+' → '+dest+' · Plan de vol SimBrief : '+(exact.route||'route publiée')+' · temps prévu '+simbriefDuration(exact.enroute_time)+'.':orig+' → '+dest+' : '+Math.round(dist).toLocaleString('fr-FR')+' NM à vol d’oiseau · temps bloc A320 indicatif : '+fmt(estimate)+' (fourchette '+fmt(Math.max(0,estimate-uncertainty))+' à '+fmt(estimate+uncertainty)+'). Seul un OFP SimBrief donne une durée calculée pour la route et la météo.';
 }else if((a&&!dest)||(b&&!orig)){
  const center=a||b,icao=a?orig:dest;
  if(map){rangeCircle=L.circle(center,{radius:nm*1852,color:'#3bc5ff',weight:2,fillColor:'#2b9cda',fillOpacity:.12,interactive:false}).addTo(map);map.fitBounds(rangeCircle.getBounds(),{padding:[35,35],maxZoom:6})}
  info.textContent='Rayon indicatif depuis '+icao+' : '+Math.round(nm).toLocaleString('fr-FR')+' NM ('+Math.round(nm*1.852).toLocaleString('fr-FR')+' km) pour '+Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0')+' min de temps bloc. Prévoir une marge : le cercle ne garantit pas le temps réel.';
 }else if((orig&&!a)||(dest&&!b)){
  info.textContent='Coordonnées indisponibles pour '+[orig&&!a?orig:null,dest&&!b?dest:null].filter(Boolean).join(' et ')+'. Sélectionnez un aéroport présent sur la carte.';
 }else info.textContent='Choisissez un aéroport de départ ou d’arrivée sur la carte pour afficher la portée estimée.';
 document.dispatchEvent(new CustomEvent('msfs:flight-plan-change'));
}
function setAirportField(field,icao){
 const el=$(field==='departure'?'simbrief-departure':'simbrief-arrival');
 if(!el)return;
 el.value=icao;el.dispatchEvent(new Event('input',{bubbles:true}));
 if(expandedAirportCode)closeAirportFullscreen(false);
 map?.closePopup();
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-flight-airport]');
 if(btn){setAirportField(btn.dataset.flightField,btn.dataset.flightAirport)}
});
document.addEventListener('input',e=>{
 if(e.target?.id==='simbrief-departure'||e.target?.id==='simbrief-arrival')updateFlightRange();
});
document.addEventListener('change',e=>{if(e.target?.id==='flight-duration')updateFlightRange()});
function setWeatherMapFullscreen(expanded){
 const shell=$('weather-map-shell'),btn=$('weather-map-fullscreen');
 if(!shell||!btn)return;
 shell.classList.toggle('wx-map-expanded',expanded);
 document.body.classList.toggle('wx-map-open',expanded);
 btn.setAttribute('aria-pressed',String(expanded));
 btn.setAttribute('aria-label',expanded?'Quitter le plein écran':'Afficher la carte en plein écran');
 btn.title=expanded?'Quitter le plein écran':'Plein écran';
 btn.innerHTML=expanded?'✕ <span>Quitter le plein écran</span>':'⛶ <span>AGRANDIR LA CARTE</span>';
 if(map){requestAnimationFrame(()=>{map.invalidateSize();setTimeout(()=>map.invalidateSize(),180)})}
}
document.addEventListener('click',e=>{
 if(e.target.closest('#weather-map-fullscreen')){
  setWeatherMapFullscreen(!$('weather-map-shell')?.classList.contains('wx-map-expanded'));
 }
 if(e.target.closest('#simbrief-clear-airports')){
  for(const id of ['simbrief-departure','simbrief-arrival']){const el=$(id);if(el){el.value='';el.dispatchEvent(new Event('input',{bubbles:true}))}}
  map?.closePopup();
 }
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!expandedAirportCode&&$('weather-map-shell')?.classList.contains('wx-map-expanded'))setWeatherMapFullscreen(false);
});

document.addEventListener('DOMContentLoaded',()=>{
 const sel=$('flight-duration');if(!sel)return;
 for(let m=90;m<=300;m+=15){const option=document.createElement('option');option.value=String(m);option.textContent=Math.floor(m/60)+' h '+String(m%60).padStart(2,'0');sel.appendChild(option)}
 sel.value='120';updateFlightRange();
});
function popupAirportActions(icao){
 const code=safe(icao);
 return '<div class="wx-popup-actions"><button type="button" data-flight-airport="'+code+'" data-flight-field="departure">✈ Départ</button><button type="button" data-flight-airport="'+code+'" data-flight-field="arrival">⌖ Arrivée</button></div>';
}

let worldIndexPromise,worldRunwayPromise,worldMetadataPromise;const dynamicAirports=new Set(),airportLookupPending=new Set(),airportLookupFailed=new Map();
function selectedAirportCodes(){return ['simbrief-departure','simbrief-arrival'].map(id=>$(id)?.value.trim().toUpperCase()).filter(Boolean)}
function loadWorldAirportIndex(){return worldIndexPromise??=(fetch('world_airports.json').then(r=>{if(!r.ok)throw Error('Index indisponible');return r.json()}).catch(e=>{worldIndexPromise=null;throw e}))}
async function ensureSelectedAirport(code){
 if(!/^[A-Z0-9]{4}$/.test(code)||markerItem(code)||airportLookupPending.has(code)||Date.now()-(airportLookupFailed.get(code)||0)<60000)return;
 airportLookupPending.add(code);
 try{const world=await loadWorldAirportIndex().catch(()=>({})),a=world[code],f=[activeSimbriefFlight?.origin,activeSimbriefFlight?.destination,...(activeSimbriefFlight?.alternates||[])].find(x=>x?.icao===code);
 const p=a?{lat:+a[0],lon:+a[1],name:a[2],country_code:a[3]||f?.country_code}:f?{lat:+f.lat,lon:+f.lon,name:f.name,country_code:f.country_code}:null;
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){airportLookupFailed.set(code,Date.now());return}
 if(!selectedAirportCodes().includes(code)||markerItem(code))return;
 coordinates[code]={...p,...coordinates[code]};dynamicAirports.add(code);createMapItem(code,coordinates[code],p.name,null);applyFilters();
 updateFlightRange();window.MSFSFlightEFB?.ensureTAF(code);refreshAirportWeather(code);ensureWorldMetadata(code);
 }finally{airportLookupPending.delete(code)}
}
async function ensureWorldMetadata(code){if(coordinates[code]?.country_code)return;try{
 worldMetadataPromise??=fetch('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv').then(r=>{if(!r.ok)throw Error(r.status);return r.text()}).then(csv=>{const parse=s=>[...s.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>(m[1]??m[2]).replace(/""/g,'"')),lines=csv.split(/\r?\n/),cols=parse(lines.shift()),out={};for(const line of lines){const row=parse(line),v=k=>row[cols.indexOf(k)],id=v('ident');if(id?.length===4)out[id]={country_code:v('iso_country'),elevation_ft:v('elevation_ft')};}return out}).catch(e=>{worldMetadataPromise=null;throw e});
 const info=(await worldMetadataPromise)[code];if(info&&coordinates[code]){Object.assign(coordinates[code],info);updateAirportPopup(code);}
 }catch(e){console.warn('Métadonnées mondiales indisponibles',e)}}
async function ensureWorldRunways(code){
 if(runwayIndex[code]?.length)return;
 try{worldRunwayPromise??=fetch('https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv').then(r=>{if(!r.ok)throw Error(r.status);return r.text()}).then(csv=>{const parse=s=>[...s.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>(m[1]??m[2]).replace(/""/g,'"')),lines=csv.split(/\r?\n/),cols=parse(lines.shift()),out={};for(const line of lines){const row=parse(line),v=k=>row[cols.indexOf(k)],n=k=>v(k)?Number(v(k)):null,id=v('airport_ident');if(!id||!v('le_ident')||!v('he_ident'))continue;const pos=e=>{const lat=n(e+'_latitude_deg'),lon=n(e+'_longitude_deg');return lat!=null&&lon!=null?[lat,lon]:null};(out[id]??=[]).push({a:v('le_ident'),b:v('he_ident'),length_m:Math.round((n('length_ft')||0)*.3048),width_m:Math.round((n('width_ft')||0)*.3048),surface:v('surface'),closed:v('closed')==='1',a_pos:pos('le'),b_pos:pos('he'),a_heading:n('le_heading_degT'),b_heading:n('he_heading_degT')})}return out}).catch(e=>{worldRunwayPromise=null;throw e});
 const rows=(await worldRunwayPromise)[code];if(rows?.length){runwayIndex[code]=rows;updateAirportPopup(code)}
 }catch(e){console.warn('Pistes mondiales indisponibles',e)}
}

function wishlistLink(code){
 return 'https://github.com/Matthisfr/journal-msfs/issues/new?title='+encodeURIComponent('[AIRPORT-WISHLIST] ADD '+code)+'&body='+encodeURIComponent('Demande personnelle pour le Journal MSFS.');
}
function installAirportLongPress(el){
 let timer=null,start=null,handled=false,last=0;
 const clear=()=>{clearTimeout(timer);timer=null};
 const ignored=e=>e.target.closest?.('.leaflet-control,.leaflet-popup');
 async function identify(pos){
  const popup=L.popup({maxWidth:340}).setLatLng(pos).setContent('Identification de l’aéroport…').openOn(map);
  try{
   const index=await loadWorldAirportIndex();
   let best=null,min=12000;
   for(const [code,a] of Object.entries(index)){
    if(!Array.isArray(a)||!Number.isFinite(Number(a[0]))||!Number.isFinite(Number(a[1])))continue;
    const d=map.distance(pos,[Number(a[0]),Number(a[1])]);
    if(d<min){min=d;best={code,name:a[2],lat:a[0],lon:a[1]}}
   }
   if(!best){popup.setContent('Aucun aéroport à proximité. Zoome sur les pistes et réessaie.');return}
   const q=encodeURIComponent(best.code);
   popup.setLatLng([best.lat,best.lon]).setContent('<div class="airport-shop-popup"><strong>'+safe(airportPopupTitle(best.code,coordinates[best.code],best.name))+'</strong>'+popupAirportActions(best.code)+'<p><a href="'+safe(wishlistLink(best.code))+'" target="_blank" rel="noopener noreferrer">🛍️ Ajouter à ma liste de courses</a></p><a href="https://secure.simmarket.com/advanced_search_result.php?keywords='+q+'" target="_blank" rel="noopener noreferrer">SimMarket ↗</a> · <a href="https://flightsim.to/search?q='+q+'" target="_blank" rel="noopener noreferrer">Flightsim.to ↗</a></div>');
  }catch(e){popup.setContent('Index des aéroports indisponible. Réessaie dans quelques instants.')}
 }
 el.addEventListener('touchstart',e=>{
  clear();handled=false;if(e.touches.length!==1||ignored(e))return;
  const t=e.touches[0],rect=el.getBoundingClientRect();start={x:t.clientX,y:t.clientY};
  const pos=map.containerPointToLatLng([start.x-rect.left,start.y-rect.top]);
  timer=setTimeout(()=>{handled=true;last=Date.now();identify(pos);clear()},700);
 },{passive:true});
 el.addEventListener('touchmove',e=>{if(e.touches.length!==1||!start||Math.hypot(e.touches[0].clientX-start.x,e.touches[0].clientY-start.y)>12)clear()},{passive:true});
 for(const type of ['touchend','touchcancel'])el.addEventListener(type,()=>{clear();start=null},{passive:true});
 el.addEventListener('contextmenu',e=>{if(ignored(e))return;e.preventDefault();if(!handled||Date.now()-last>1500)identify(map.mouseEventToLatLng(e))});
 el.addEventListener('selectstart',e=>{if(!ignored(e))e.preventDefault()});
}

async function load(){
 if(map||loading)return;loading=true;
 const el=$('weather-map');if(!el)return;
 try{
  if(!window.L){await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)})}
  const [wr,cr,ar]=await Promise.all([fetch('weather_all.json',{cache:'no-store'}).then(async r=>r.ok?r:fetch('status.json',{cache:'no-store'})),fetch('airport_coordinates.json',{cache:'no-store'}),fetch('airports.json',{cache:'no-store'})]);
  if(!wr.ok||!cr.ok||!ar.ok)throw Error('Les données météo complètes ne sont pas encore publiées.');
  const [weather,coords,airports]=await Promise.all([wr.json(),cr.json(),ar.json()]);if(!weather.stations&&Array.isArray(weather.weather))weather.stations=weather.weather;
  await Promise.all([loadRunwayIndex()]);
  const updated=$('metar-header-updated');
  if(updated){
   const stamp=weather.checked_at||weather.updated_at||weather.generated_at;
   const date=stamp?new Date(stamp):null;
   updated.textContent=date&&!Number.isNaN(date.getTime())?'mis à jour le '+new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replace(',',' à'):'mise à jour non datée';
  }
  coordinates=coords;
  const names=new Map(airports.map(a=>[a.icao,a.name]));
  map=L.map(el,{worldCopyJump:true}).setView([35,10],3);
  map.on('dragstart',()=>document.dispatchEvent(new Event('msfs:tracking-user-pan')));
  installAirportLongPress(el);
  // Mêmes fonds que la carte des aéroports : raster immédiatement disponible,
  // fonds vectoriels ajoutés si MapLibre peut se charger.
  const baseMaps={
   'Plan':L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}),
   'Satellite':L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles &copy; Esri and contributors'}),
   'Relief':L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'&copy; OpenTopoMap contributors &copy; OpenStreetMap'})
  };
  const selectedStyle=(()=>{try{return localStorage.getItem('msfs-weather-map-style')||'Plan'}catch{return 'Plan'}})();
  let mapStyles;
  const showMapStyles=()=>{if(mapStyles)map.removeControl(mapStyles);mapStyles=L.control.layers(baseMaps,null,{position:'topleft',collapsed:true}).addTo(map)};
  (baseMaps[selectedStyle]||baseMaps.Plan).addTo(map);
  showMapStyles();
  if(radarRequest)applyRadar();
  map.on('baselayerchange',e=>{try{localStorage.setItem('msfs-weather-map-style',e.name)}catch(_){}});
  // Les fonds vectoriels ne doivent jamais bloquer les METAR.
  (async()=>{
   try{
    const loadScript=src=>new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=src;script.onload=resolve;script.onerror=reject;document.head.appendChild(script)});
    if(!document.getElementById('maplibre-map-styles')){const css=document.createElement('link');css.id='maplibre-map-styles';css.rel='stylesheet';css.href='https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.css';document.head.appendChild(css)}
    if(!window.maplibregl)await loadScript('https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.js');
    if(!L.maplibreGL)await loadScript('https://cdn.jsdelivr.net/npm/@maplibre/maplibre-gl-leaflet@0.1.1/leaflet-maplibre-gl.js');
    if(!L.maplibreGL)return;
    for(const [name,style] of Object.entries({'Sombre':'dark','Fiord':'fiord','Positron':'positron','Liberty':'liberty','Bright':'bright'})){
     baseMaps[name]=L.maplibreGL({style:'https://tiles.openfreemap.org/styles/'+style,attribution:'&copy; OpenFreeMap &copy; OpenStreetMap contributors'});
    }
    showMapStyles();
    if(baseMaps[selectedStyle]&&['Sombre','Fiord','Positron','Liberty','Bright'].includes(selectedStyle)){
     map.eachLayer(layer=>{if(Object.values(baseMaps).includes(layer))map.removeLayer(layer)});
     baseMaps[selectedStyle].addTo(map);
    }
   }catch(e){console.warn('Fonds vectoriels météo indisponibles, fonds classiques conservés',e)}
  })();
  layer=L.layerGroup().addTo(map);
  const bounds=renderWeatherStations(weather,coords,names);
  document.dispatchEvent(new Event('msfs:avi-map-ready'));
  weatherStamp=weather.checked_at||weather.updated_at||weather.generated_at||null;
  updateFlightRange();
  if(bounds.length&&!rangeCircle&&!routeLine)map.fitBounds(bounds,{padding:[28,28],maxZoom:4});

 }catch(e){el.innerHTML='<p class="error">'+safe(e.message)+'</p>'}finally{loading=false}
}

// Actualisation locale : les données NOAA publiées restent la référence commune.
const weatherSourceChoices=new Map();
const localReports=new Map(),airportRefreshPending=new Set(),airportRefreshMessages=new Map();
const LIVE_REFRESH_MS=5*60*1000,airportRefreshAttempts=new Map(),airportDataPending=new Set(),airportSIStatus=new Map(),liveRunwayActivity=new Map();
let sayintentionsEndpoint=null;
const profile=()=>window.MSFSWeatherProfile;
let runwayIndex={},runwayActivity={},runwayActivityPending=null,runwayActivityLastCheck=0,runwayActivityLastSuccess=false;
async function loadAirportLiveConfig(){
 try{
  const response=await fetch('airport_live_config.json',{cache:'no-store'});if(!response.ok)return;
  const config=await response.json();if(typeof config?.sayintentions_endpoint!=='string')return;
  const endpoint=new URL(config.sayintentions_endpoint);
  if(endpoint.protocol==='https:'&&endpoint.hostname.endsWith('.workers.dev')&&endpoint.pathname==='/airport'&&!endpoint.username&&!endpoint.password&&!endpoint.search&&!endpoint.hash)sayintentionsEndpoint=endpoint.href;
 }catch(_){/* GitHub Pages cache remains usable without the live service. */}
}
function activityFor(code){
 const current=runwayActivity[code],live=liveRunwayActivity.get(code);
 return live&&(!current||Date.parse(live.checked_at)>=Date.parse(current.checked_at))?live:current;
}
function publishedSIStatus(code,loaded){
 const current=activityFor(code);
 if(!loaded)return 'SayIntentions : publication indisponible'+(current?' ; dernier bulletin conservé.':'.');
 if(!current?.atis)return 'SayIntentions : aucun ATIS disponible dans la dernière publication.';
 const stamp=Date.parse(current.checked_at);
 if(!Number.isFinite(stamp))return 'SayIntentions : ATIS publié, heure inconnue.';
 const age=Date.now()-stamp;
 const date=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp))+' UTC';
 return 'SayIntentions : '+(age>2*60*60*1000||age< -300000?'ancien ATIS publié':'dernier ATIS publié')+' · '+date+'.';
}
const siStorageKey='journal-msfs-si-credentials';
function siCredentials(){try{return JSON.parse(localStorage.getItem(siStorageKey)||'null')}catch(_){return null}}
function siSetup(){const old=siCredentials();const api=prompt('SayIntentions : clé API personnelle',old?.api||'');if(!api)return false;const developer=prompt('SayIntentions : clé développeur',old?.developer||'');if(!developer)return false;try{localStorage.setItem(siStorageKey,JSON.stringify({api:api.trim(),developer:developer.trim()}));return true}catch(_){return false}}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-si-setup]');if(!b)return;if(siSetup())refreshAirportData(b.dataset.siSetup,true)});
async function refreshLiveSayIntentions(code,force=false){
 const keys=siCredentials();
 if(!keys?.api||!keys?.developer){const loaded=await refreshPublishedRunways(force);airportSIStatus.set(code,publishedSIStatus(code,loaded)+' Clés SI nécessaires pour le direct.');return}
 airportSIStatus.set(code,'SayIntentions : récupération de l’ATIS…');updateAirportPopup(code);
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),22000);
 try{
  const url=new URL('https://apipri.sayintentions.ai/sapi/getWX');url.searchParams.set('api_key',keys.api);url.searchParams.set('icao',code);
  const response=await fetch(url.href,{cache:'no-store',credentials:'omit',headers:{'X-Developer-Key':keys.developer,Accept:'application/json'},signal:controller.signal});
  if(!response.ok)throw Error('ATIS indisponible');
  const data=await response.json(),a=data.airports?.find(x=>String(x.airport).toUpperCase()===code);if(!a)throw Error('Aéroport absent');
  const atis=String(a.atis_cpdlc||a.atis||'').slice(0,6000),normalize=x=>window.MSFSRunways?.runwayCode(x)||'',codes=x=>[...new Set((String(x||'').match(/\b\d{1,2}[LRC]?\b/gi)||[]).map(normalize).filter(Boolean))];
  const roles=pattern=>[...new Set([...atis.toUpperCase().matchAll(pattern)].flatMap(m=>codes(m[1])))];
  const arrival=roles(/\b(?:ARVG|ARRIVING|ARRIVAL|LANDING)\s+(?:RWYS?|RUNWAYS?)\s+((?:\d{1,2}[LRC]?)(?:\s*(?:,|AND|\/)\s*\d{1,2}[LRC]?)*)/g);
  const departure=roles(/\b(?:DPTG|DEPARTING|DEPARTURE|TAKEOFF)\s+(?:RWYS?|RUNWAYS?)\s+((?:\d{1,2}[LRC]?)(?:\s*(?:,|AND|\/)\s*\d{1,2}[LRC]?)*)/g);
  const combined=roles(/\b(?:ARVG|ARRIVING|ARRIVAL|LANDING|ARR|DPTG|DEPARTING|DEPARTURE|TAKEOFF|DEP)S?\s*(?:AND|&|\/|ET)\s*(?:ARVG|ARRIVING|ARRIVAL|LANDING|ARR|DPTG|DEPARTING|DEPARTURE|TAKEOFF|DEP)S?\s+(?:RWYS?|RUNWAYS?)\s+((?:\d{1,2}[LRC]?)(?:\s*(?:,|AND|\/)\s*\d{1,2}[LRC]?)*)/g);
  for(const rw of combined){if(!arrival.includes(rw))arrival.push(rw);if(!departure.includes(rw))departure.push(rw)}
  liveRunwayActivity.set(code,{atis,arrival,departure,active:codes(a.active_runway),checked_at:new Date().toISOString(),state:'ok'});
  airportSIStatus.set(code,atis?'✓ ATIS SayIntentions actualisé.':'SayIntentions : aucun ATIS disponible.');
 }catch(_){airportSIStatus.set(code,'SayIntentions : actualisation indisponible ; vérifie les clés ou réessaie.')}finally{clearTimeout(timeout);updateAirportPopup(code)}
}
async function refreshAirportData(code,force=false){
 if(!/^[A-Z0-9]{4}$/.test(code)||!markerItem(code)||airportDataPending.has(code))return;
 window.MSFSFlightEFB?.ensureTAF(code);ensureWorldRunways(code);ensureWorldMetadata(code);
 const previous=airportRefreshAttempts.get(code);
 if(!force&&previous!==undefined&&Date.now()-previous<LIVE_REFRESH_MS)return;
 airportRefreshAttempts.set(code,Date.now());airportDataPending.add(code);
 try{
  updateAirportPopup(code);
  await Promise.allSettled([refreshAirportWeather(code),refreshLiveSayIntentions(code,force)]);
 }finally{airportDataPending.delete(code);updateAirportPopup(code)}
}
async function loadRunwayIndex(){
 try{const response=await fetch('airport_runways.json',{cache:'no-store'});if(response.ok){const data=await response.json();if(data?.airports&&typeof data.airports==='object')runwayIndex=data.airports}}
 catch(error){console.warn('Index pistes indisponible',error)}
}
async function refreshPublishedRunways(force=false){
 if(runwayActivityPending)return runwayActivityPending;
 if(!force&&Date.now()-runwayActivityLastCheck<55000)return runwayActivityLastSuccess;
 runwayActivityPending=(async()=>{
  try{
   const response=await fetch('runway_activity.json',{cache:'no-store'});if(!response.ok)throw Error('ATIS publié indisponible');
   const data=await response.json();if(!data?.airports||typeof data.airports!=='object'||Array.isArray(data.airports))throw Error('ATIS publié invalide');
   // Un CDN peut encore servir une ancienne publication. Garder la version
   // la plus récente de chaque terrain, y compris les mises à jour prioritaires.
   const merged={...runwayActivity};
   for(const [code,value] of Object.entries(data.airports)){
    const time=Date.parse(value?.checked_at),prior=Date.parse(merged[code]?.checked_at);
    if(/^[A-Z0-9]{4}$/.test(code)&&Number.isFinite(time)&&(!Number.isFinite(prior)||time>=prior))merged[code]=value;
   }
   runwayActivity=merged;runwayActivityLastSuccess=true;
   return true;
  }catch(error){runwayActivityLastSuccess=false;console.warn('Configuration SayIntentions indisponible',error);return false}
  finally{
   runwayActivityLastCheck=Date.now();runwayActivityPending=null;
   for(const item of [...weatherMarkers,...missingMarkers])if(item.marker.isPopupOpen()||item.icao===expandedAirportCode){
    if(!sayintentionsEndpoint)airportSIStatus.set(item.icao,publishedSIStatus(item.icao,runwayActivityLastSuccess));
    updateAirportPopup(item.icao);
   }
  }
 })();
 return runwayActivityPending;
}
function airportWeatherSelection(item){
 const requested=weatherSourceChoices.get(item.icao)||'atis';
 if(requested==='taf'){
  const api=window.MSFSFlightEFB,taf=api?.tafSelection(item.icao);
  if(taf?.data)return {...taf,requested};
  const status=api?.tafStatus(item.icao);
  return {source:'none',requested,data:null,reason:status==='loading'?'Recherche du TAF NOAA…':api?.hasTAF(item.icao)?'Le TAF ne couvre pas l’heure consultée.':'Aucun TAF exploitable pour cet aéroport.'};
 }
 const chosen=profile()?.chooseWeatherSource(item.report,activityFor(item.icao),requested);
 return chosen||{source:'none',data:null,reason:'Module météo indisponible'};
}
function weatherSourceControls(item,selection){
 const label=selection.source==='taf'?'TAF NOAA · prévision '+selection.forecastLabel:selection.source==='atis'?'ATIS SayIntentions':selection.requested==='taf'?'TAF NOAA · indisponible':selection.source==='metar'?'METAR'+(selection.station?' · '+selection.station:'')+(item.report?.manual_source?' · '+item.report.manual_source:''):'Indisponible';
 const stamp=Number.isFinite(selection.observedAt)?' · '+new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(selection.observedAt))+' UTC':'';
 const buttons=[['atis','ATIS SayIntentions'],['metar','METAR'],['taf','TAF']].map(([value,name])=>'<button type="button" data-wx-weather-source="'+value+'" data-wx-source-airport="'+safe(item.icao)+'" aria-pressed="'+((selection.requested||selection.source)===value)+'">'+name+'</button>').join('');
 return '<div class="wx-source-switch"><div class="wx-source-buttons" role="group" aria-label="Source des dessins météo">'+buttons+'</div><div class="wx-source-current"><strong>Source des dessins : </strong>'+'<span style="font-weight:600;color:'+(selection.source==='taf'?'#176ba9':Number.isFinite(selection.observedAt)?Date.now()-selection.observedAt<=3600000?'#167044':Date.now()-selection.observedAt<=7200000?'#9a5700':'#b42318':'#526c7c')+'">'+safe(label+stamp)+'</span>'+(selection.old?' · bulletin ancien':'')+(selection.reason?'<span> · '+safe(selection.reason)+'</span>':'')+'</div></div>';
}
let radioIndex=null,radioLoading=false,radioFailed=false,radioReady=false,officialRadio={},radioChecked='';
async function loadRadioIndex(){
 if(radioReady||radioLoading)return;
 radioLoading=true;
 try{let data=null;
 const officialPromise=fetch('airport_frequencies_official.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(d=>{if(d?.airports)officialRadio=d.airports}).catch(()=>{});
 try{const response=await fetch('airport_frequencies.json',{cache:'no-cache'});if(response.ok)data=await response.json()}catch(_){}
 if(!data?.airports){
  for(const url of ['https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airport-frequencies.csv','https://raw.githubusercontent.com/davidmegginson/ourairports-data/master/airport-frequencies.csv']){
   try{const response=await fetch(url);if(!response.ok)continue;const csv=await response.text();const parse=line=>[...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>(m[1]??m[2]).replace(/""/g,'"'));const lines=csv.replace(/^\uFEFF/,'').split(/\r?\n/),headers=parse(lines.shift()),idx=k=>headers.indexOf(k),airports={};if(idx('airport_ident')<0||idx('frequency_mhz')<0)continue;for(const line of lines){const row=parse(line),code=row[idx('airport_ident')],freq=Number(row[idx('frequency_mhz')]);if(!code||freq<118||freq>136.975||!Number.isFinite(freq))continue;(airports[code]??=[]).push({type:row[idx('type')],mhz:freq.toFixed(3)})}if(Object.keys(airports).length>1000){data={airports};break}}catch(_){}
  }
 }
 await officialPromise; if(!data?.airports&&!Object.keys(officialRadio).length)throw Error('Database unavailable');radioIndex=data?.airports||{};radioChecked=data?.checked_at||'';radioFailed=false;radioReady=true}
 catch(_){radioFailed=true}
 finally{radioLoading=false;for(const item of [...weatherMarkers,...missingMarkers])if(item.marker.isPopupOpen()||item.icao===expandedAirportCode)updateAirportPopup(item.icao);document.dispatchEvent(new CustomEvent('msfs:airport-briefing-refresh'))}
}
function radioSection(code){
 const bulletin=String(activityFor(code)?.atis||'');
 const official=officialRadio[code];
 const roles=[['ATIS','ATIS|D-ATIS'],['CLEARANCE','CLEARANCE(?: DELIVERY)?|CLNC|DEL|CLD'],['GND','GROUND|GND'],['TWR','TOWER|TWR'],['DEP','DEPARTURE|DEP'],['APP','APPROACH|APP']];
 const extras=[['CTAF','CTAF'],['UNICOM','UNIC|UNICOM'],['AFIS','AFIS'],['AWOS','AWOS'],['ASOS','ASOS']];
 const rows=official?.rows?.map(x=>({type:x[0],mhz:x[1],label:x[2]||''}))||radioIndex?.[code]||[];
 for(const extra of extras)if(rows.some(x=>new RegExp('^(?:'+extra[1]+')$','i').test(x.type)))roles.push(extra);
 const source=official?.source==='SIA'?'SIA · AIP France':official?.source==='FAA'?'FAA · NASR':'OurAirports';
 const cycle=official?.cycle||'';
 const stale=cycle&&Date.now()>=Date.parse(cycle+'T00:00:00Z')+28*86400000;
 const validCycle=/^\d{4}-\d{2}-\d{2}$/.test(cycle);
 const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
 const dateParts=cycle.split('-');
 const sourceLink=official?.source==='SIA'&&validCycle?'https://www.sia.aviation-civile.gouv.fr/media/dvd/eAIP_'+dateParts[2]+'_'+months[Number(dateParts[1])-1]+'_'+dateParts[0]+'/FRANCE/AIRAC-'+cycle+'/html/eAIP/FR-AD-2.'+encodeURIComponent(code)+'-fr-FR.html':official?.source==='FAA'?'https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/'+(validCycle?cycle+'/':''):'https://ourairports.com/data/';
 let sourceText='<a href="'+sourceLink+'" target="_blank" rel="noopener noreferrer">'+safe(source)+'</a>';
 if(cycle)sourceText+=' · AIRAC du '+safe(cycle)+(stale?' · cycle ancien':'');
 else if(radioChecked)sourceText+=' · collecte '+safe(radioChecked.slice(0,10));
 return '<section><h4>Fréquences radio</h4><div class="wx-profile-values">'+roles.map(([label,pattern])=>{
 const re=new RegExp('^(?:'+pattern+')$','i');
 const values=rows.filter(x=>re.test(x.type)).map(x=>({mhz:x.mhz,label:x.label||''}));
 // SayIntentions is a simulation-only supplement, never overrides official values.
 if(!official){
  const m=bulletin.match(new RegExp('\\b(?:'+pattern+')\\s*(?:FREQ(?:UENCY)?\\s*)?[:=]?\\s*(1[123][0-9]\\.[0-9]{1,3})\\b','i'));
  if(m&&!values.some(v=>Number(v.mhz)===Number(m[1])))values.push({mhz:m[1],label:'SI'});
 }
 const seen=new Set(), display=values.filter(v=>!seen.has(v.mhz+'|'+v.label)&&seen.add(v.mhz+'|'+v.label)).map(v=>safe(v.mhz)+' MHz'+(v.label?' <small>· '+safe(v.label)+'</small>':'')).join('<br>');
 return '<div style="background:#e8f0f6;color:#173b55;border-radius:6px;padding:8px"><strong>'+label+'</strong><br>'+ (display||'—')+'</div>'}).join('')+'</div><small>'+ (radioLoading?'Chargement des fréquences… ':radioFailed?'Bases momentanément indisponibles. ':'')+(official?'<strong>Source officielle :</strong> ': 'Source secondaire : ')+sourceText+' · Données indicatives pour simulation uniquement.</small></section>';
}
function runwaySection(item,selection,expanded=false){
 const module=window.MSFSRunways;
 if(!module)return '';
 return module.render(runwayIndex[item.icao],activityFor(item.icao),selection.data?.wind||null,{icao:item.icao,approximate:selection.approximate===true,windSource:selection.source==='taf'?'TAF · prévision':selection.source==='atis'?'ATIS SayIntentions':selection.source==='metar'?'METAR':'',includeAtis:!expanded,liveConfigured:!!sayintentionsEndpoint});
}



function markerItem(code){return weatherMarkers.find(x=>x.icao===code)||missingMarkers.find(x=>x.icao===code)}
function popupOptions(){
 const el=$('weather-map');
 return {maxWidth:Math.min(450,Math.max(240,(el?.clientWidth||450)-48)),minWidth:Math.min(260,Math.max(220,(el?.clientWidth||450)-48)),maxHeight:Math.max(180,Math.min(610,(el?.clientHeight||510)-65))};
}
// La fenêtre plein écran est dans la couche supérieure du navigateur, hors
// des transformations et du rognage Leaflet, même si la carte est agrandie.
function installAirportPopupZoom(item){
 const popup=item.marker.getPopup(),container=popup?.getElement?.();
 if(!container||container.querySelector('.wx-popup-zoom'))return;
 const close=container.querySelector('.leaflet-popup-close-button');
 if(!close)return;
 container.classList.add('wx-popup-expandable');
 const button=document.createElement('button');
 button.type='button';button.className='wx-popup-window-button wx-popup-zoom';button.textContent='⛶';
 button.title='Agrandir la fenêtre';button.setAttribute('aria-label','Agrandir la fenêtre en plein écran');
 button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openAirportFullscreen(item.icao)});
 close.before(button);
}
function ensureAirportDialog(){
 if(airportDialog)return airportDialog;
 const dialog=document.createElement('dialog');
 dialog.id='wx-airport-dialog';dialog.className='wx-airport-dialog';
 dialog.innerHTML='<div class="wx-airport-dialog-controls"><button type="button" class="wx-popup-window-button" data-wx-dialog-restore title="Réduire la fenêtre" aria-label="Réduire la fenêtre">❐</button><button type="button" class="wx-popup-window-button" data-wx-dialog-close title="Fermer la fenêtre" aria-label="Fermer la fenêtre">×</button></div><div class="wx-airport-dialog-body"></div>';
 dialog.querySelector('[data-wx-dialog-restore]').addEventListener('click',()=>closeAirportFullscreen(true));
 dialog.querySelector('[data-wx-dialog-close]').addEventListener('click',()=>closeAirportFullscreen(false));
 dialog.addEventListener('cancel',e=>{e.preventDefault();closeAirportFullscreen(true)});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeAirportFullscreen(true)}});
 document.body.appendChild(dialog);airportDialog=dialog;
 return dialog;
}
function renderAirportDialog(item){
 if(!airportDialog||expandedAirportCode!==item.icao)return;
 const body=airportDialog.querySelector('.wx-airport-dialog-body');
 const scroll=body.scrollTop;
 body.innerHTML=airportWeatherPopup(item,true);
 body.scrollTop=scroll;
 airportDialog.setAttribute('aria-label',airportPopupTitle(item.icao,coordinates[item.icao],item.name));
}
function openAirportFullscreen(code){
 const item=markerItem(code);
 if(!item||expandedAirportCode===code)return;
 const dialog=ensureAirportDialog();
 expandedAirportCode=code;renderAirportDialog(item);
 dialog.querySelector('.wx-airport-dialog-body').scrollTop=0;
 document.body.classList.add('wx-airport-dialog-open');
 if(!dialog.open){
  if(typeof dialog.showModal==='function')dialog.showModal();
  else dialog.setAttribute('open','');
 }
 dialog.querySelector('[data-wx-dialog-restore]').focus({preventScroll:true});
}
function closeAirportFullscreen(restore){
 if(!expandedAirportCode||!airportDialog)return;
 const code=expandedAirportCode;expandedAirportCode=null;
 if(airportDialog.open&&typeof airportDialog.close==='function')airportDialog.close();
 else airportDialog.removeAttribute('open');
 document.body.classList.remove('wx-airport-dialog-open');
 if(restore){
  const item=markerItem(code);
  if(item&&layer?.hasLayer(item.marker)){
   if(!item.marker.isPopupOpen())item.marker.openPopup();
   installAirportPopupZoom(item);
   item.marker.getPopup()?.getElement?.()?.querySelector('.wx-popup-zoom')?.focus({preventScroll:true});
  }
 }else map?.closePopup();
}
function weatherMarkerIcon(code,report){
 if(!report)return L.divIcon({className:'wx-marker wx-missing',html:'<span class="wx-symbol">❔</span><span class="wx-icao">'+safe(code)+'</span>',iconSize:[65,58],iconAnchor:[32,29]});
 const symbol=weatherIcon(report),category=flightCategory(report),dot=WX_CATEGORY_COLORS[category]?'<span class="wx-map-category-dot" style="--wx-cat:'+WX_CATEGORY_COLORS[category]+'" title="'+category+'" aria-label="'+category+'"></span> ':'';
 return L.divIcon({className:'wx-marker'+(report.approximate?' wx-nearby':''),html:'<span class="wx-symbol">'+symbol.html+'</span><span class="wx-icao">'+dot+safe(code)+(report.approximate?' <span class="wx-nearby-star" aria-label="Météo approximative" title="Météo approximative">★</span>':'')+'</span>',iconSize:[82,80],iconAnchor:[41,40]});
}
function airportWeatherActions(code,embedded=false){
 const pending=airportRefreshPending.has(code)||airportDataPending.has(code);
 return (embedded?'<div class="wx-popup-actions"></div>':popupAirportActions(code)).replace('</div>','<button type="button" class="wx-airport-refresh" data-wx-refresh-airport="'+safe(code)+'"'+(pending?' disabled':'')+'>'+(pending?'⏳ Recherche…':'↻ Tout actualiser')+'</button></div>')+ '<button type="button" data-si-setup="'+safe(code)+'">'+(siCredentials()?'⚙ SI':'Configurer SayIntentions')+'</button>'+ (pending?'<span role="status" aria-label="Chargement" style="display:inline-block;width:12px;height:12px;border:2px solid #aac2d0;border-top-color:#176ca0;border-radius:50%;animation:wx-si-spin .8s linear infinite"></span><style>@keyframes wx-si-spin{to{transform:rotate(360deg)}}</style>':'')+'<div class="wx-refresh-status" role="status" aria-live="polite">'+[airportRefreshMessages.get(code),airportSIStatus.get(code)].filter(Boolean).map(x=>'<div>'+safe(x)+'</div>').join('')+'</div>';
}
function airportWeatherPopup(item,expanded=false,embedded=false){
 const code=item.icao,a=item.report,c=coordinates[code],selection=airportWeatherSelection(item);
 const title=safe(airportPopupTitle(code,c,a?.approximate?null:a?.name,item.name));
 const start='<div class="wx-popup"><h3>'+(['atis','taf'].includes(selection.source)?weatherIconFromProfile(selection.data).html:selection.requested==='taf'?'❔ ':a?weatherIcon(a).html:'❔ ') +title+'</h3>';
 const actions=airportWeatherActions(code,embedded),approx=a?.approximate===true,source=String(a?.source_icao||'');
 const origin=source+(a?.source_name&&a.source_name!==source?' — '+a.source_name:'');
 const warning=approx?'<div class="wx-nearby-warning"><strong>★ MÉTÉO APPROXIMATIVE (METAR)</strong><br>Pas de METAR local récent. Bulletin de la station voisine '+safe(origin)+' à '+safe(Number(a.distance_nm).toLocaleString('fr-FR',{maximumFractionDigits:1}))+' NM.<br>Les conditions locales peuvent être très différentes.</div>':'';
 const d=new Date(a?.observed_at),stamp=Number.isFinite(d.getTime())?new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d)+' UTC':'Heure inconnue';
 const ofp=[activeSimbriefFlight?.origin,activeSimbriefFlight?.destination,...(activeSimbriefFlight?.alternates||[])].find(p=>p?.icao===code);
 const ta=Number(ofp?.transition_altitude_ft)||Number(String(activityFor(code)?.atis||'').match(/\b(?:TRANSITION ALTITUDE|TRANS ALT)\s*(?:IS\s*)?(\d[\d ,]{2,6})/i)?.[1]?.replace(/[ ,]/g,''))||null;
 const header=start+'<p class="efb-transition"><b>Altitude de transition :</b> '+(ta?safe(ta.toLocaleString('fr-FR'))+' ft · '+(ofp?.transition_altitude_ft?'OFP SimBrief':'ATIS SayIntentions'):'non renseignée')+'</p>'+actions+weatherSourceControls(item,selection);
 const tafBlock=selection.requested==='taf'?(window.MSFSFlightEFB?.tafBriefing(code,selection)||'<p>Module TAF indisponible.</p>'):'';
 const weather=selection.source==='taf'?tafBlock+profile().renderParsed(selection.data,{sourceLabel:'TAF NOAA · '+selection.forecastLabel}):selection.source==='atis'?profile().renderParsed(selection.data,{sourceLabel:'ATIS SayIntentions'}):selection.source==='metar'?profile().render(a.raw,{approximate:approx,source,sourceLabel:'METAR'}) :selection.requested==='taf'?tafBlock+'<p>Pas de dessin TAF pour cette heure.</p>':'<p>Aucun bulletin météo exploitable pour les dessins.</p>';
 const runways=runwaySection(item,selection,expanded)+radioSection(code);
 const atis=expanded?(window.MSFSRunways?.renderAtis?.(activityFor(code),{liveConfigured:!!sayintentionsEndpoint})||''):'';
 const metar='<h4>METAR / Bulletin original</h4>'+warning+(a?'<p class="wx-observation"><strong>Observation METAR'+(approx?' de '+safe(source):'')+' :</strong> '+safe(stamp)+(a.manual_source?'<span class="wx-source-note">Source : VATSIM · actualisation locale sur cet appareil</span>':'')+'</p><pre class="wx-metar-raw">'+safe(a.raw||'METAR absent')+'</pre><h4>Décodage du METAR'+(approx?' voisin':'')+'</h4>'+decode(a.raw):'<p>Aucun METAR local récent ni bulletin voisin admissible dans un rayon de 50 NM.</p>');
 // Chaque colonne est indépendante de la hauteur de l'autre. Le METAR
 // et l'ATIS restent sous la météo, indépendamment de la hauteur des pistes.
 return header+(expanded?'<div class="wx-airport-columns"><div class="wx-airport-column wx-airport-weather-column">'+weather+atis+metar+(window.MSFSFlightEFB?.airportDetails(code,selection.requested==='taf')||'')+'</div><div class="wx-airport-column wx-airport-runways-column">'+runways+'</div></div>':weather+runways+metar+(window.MSFSFlightEFB?.airportDetails(code,selection.requested==='taf')||''))+'</div>';
}
function setItemWeather(item,report){
 item.report=report||null;
 item.approximate=report?.approximate===true;
 item.flight=report?flightCategory(report):null;
 item.kinds=report?weatherKinds(report):[];
}
function createMapItem(code,c,name,report){
 const item={icao:code,name,marker:L.marker([Number(c.lat),Number(c.lon)],{icon:weatherMarkerIcon(code,report)})};
 setItemWeather(item,report);
 item.marker.bindPopup(()=>airportWeatherPopup(item),popupOptions());
 item.marker.on('add',updateAirportLabelColors);
 item.marker.on('popupclose',()=>setTimeout(()=>{if(!restoringAirportCode)applyFilters()},0));
 item.marker.on('popupopen',()=>{Object.assign(item.marker.getPopup().options,popupOptions());item.marker.getPopup().update();installAirportPopupZoom(item);loadRadioIndex();return refreshAirportData(code)});
 (report?weatherMarkers:missingMarkers).push(item);
 return item;
}
function updateAirportPopup(code){
 const item=markerItem(code);
 if(item){item.marker.setPopupContent(()=>airportWeatherPopup(item));renderAirportDialog(item)}
 document.dispatchEvent(new CustomEvent('msfs:airport-briefing-refresh',{detail:{icao:code}}));
}
function installLocalReport(code,report){
 if(!profile()?.recent(report))return false;
 const item=markerItem(code);
 const chosen=profile().chooseReport(item?.report,report);
 if(!item||chosen!==report)return false;
 localReports.set(code,report);
 const wasMissing=!item.report;
 setItemWeather(item,report);
 if(wasMissing){const index=missingMarkers.indexOf(item);if(index>=0)missingMarkers.splice(index,1);weatherMarkers.push(item)}
 item.marker.setIcon(weatherMarkerIcon(code,report));
 updateAirportLabelColors();
 applyFilters();
 return true;
}
async function refreshAirportWeather(code){
 if(!/^[A-Z0-9]{4}$/.test(code)||!markerItem(code)||airportRefreshPending.has(code))return;
 if(!profile()){airportRefreshMessages.set(code,'Module météo indisponible : rechargez la page.');updateAirportPopup(code);return}
 airportRefreshPending.add(code);
 airportRefreshMessages.set(code,'Recherche du dernier bulletin de '+code+'…');updateAirportPopup(code);
 try{
  let next=await profile().fetchStation(code);
  const old=markerItem(code)?.report;
  if(next){
   if(!old||old.approximate||profile().newerOrCorrected(next,old)){
    airportRefreshMessages.set(code,installLocalReport(code,next)?'✓ METAR local chargé depuis VATSIM.':'✓ Bulletin local plus récent conservé.');
   }else airportRefreshMessages.set(code,'✓ Aucun bulletin local plus récent ; METAR actuel conservé.');
  }else if(old?.approximate&&/^[A-Z0-9]{4}$/.test(old.source_icao)){
   airportRefreshMessages.set(code,'Pas de METAR local récent. Recherche de la station voisine '+old.source_icao+'…');updateAirportPopup(code);
   const nearby=await profile().fetchStation(old.source_icao);
   if(nearby){
    const current=markerItem(code)?.report;
    if(current&&!current.approximate&&profile().recent(current)){
     airportRefreshMessages.set(code,'✓ Un METAR local est disponible ; bulletin local conservé.');
    }else if(!current||profile().newerOrCorrected(nearby,current)){
     const report={...old,...nearby,icao:code,source_icao:old.source_icao,source_name:old.source_name,approximate:true};
     airportRefreshMessages.set(code,installLocalReport(code,report)?'✓ Bulletin voisin actualisé ; aucun METAR local récent.':'✓ Bulletin plus récent conservé.');
    }else airportRefreshMessages.set(code,'Aucun bulletin local plus récent ; observation voisine conservée.');
   }else airportRefreshMessages.set(code,'Aucun METAR récent trouvé pour '+code+' ou sa station voisine ; bulletin précédent conservé.');
  }else airportRefreshMessages.set(code,'Aucun METAR local récent trouvé. Les données précédentes restent affichées.');
 }catch(error){
  console.warn('Actualisation individuelle impossible',code,error);
  airportRefreshMessages.set(code,'Actualisation indisponible pour le moment. Les données précédentes sont conservées.');
 }finally{airportRefreshPending.delete(code);updateAirportPopup(code)}
}
document.addEventListener('click',e=>{
 const btn=e.target.closest?.('[data-wx-weather-source]');if(!btn)return;
 const code=btn.dataset.wxSourceAirport,value=btn.dataset.wxWeatherSource;
 if(!markerItem(code)||!['atis','metar','taf'].includes(value))return;
 e.preventDefault();weatherSourceChoices.set(code,value);if(value==='taf')window.MSFSFlightEFB?.ensureTAF(code);updateAirportPopup(code);
});
document.addEventListener('click',e=>{const btn=e.target.closest?.('[data-wx-refresh-airport]');if(btn){e.preventDefault();refreshAirportData(btn.dataset.wxRefreshAirport,true)}});

function renderWeatherStations(weather,coords,names){
  const openCode=expandedAirportCode||[...weatherMarkers,...missingMarkers].find(item=>item.marker.isPopupOpen())?.icao;
  layer.clearLayers();
  weatherMarkers.length=0;missingMarkers.length=0;nearbyCoverageStatus=weather.nearby_status||'';
  const published=new Map(),bounds=[];
  const validCoords=c=>c&&Number.isFinite(Number(c.lat))&&Number.isFinite(Number(c.lon));
  for(const a of weather.stations||[]){
   const code=String(a.icao||'').trim().toUpperCase();
   if(validCoords(coords[code])&&a.raw)published.set(code,a);
  }
  // Uniquement les bulletins voisins validés par le collecteur.
  for(const a of weather.nearby_stations||[]){
   const code=String(a.icao||'').trim().toUpperCase(),source=String(a.source_icao||'').trim().toUpperCase(),distance=Number(a.distance_nm);
   if(published.has(code)||!validCoords(coords[code])||!names.has(code)||a.approximate!==true||!/^[A-Z0-9]{4}$/.test(source)||source===code||!a.raw||!Number.isFinite(Date.parse(a.observed_at))||typeof a.distance_nm!=='number'||!Number.isFinite(distance)||distance<0||distance>50)continue;
   published.set(code,a);
  }
  // Un rafraîchissement global ne doit jamais écraser une observation locale plus récente.
  for(const [code,report] of localReports){
   if(!profile()?.recent(report)){localReports.delete(code);continue}
   const chosen=profile().chooseReport(published.get(code),report);
   if(chosen===report)published.set(code,report);else localReports.delete(code);
  }
  for(const [icao,c] of Object.entries(coords)){
   const report=published.get(icao);
   if(!validCoords(c)||(!report&&!names.has(icao)&&!dynamicAirports.has(icao)))continue;
   createMapItem(icao,c,names.get(icao)||c.name,report);
   if(report)bounds.push([Number(c.lat),Number(c.lon)]);
  }
  restoringAirportCode=openCode||null;
  try{applyFilters();
  if(openCode){const item=markerItem(openCode);if(item&&layer.hasLayer(item.marker))item.marker.openPopup()}}finally{restoringAirportCode=null}
  if(expandedAirportCode){const item=markerItem(expandedAirportCode);if(item)renderAirportDialog(item);else closeAirportFullscreen(false)}
  document.dispatchEvent(new CustomEvent('msfs:weather-data-change'));
  return bounds;
}
let weatherStamp=null,weatherRefreshing=false;
async function refreshWeatherIfNew(){
 if(!map||loading||weatherRefreshing||document.visibilityState==='hidden')return;
 weatherRefreshing=true;
 try{
  const response=await fetch('weather_all.json',{cache:'no-store'});
  if(!response.ok)return;
  const weather=await response.json();
  const stamp=weather.checked_at||weather.updated_at||weather.generated_at;
  if(!stamp||!Number.isFinite(Date.parse(stamp))||stamp===weatherStamp||(weatherStamp&&Date.parse(stamp)<=Date.parse(weatherStamp)))return;
  const airportsResponse=await fetch('airports.json',{cache:'no-store'});
  if(!airportsResponse.ok)return;
  const airports=await airportsResponse.json();
  const names=new Map(airports.map(a=>[a.icao,a.name]));
  const updated=$('metar-header-updated');
  if(updated){
   const date=new Date(stamp);
   if(!Number.isNaN(date.getTime()))updated.textContent='mis à jour le '+new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date).replace(',',' à');
  }
  renderWeatherStations(weather,coordinates,names);
  weatherStamp=stamp;
 }catch(error){console.warn('Actualisation METAR différée',error)}finally{weatherRefreshing=false}
}
let manualWeatherWatch=null,manualWeatherTimer=null,manualWeatherChecking=false;
function stopManualWeatherWatch(message){
 clearInterval(manualWeatherTimer);manualWeatherTimer=null;manualWeatherWatch=null;
 const status=$('weather-refresh-status');if(status)status.textContent=message;
}
async function checkManualWeather(){
 const request=manualWeatherWatch;
 if(!request||manualWeatherChecking||document.visibilityState==='hidden')return;
 manualWeatherChecking=true;
 try{
  if(!map&&!loading)await load();
  await refreshWeatherIfNew();
  if(manualWeatherWatch!==request)return;
  const stamp=Date.parse(weatherStamp),baseline=Date.parse(request.baseline);
  const isNew=Number.isFinite(stamp)&&(Number.isFinite(baseline)?stamp>baseline:stamp>=request.started);
  if(isNew){stopManualWeatherWatch('✓ Météo actualisée : nouveaux METAR / TAF chargés.');return}
  if(Date.now()-request.started>=15*60*1000)stopManualWeatherWatch('Aucune nouvelle collecte publiée pour le moment. Vérifiez le résultat du workflow GitHub ; la carte continuera à se mettre à jour automatiquement.');
 }finally{manualWeatherChecking=false}
}
function startManualWeatherWatch(){
 clearInterval(manualWeatherTimer);
 manualWeatherWatch={baseline:weatherStamp,started:Date.now()};
 const status=$('weather-refresh-status');
 if(status)status.textContent='Dans l’onglet GitHub, cliquez sur « Run workflow », puis confirmez. Revenez ici : la carte chargera automatiquement les nouvelles données à leur publication.';
 manualWeatherTimer=setInterval(checkManualWeather,15000);
}
document.addEventListener('click',e=>{if(e.target.closest?.('#weather-refresh-button'))startManualWeatherWatch()});
setInterval(refreshWeatherIfNew,5*60*1000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(manualWeatherWatch)checkManualWeather();else refreshWeatherIfNew()}});
let lastFlightShown=false;
function showLiveStatus(message,error=false){
 const status=$('weather-last-flight-status'),efb=$('efb-live-status');
 for(const el of [status,efb])if(el){el.textContent=message;el.classList.toggle('simbrief-live-error',error)}
}
async function applyLiveFlight(data){
 const origin=String(data.origin?.icao||'').toUpperCase(),destination=String(data.destination?.icao||'').toUpperCase();
 if(data.state!=='ok'||!/^[A-Z]{4}$/.test(origin)||!/^[A-Z]{4}$/.test(destination))throw Error('OFP incomplet');
 activeSimbriefFlight=data;
 for(const [id,value] of [['simbrief-departure',origin],['simbrief-arrival',destination],['simbrief-airline',data.airline],['simbrief-flight-number',data.flight_number]]){
  const input=$(id);if(input&&value!=null&&value!=='')input.value=String(value);
 }
 await load();map?.invalidateSize();updateFlightRange();
 lastFlightShown=true;const button=$('weather-last-flight-toggle');if(button){button.textContent='👁 Masquer le dernier vol';button.setAttribute('aria-pressed','true')}
 document.dispatchEvent(new CustomEvent('msfs:flight-plan-change'));
 const generated=data.generated_at?new Date(data.generated_at).toLocaleString('fr-FR',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'short'}):'date inconnue';
 showLiveStatus('✓ SimBrief direct : '+origin+' → '+destination+' · OFP généré le '+generated+' (Paris)');
}
async function toggleLastSimbriefFlight(force=false){
 const button=$('weather-last-flight-toggle'),efbButton=$('efb-load');
 if(!button||button.disabled)return;
 if(lastFlightShown&&!force){
  lastFlightShown=false;activeSimbriefFlight=null;
  for(const id of ['simbrief-departure','simbrief-arrival']){const input=$(id);if(input){input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))}}
  button.textContent='👁 Voir le dernier vol';button.setAttribute('aria-pressed','false');showLiveStatus('');return;
 }
 button.disabled=true;button.textContent='⏳ Chargement…';if(efbButton)efbButton.disabled=true;
 showLiveStatus('Interrogation de SimBrief en direct…');
 try{const data=await window.MSFSSimbriefLive.fetchLatest();await applyLiveFlight(data)}
 catch(error){showLiveStatus('SimBrief direct indisponible : '+String(error.message||error)+'. Aucun ancien OFP n’a été chargé à sa place.',true);button.textContent=lastFlightShown?'👁 Masquer le dernier vol':'👁 Voir le dernier vol'}
 finally{button.disabled=false;if(efbButton)efbButton.disabled=false}
}
document.addEventListener('click',e=>{if(e.target.closest('#weather-last-flight-toggle'))toggleLastSimbriefFlight()});
document.addEventListener('msfs:show-simbrief-on-weather-map',async e=>{
 try{const data=e.detail?.flight||await window.MSFSSimbriefLive.fetchLatest();await applyLiveFlight(data);$('weather-map-shell')?.scrollIntoView({block:'center',behavior:'smooth'})}
 catch(error){showLiveStatus('Impossible de charger le dernier OFP en direct : '+error.message,true)}
});
document.addEventListener('click',e=>{if(e.target.closest('[data-view="meteo"],[data-goto="meteo"]'))setTimeout(()=>{load();map?.invalidateSize()},120)});
window.addEventListener('hashchange',()=>{if(location.hash==='#meteo')setTimeout(()=>{load();map?.invalidateSize()},120);else if(expandedAirportCode)closeAirportFullscreen(false)});
document.addEventListener('DOMContentLoaded',()=>{if(location.hash==='#meteo')setTimeout(load,250)});


const efbLayers=new Map();let efbRadar=null,radarRequest=null;
function applyRadar(){
 if(!map)return;
 if(efbRadar){map.removeLayer(efbRadar);efbRadar=null}
 if(!radarRequest)return;
 const {url,notify}=radarRequest;
 const pane=map.getPane('wxRadarPane')||map.createPane('wxRadarPane');pane.style.zIndex='350';pane.style.pointerEvents='none';
 const radar=L.tileLayer(url,{pane:'wxRadarPane',opacity:.8,maxNativeZoom:7,maxZoom:19,attribution:'Radar © <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a>'});
 let loaded=0,failed=0;efbRadar=radar;
 const report=status=>{if(efbRadar===radar)notify?.(status)};
 radar.on('loading',()=>{loaded=0;failed=0;report('loading')});
 radar.on('tileload',()=>{loaded++});radar.on('tileerror',()=>{failed++});
 radar.on('load',()=>report(loaded?(failed?'partial':'loaded'):(failed?'failed':'loaded')));
 report('loading');radar.addTo(map);
}
function setRadar(url,notify){radarRequest=url?{url,notify}:null;if(map)applyRadar();else if(url)notify?.('waiting')}
let routeWxGroup=null,routeWxPoints=[],routeWxMap=null;
// All dimensions match the CSS box exactly; coordinates are in screen pixels.
// Tightly pack individual symbols and values without empty grid cells.
function routeWxRows(kinds){
 const sizes={clouds:[40,40],winds:[70,42],precip:[23,23],storms:[23,23],temp:[54,24],humidity:[52,24],cold:[26,24]};
 const large=kinds.filter(k=>k==='clouds'||k==='winds'),small=kinds.filter(k=>k!=='clouds'&&k!=='winds');
 const gap=3,limit=136,rows=[];
 for(const items of [large,small]){
  let row=null;
  for(const kind of items){
   const [w,h]=sizes[kind]||[24,24];
   if(!row||row.w+gap+w>limit){row={cells:[],w:0,h:0};rows.push(row)}
   row.w+=(row.cells.length?gap:0)+w;row.h=Math.max(row.h,h);
   row.cells.push({kind,w,h});
  }
 }
 return {rows,w:Math.max(1,...rows.map(r=>r.w)),h:rows.reduce((s,r)=>s+r.h,0)+Math.max(0,rows.length-1)*gap};
}
function routeWxLayout(points,size){
 const active=points.filter(p=>p.x>=0&&p.x<=size.x&&p.y>=0&&p.y<=size.y);
 const overlap=(a,b,gap=3)=>a.x<b.x+b.w+gap&&a.x+a.w+gap>b.x&&a.y<b.y+b.h+gap&&a.y+a.h+gap>b.y;
 const boxes=[],compact=[];
 for(const p of active){
  const {rows,w,h}=routeWxRows(p.kinds),x=p.x,y=p.y;
  // Start directly alongside the waypoint, not diagonally far away.
  // Never send weather far across the map merely to fit a larger label.
  const positions=[9,16,25,36].flatMap(gap=>[[x+gap,y-h/2],[x-gap-w,y-h/2],[x-w/2,y+gap],[x-w/2,y-gap-h],[x+gap,y+gap],[x-gap-w,y+gap],[x+gap,y-gap-h],[x-gap-w,y-gap-h]]);
  let placed=null;
  for(const [left,top] of positions){
   const b={x:left,y:top,w,h};
   if(b.x<5||b.y<5||b.x+w>size.x-5||b.y+h>size.y-19)continue;
   if(active.some(q=>q!==p&&overlap({x:q.x-12,y:q.y-12,w:24,h:24},b,3))||boxes.some(o=>overlap(o,b,6)))continue;
   placed={...b,p,rows};break;
  }
  if(placed)boxes.push(placed);
  else {
   const near=compact.find(c=>Math.hypot(c.p.x-x,c.p.y-y)<26);
   if(near)near.points.push(p);
   else compact.push({p,points:[p]});
  }
 }
 return {boxes,compact};
}
function routeWxDetails(p){
 const icons=window.MSFSFlightWeatherIcons;
 return '<div class="efb-route-wx-popup"><b>'+safe(p.name||'Point météo')+'</b><br>'+p.kinds.map(k=>safe(icons?.label(k,p)||k)).join('<br>')+'<br><small>'+safe(p.detail||'')+'</small></div>';
}
function redrawRouteWeather(){
 if(!map||!routeWxGroup)return;
 routeWxGroup.clearLayers();
 if(!routeWxPoints.length)return;
 const icons=window.MSFSFlightWeatherIcons;if(!icons)return;
 const projected=routeWxPoints.map(p=>{const q=map.latLngToContainerPoint([+p.lat,+p.lon]);return {...p,x:q.x,y:q.y}});
 const {boxes,compact}=routeWxLayout(projected,map.getSize());
 const groupHtml=(rows,p)=>rows.map(r=>'<div class="efb-route-wx-row" style="height:'+r.h+'px">'+r.cells.map(c=>'<span class="efb-route-wx-cell '+c.kind+'" style="width:'+c.w+'px;height:'+c.h+'px">'+icons.render(c.kind,p)+'</span>').join('')+'</div>').join('');
 for(const b of boxes){
  const p=b.p,ax=p.x-b.x,ay=p.y-b.y;
  // A fine leader ties the displaced weather panel to its exact sampling point.
  const ex=Math.max(0,Math.min(b.w,ax)),ey=Math.max(0,Math.min(b.h,ay)),len=Math.hypot(ax-ex,ay-ey),angle=Math.atan2(ay-ey,ax-ex)*180/Math.PI;
  const link=len>20?'<i class="efb-route-wx-leader" style="left:'+ex+'px;top:'+ey+'px;width:'+len+'px;transform:rotate('+angle+'deg)"></i>':'';
  const content='<div class="efb-route-wx-box">'+groupHtml(b.rows,p)+'</div>';
  L.marker([+p.lat,+p.lon],{icon:L.divIcon({className:'efb-route-wx-marker',html:link+content,iconSize:[b.w,b.h],iconAnchor:[ax,ay]}),zIndexOffset:460,keyboard:true,title:p.name||'Point météo'}).bindPopup(routeWxDetails(p),{maxWidth:300,autoPan:false}).addTo(routeWxGroup);
 }
 // If the map is too zoomed out, expose all hidden detail via a compact, tappable marker.
 for(const c of compact){
  const label=c.points.length>1?String(c.points.length):'⋯';
  L.marker([+c.p.lat,+c.p.lon],{icon:L.divIcon({className:'efb-route-wx-compact',html:'<span aria-label="Météo de '+c.points.length+' point(s)">'+label+'</span>',iconSize:[24,24],iconAnchor:[12,12]}),zIndexOffset:470,keyboard:true,title:'Afficher les informations météo'}).bindPopup(c.points.map(routeWxDetails).join('<hr>'),{maxWidth:300,autoPan:false,maxHeight:240}).addTo(routeWxGroup);
 }
}

let trackingMarker=null,trackingLine=null,trackingMap=null;
function trackingPosition(f,trace=[],follow=false,stale=false){
 if(!map)return;
 if(trackingMap!==map){trackingMarker=null;trackingLine=null;trackingMap=map}
 if(!f){if(trackingMarker)map.removeLayer(trackingMarker);if(trackingLine)map.removeLayer(trackingLine);trackingMarker=null;trackingLine=null;return}
 const lat=Number(f.lat),lon=Number(f.lon);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
 const path=trace.filter(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]));const ref=path.at(-1)?.[1]??lon;
 const offset=360*Math.round((map.getCenter().lng-ref)/360);const position=[lat,ref+offset];
 const angle=Number.isFinite(f.heading)?f.heading:0;
 const icon=L.divIcon({className:'si-track-marker'+(stale?' si-track-stale':''),iconSize:[40,40],iconAnchor:[20,20],html:'<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate('+angle+' 20 20)"><path d="M20 3 C22 3 23 6 23 10 L23 15 L36 26 L36 29 L23 24 L23 32 L28 35 L28 37 L20 34 L12 37 L12 35 L17 32 L17 24 L4 29 L4 26 L17 15 L17 10 C17 6 18 3 20 3Z" fill="#ffdf72" stroke="#14283b" stroke-width="1.8" stroke-linejoin="round"/></g></svg>'});
 if(!trackingLine)trackingLine=L.polyline([],{color:'#ffd75c',opacity:.9,weight:3,dashArray:'6 5',interactive:false}).addTo(map);
 trackingLine.setLatLngs(path.map(p=>[p[0],p[1]+offset]));trackingLine.setStyle({opacity:stale?.45:.9});
 if(!trackingMarker)trackingMarker=L.marker(position,{icon,zIndexOffset:2000,interactive:false,keyboard:false}).addTo(map);else{trackingMarker.setLatLng(position);trackingMarker.setIcon(icon)}
 if(follow&&!stale){map.panTo(position,{animate:true,duration:.4})}
}
window.MSFSFlightMap={
 trackingPosition,configureSI:siSetup,aviationMap:()=>map,
 milestoneArrow,
 context:()=>({coordinates,flight:activeSimbriefFlight,runways:runwayIndex,reports:[...weatherMarkers,...missingMarkers].map(({icao,report,flight,name})=>({icao,report,flight,name}))}),
 setAirport:setAirportField,
 loadLatest:()=>toggleLastSimbriefFlight(true),
 hasAirport:code=>!!markerItem(code),
 airportBriefing(code){
  const item=markerItem(code);if(item)return airportWeatherPopup(item,true,true);
  const airport=[activeSimbriefFlight?.origin,activeSimbriefFlight?.destination].find(a=>a?.icao===code);
  if(airport)return '<div class="wx-popup"><h3>'+safe(airportPopupTitle(code,coordinates[code],airport.name))+'</h3><p>Chargement de l’aéroport mondial. Bulletin de l’OFP en attendant.</p>'+(airport.metar?'<pre class="wx-metar-raw">'+safe(airport.metar)+'</pre>':'')+(airport.taf?'<h4>TAF de l’OFP</h4><pre class="wx-metar-raw">'+safe(airport.taf)+'</pre>':'')+'</div>';
  if(map)return '<p class="efb-muted">Recherche dans l’index mondial des aéroports…</p>';
  return null;
 },
 openAirportBriefing(code){if(!markerItem(code)){ensureSelectedAirport(code);return;}loadRadioIndex();refreshAirportData(code)},
 refreshAirport: updateAirportPopup,
 refreshPopup:()=>{for(const item of [...weatherMarkers,...missingMarkers])if(item.marker.isPopupOpen()||item.icao===expandedAirportCode)updateAirportPopup(item.icao)},
 overlay(name,points,color){
  if(!map)return;let group=efbLayers.get(name);
  if(!group){group=L.layerGroup().addTo(map);efbLayers.set(name,group)}
  group.clearLayers();
  for(const p of points){if(p.lat==null||p.lon==null||!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))continue;
   const art=window.MSFSFlightWeatherIcons?.render(name,p),drawn=name==='clouds'||name==='winds',reading=['temp','humidity','cold'].includes(name);
   const marker=art?L.marker([+p.lat,+p.lon],{icon:L.divIcon({className:'efb-weather-marker'+(drawn?' efb-weather-drawn':''),html:'<span class="efb-wx-symbol '+name+'">'+art+'</span>',iconSize:drawn?[60,60]:reading?[54,26]:[32,32],iconAnchor:name==='clouds'?[56,40]:name==='winds'?[4,32]:name==='temp'?[58,0]:name==='humidity'?[-4,0]:name==='cold'?[27,56]:[16,name==='precip'?-14:16]}),zIndexOffset:300}):L.circleMarker([+p.lat,+p.lon],{radius:5,color,fillColor:color,fillOpacity:.85,weight:2});
   marker.bindTooltip(safe(window.MSFSFlightWeatherIcons?.label(name,p)||p.label||name)+'<br>'+safe(p.detail||''),{direction:'top'}).addTo(group)
  }
 },
 routeWeather(points){
  routeWxPoints=points.filter(p=>p.lat!=null&&p.lon!=null&&Number.isFinite(+p.lat)&&Number.isFinite(+p.lon)&&p.kinds?.length);
  if(!map)return;
  if(routeWxMap!==map){routeWxMap=map;routeWxGroup=L.layerGroup().addTo(map);map.on('moveend zoomend resize',redrawRouteWeather)}
  redrawRouteWeather();
 },
 radar:setRadar
};

})();


