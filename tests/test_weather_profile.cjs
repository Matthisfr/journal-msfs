const assert=require('node:assert/strict');
const test=require('node:test');
const p=require('../public/weather_profile.js');
const now=Date.parse('2026-12-31T10:30:00Z');
const sample='METAR LFMN 311000Z 09012G22KT 5000 -RA SCT012 BKN035 OVC080 12/10 Q1014';
test('METAR européen: bases, vent, visibilité, pluie et QNH',()=>{
 const x=p.parse(sample); assert.deepEqual(x.clouds.map(c=>c.base),[1200,3500,8000]);
 assert.deepEqual(x.wind,{direction:'090',speed:12,gust:22});assert.equal(x.visibility.meters,5000);
 assert.equal(x.qnh,'1014 hPa');assert.equal(x.phenomena[0].kind,'rain');
 const html=p.render(sample);assert.match(html,/1[\s\u202f]200 ft/);assert.match(html,/8[\s\u202f]000 ft/);assert.match(html,/Pluie faible/);assert.match(html,/Épaisseur/);
});
test('CAVOK, vent variable et conditions américaines',()=>{
 const x=p.parse('METAR LFPG 311000Z VRB05KT CAVOK 10/04 Q1020');
 assert.equal(x.visibility.meters,10000);assert.equal(x.clouds.length,0);assert.match(p.render('CAVOK'),/Pas de couche significative/);
 const us=p.parse('KJFK 311000Z 35010G20KT 1 1/2SM -SN BR BKN007 OVC020 M02/M04 A2992 RMK AO2');
 assert.equal(us.visibility.meters,2414.016);assert.equal(us.temp,-2);assert.equal(us.dew,-4);assert.match(us.qnh,/1013 hPa/);assert.equal(us.phenomena.length,2);
});
test('Inconnues, orage à proximité et visibilité verticale',()=>{
 const x=p.parse('EGLL 311000Z 05005KT 0100 VCTS FG VV002 SCT/// M01/M01 Q1000 RMK -RA');
 assert.equal(x.clouds[0].base,200);assert.equal(x.clouds[1].base,null);
 assert.equal(x.phenomena[0].vicinity,true);assert.equal(x.phenomena.some(x=>x.kind==='rain'),false);
 const html=p.render('EGLL 311000Z 05005KT 0100 VCTS FG VV002 SCT/// M01/M01 Q1000',{approximate:true,source:'EGLL'});
 assert.match(html,/station voisine/);assert.match(html,/Hauteur inconnue/);assert.match(html,/Orage à proximité/);
 assert.doesNotMatch(html,/NaN/);
});
test('timestamp UTC au changement de mois et année, rapports trop vieux',()=>{
 assert.equal(new Date(p.timeFromMetar('312330Z',Date.parse('2027-01-01T00:10:00Z'))).toISOString(),'2026-12-31T23:30:00.000Z');
 assert.equal(p.timeFromMetar('312460Z',now),null);
 assert.equal(p.fromVatsim([{id:'LFMN',metar:'310600Z CAVOK'}],'LFMN',now),null);
 assert.equal(p.fromVatsim([{id:'LFPG',metar:'311000Z CAVOK'}],'LFMN',now),null);
 assert.equal(p.fromVatsim([{id:'LFMN',metar:'METAR LFPG 311000Z CAVOK'}],'LFMN',now),null);
 assert.equal(p.fromVatsim([{id:'LFMN',metar:'311000Z NIL'}],'LFMN',now),null);
 const result=p.fromVatsim([{id:'LFMN',metar:'311000Z AUTO 09012KT CAVOK 12/10 Q1014'}],'LFMN',now);
 assert.equal(result.observed_at,'2026-12-31T10:00:00.000Z');assert.match(result.raw,/^METAR LFMN/);
});
test('Sélection du bulletin: local direct prioritaire et pas de recul',()=>{
 const direct={icao:'LFMN',raw:'A',observed_at:'2026-12-31T10:00:00Z'},near={...direct,approximate:true,observed_at:'2026-12-31T10:15:00Z'},older={...direct,observed_at:'2026-12-31T09:30:00Z'};
 assert.equal(p.chooseReport(near,direct,now),direct);assert.equal(p.chooseReport(direct,near,now),direct);
 assert.equal(p.chooseReport(direct,older,now),direct);assert.equal(p.newerOrCorrected(older,direct),false);assert.equal(p.newerOrCorrected({...direct,raw:'COR'},direct),true);
});
test('requête VATSIM uniquement pour le code sélectionné, retour JSON et 404',async()=>{
 let url;
 const result=await p.fetchStation('LFMN',{now,fetcher:async u=>{url=u;return{ok:true,json:async()=>[{id:'LFMN',metar:'311000Z CAVOK'}]}}});
 assert.equal(url,'https://metar.vatsim.net/LFMN?format=json');assert.equal(result.icao,'LFMN');
 assert.equal(await p.fetchStation('LFMN',{now,fetcher:async()=>({ok:false,status:404})}),null);
 await assert.rejects(p.fetchStation('LFMN',{now,fetcher:async()=>({ok:false,status:503})}),/503/);
});
test('Carte: mise à jour isolée, remplacement du voisin et récupération d’un aéroport sans bulletin',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const code=fs.readFileSync(require.resolve('../public/weather_map.js'),'utf8').replace(/\}\)\(\);\s*$/,';globalThis.testMap={renderWeatherStations,refreshAirportWeather,refreshAirportData,refreshPublishedRunways,activityFor,airportSIStatus,markerItem,weatherSourceChoices,updateAirportPopup,localReports,airportRefreshMessages,installLocalReport,setEndpoint:u=>{sayintentionsEndpoint=u},init:(c,l)=>{coordinates=c;layer=l}};})();');
 const layer={items:new Set(),clearLayers(){this.items.clear()},hasLayer(x){return this.items.has(x)},addLayer(x){this.items.add(x)},removeLayer(x){this.items.delete(x)}};
 const count={textContent:''},calls=[],siCalls=[],now=Date.now(),iso=d=>new Date(now-d).toISOString();
 let siKeys={api:'test-api',developer:'test-developer'},published={LFMD:{active:['17'],arrival:['17'],departure:[],atis:'ARR RWY 17.',checked_at:iso(1800000),state:'ok'}},publicationOK=true;
 const old={icao:'LFMN',raw:'METAR LFMN 311000Z 09012KT 5000 -RA BKN035 12/10 Q1014',observed_at:iso(600000)};
 const neighbor={...old,icao:'LFMD',source_icao:'LFMN',source_name:'Nice',distance_nm:14,approximate:true};
 const fresh=icao=>({icao,raw:'METAR '+icao+' 311100Z 27004KT CAVOK 13/09 Q1007',observed_at:iso(1000),manual_source:'VATSIM'});
 const classes=new Set(),dialogBody={scrollTop:0,innerHTML:''};
 const control=()=>({listeners:{},attributes:{},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.listeners[k]=v},focus(){this.focused=true},click(){this.listeners.click?.({preventDefault(){},stopPropagation(){}})}});
 const restore=control(),close=control(),dialog={...control(),open:false,showModal(){this.open=true},close(){this.open=false},removeAttribute(){this.open=false},querySelector(s){return s.includes('restore')?restore:s.includes('close')?close:dialogBody}};
 const docEvents={};
 const document={dispatchEvent(){},documentElement:{classList:{toggle(){},remove(){}}},body:{classList:{add(x){classes.add(x)},remove(x){classes.delete(x)}},appendChild(){}},createElement(tag){return tag==='dialog'?dialog:control()},getElementById(id){return id==='weather-map-count'?count:null},addEventListener(name,fn){(docEvents[name]??=[]).push(fn)},querySelectorAll(sel){return (sel.includes('phenomena')?['sun','cloud','rain','storm','snow','fog','wind']:['VFR','MVFR','IFR','LIFR']).map(value=>({value}))}};
 const L={divIcon:x=>x,marker:(point,opts)=>{
  let zoom=null;
  const container={classList:{add(){}},querySelector(s){return s==='.wx-popup-zoom'?zoom:{before(button){zoom=button}}}};
  return {opts,content:null,open:false,bindPopup(fn){this.content=fn;return this},handlers:{},on(name,cb){this.handlers[name]=cb;return this},getPopup(){return {options:{},update(){},getElement(){return container}}},isPopupOpen(){return this.open},getElement(){return null},setIcon(icon){this.opts.icon=icon},setPopupContent(fn){this.content=fn},openPopup(){this.open=true;return this.handlers.popupopen?.()}};
 }};
 const atis='INFO A. '+new Date(now).toISOString().slice(11,16).replace(':','')+'Z. ARVG RWY 22R. DPTG RWY 22L. WIND 240 AT 11. VIS 10 KM. SCT AT 3000 TOWERING CUMULUS. TEMP 7, DP 3. QNH 1004.';
 const ctx={CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},document,L,localStorage:{getItem:k=>k==='journal-msfs-si-credentials'&&siKeys?JSON.stringify(siKeys):null,removeItem(){}},window:{addEventListener(){},MSFSRunways:require('../public/runway_map.js'),MSFSWeatherProfile:{...p,fetchStation:async icao=>{calls.push(icao);return fresh(icao)}}},setInterval(){},clearInterval(){},setTimeout,clearTimeout,AbortController,URL,fetch:async (u,opts)=>{
  if(String(u).startsWith('https://apipri.sayintentions.ai/sapi/getWX')){
   const url=new URL(u),airport=url.searchParams.get('icao');siCalls.push({airport});assert.equal(url.searchParams.get('api_key'),'test-api');assert.equal(opts.headers['X-Developer-Key'],'test-developer');
   return {ok:true,json:async()=>({airports:[{airport,atis,active_runway:'22R 22L'}]})};
  }
  if(String(u).includes('ourairports-data/main/'))return {ok:true,text:async()=>String(u).endsWith('runways.csv')?'airport_ident,le_ident,he_ident':'ident,iso_country,elevation_ft'};
  return {ok:publicationOK,json:async()=>({airports:published})};
 },console,Intl,Date,Map,Set};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 const coords={LFMN:{lat:43.65,lon:7.2},LFMD:{lat:43.55,lon:6.95},LFMA:{lat:43.5,lon:5.37}},names=new Map([['LFMN','Nice'],['LFMD','Cannes'],['LFMA','Aix']]);
 const map=ctx.testMap;map.init(coords,layer);await map.refreshPublishedRunways(true);
 map.renderWeatherStations({stations:[old],nearby_stations:[neighbor]},coords,names);
 assert.equal(layer.items.size,3);assert.match(map.markerItem('LFMD').marker.content(),/MÉTÉO APPROXIMATIVE/);
 await map.refreshAirportWeather('LFMN');assert.deepEqual(calls,['LFMN']);assert.match(map.markerItem('LFMN').marker.content(),/VATSIM/);assert.match(map.markerItem('LFMD').marker.content(),/MÉTÉO APPROXIMATIVE/);
 await map.refreshAirportWeather('LFMD');assert.equal(map.markerItem('LFMD').approximate,false);
 await map.refreshAirportWeather('LFMA');assert.ok(map.markerItem('LFMA').report);assert.match(count.textContent,/3 METAR locaux/);
 assert.equal(layer.items.size,3);
 map.renderWeatherStations({stations:[old],nearby_stations:[neighbor]},coords,names);
 assert.match(count.textContent,/3 METAR locaux/);assert.equal(map.markerItem('LFMD').approximate,false);
 assert.deepEqual(calls,['LFMN','LFMD','LFMA']);
 // The popup immediately queries both services for its own ICAO. Reopening
 // within 5 minutes does not query again; manual refresh bypasses the client TTL.
 map.setEndpoint('https://journal-msfs-atis.demo.workers.dev/airport');
 await map.markerItem('LFMN').marker.openPopup();
 assert.deepEqual(calls,['LFMN','LFMD','LFMA','LFMN']);
 assert.deepEqual(siCalls,[{airport:'LFMN'}]);
 assert.equal(map.activityFor('LFMN').atis,atis);
 assert.equal(map.activityFor('LFMD').atis,'ARR RWY 17.');
 await map.markerItem('LFMN').marker.openPopup();
 assert.equal(siCalls.length,1);assert.equal(calls.length,4);
 await map.refreshAirportData('LFMN',true);
 assert.equal(siCalls.length,2);assert.equal(siCalls[1].airport,'LFMN');assert.equal(calls.length,5);
 assert.match(map.airportSIStatus.get('LFMN'),/actualisé/);
 assert.match(map.markerItem('LFMN').marker.content(),/Tout actualiser/);
 // Same-size control beside Leaflet's close button; restore keeps the popup.
 const marker=map.markerItem('LFMN').marker;
 const zoom=marker.getPopup().getElement().querySelector('.wx-popup-zoom');
 assert.equal(zoom.attributes['aria-label'],'Agrandir la fenêtre en plein écran');
 zoom.click();assert.equal(dialog.open,true);assert.ok(classes.has('wx-airport-dialog-open'));
 assert.match(dialogBody.innerHTML,/LFMN — Nice/);assert.match(dialogBody.innerHTML,/Tout actualiser/);
 assert.match(dialogBody.innerHTML,/data-cloud-type="TCU"/);assert.match(dialogBody.innerHTML,/Source du vent : ATIS SayIntentions/);
 const switchSource=value=>{for(const fn of docEvents.click||[])fn({target:{closest:selector=>selector==='[data-wx-weather-source]'?{dataset:{wxSourceAirport:'LFMN',wxWeatherSource:value}}:null},preventDefault(){}})};
 switchSource('metar');assert.match(dialogBody.innerHTML,/Source du vent : METAR/);assert.doesNotMatch(dialogBody.innerHTML,/data-cloud-type="TCU"/);
 switchSource('atis');assert.match(dialogBody.innerHTML,/Source du vent : ATIS SayIntentions/);assert.match(dialogBody.innerHTML,/data-cloud-type="TCU"/);
 assert.match(dialogBody.innerHTML,/wx-airport-weather-column[^]*Vue de côté[^]*METAR \/ Bulletin original[^]*Décodage du METAR[^]*wx-airport-runways-column/);
 assert.match(dialogBody.innerHTML,/wx-airport-weather-column[^]*<h4>ATIS SayIntentions<\/h4>[^]*METAR \/ Bulletin original[^]*wx-airport-runways-column/);
 assert.doesNotMatch(dialogBody.innerHTML,/wx-airport-runways-column[^]*<h4>ATIS SayIntentions<\/h4>/);
 assert.match(marker.content(),/Vue de dessus[^]*<h4>ATIS SayIntentions<\/h4>/);
 assert.doesNotMatch(marker.content(),/wx-airport-columns/);
 dialogBody.scrollTop=80;
 await map.refreshAirportData('LFMN',true);
 assert.match(dialogBody.innerHTML,/actualisé/);assert.equal(dialogBody.scrollTop,80);
 restore.click();assert.equal(dialog.open,false);assert.equal(marker.isPopupOpen(),true);assert.ok(zoom.focused);
 assert.equal(classes.has('wx-airport-dialog-open'),false);
 zoom.click();dialog.listeners.cancel({preventDefault(){}});assert.equal(dialog.open,false);
 zoom.click();close.click();assert.equal(dialog.open,false);
 map.setEndpoint(null);siKeys=null;
 await map.refreshAirportData('LFMD',true);
 assert.equal(map.activityFor('LFMD').atis,'ARR RWY 17.');
 assert.match(map.airportSIStatus.get('LFMD'),/dernier ATIS publié.*UTC/);
 published={LFMD:{...published.LFMD,atis:'ancien',checked_at:iso(10800000)}};
 await map.refreshAirportData('LFMD',true);
 assert.equal(map.activityFor('LFMD').atis,'ARR RWY 17.');
 publicationOK=false;
 await map.refreshAirportData('LFMD',true);
 assert.match(map.airportSIStatus.get('LFMD'),/publication indisponible.*dernier bulletin conservé/);
 assert.equal(map.activityFor('LFMD').atis,'ARR RWY 17.');
});
test('Les groupes TREND (TEMPO/BECMG) restent dans le METAR brut, mais pas dans la météo observée',()=>{
 const raw='METAR SOCA 310800Z AUTO VRB01KT 9999 -RA SCT018 BKN023 BKN045 25/25 Q1011 TEMPO 2000 SHRA SCT008 SCT012CB BKN015TCU';
 const v=p.parse(raw);
 assert.deepEqual(v.clouds.map(c=>c.base),[1800,2300,4500]);
 assert.deepEqual(v.phenomena.map(q=>q.code),['-RA']);
 assert.equal(v.visibility.meters,10000);
 assert.match(p.render(raw),/Tendance prévue non représentée/);
 assert.equal(p.parse('LFMN 311000Z CAVOK BECMG 2000 TSRA BKN008').phenomena.length,0);
});
test('ATIS Orly : météo du bulletin, bases exactes et silhouettes distinctes',()=>{
 const raw='PARIS-ORLY ARPT, INFO HOTEL. 1000Z. ILS APCH RWY 25. ARVG RWY 25. DPTG RWY 24. WIND 240 AT 11. VIS 10 KM. FEW AT 2600, SCT AT 3000 TOWERING CUMULUS, BKN AT 11000. TEMP 7, DP 3. QNH 1004. TRL 70.';
 const activity={atis:raw,checked_at:'2026-12-31T10:15:00Z'},report={raw:sample,observed_at:'2026-12-31T10:00:00Z'};
 const chosen=p.chooseWeatherSource(report,activity,'atis',now);
 assert.equal(chosen.source,'atis');assert.deepEqual(chosen.data.wind,{direction:'240',speed:11,gust:null});
 assert.deepEqual(chosen.data.clouds,[{kind:'FEW',base:2600,type:''},{kind:'SCT',base:3000,type:'TCU'},{kind:'BKN',base:11000,type:''}]);
 assert.equal(chosen.data.visibility.meters,10000);assert.equal(chosen.data.qnh,'1004 hPa');
 const html=p.renderParsed(chosen.data,{sourceLabel:'ATIS SayIntentions'});
 assert.match(html,/data-cloud-type="TCU"/);assert.match(html,/data-cloud-type="unspecified"/);
 assert.match(html,/3[\s\u202f]000 ft/);assert.doesNotMatch(html,/data-cloud-type="CB"/);
 const metar=p.chooseWeatherSource(report,activity,'metar',now);assert.equal(metar.source,'metar');assert.equal(metar.data.wind.direction,'090');
 assert.equal(p.chooseWeatherSource(null,activity,'atis',now).source,'atis');
 assert.equal(p.chooseWeatherSource(report,{...activity,atis:raw.replace('1000Z','0700Z')},'atis',now).reason,'ATIS trop ancien');
 assert.equal(p.chooseWeatherSource(report,{...activity,atis:raw.replace('WIND 240 AT 11','WIND UNKNOWN')},'atis',now).reason,'ATIS météo incomplet');
 assert.equal(p.chooseWeatherSource(report,{...activity,atis:raw.replace('FEW AT 2600, SCT AT 3000 TOWERING CUMULUS, BKN AT 11000. ','')},'atis',now).source,'metar');
 assert.equal(p.chooseWeatherSource(null,null,'atis',now).source,'none');
});
test('ATIS : orages, CB, précipitations et remarques de piste séparées',()=>{
 const data=p.parseAtis('INFO A. 2350Z. WIND 270 AT 15 GUSTING 25. VIS 1 1/2 SM. LIGHT RAIN, VCNTY THUNDERSTORM. BKN AT 1500 CB. TEMP -2, DP -3. ALTIM 29.92. RWY 27 COMPACTED SNOW. TEMPO FOG.');
 assert.deepEqual(data.clouds,[{kind:'BKN',base:1500,type:'CB'}]);
 assert.equal(data.wind.gust,25);assert.equal(data.visibility.meters,2414.016);
 assert.equal(data.temp,-2);assert.match(data.qnh,/1013 hPa/);
 assert.deepEqual(data.phenomena.map(x=>[x.kind,x.vicinity]),[['rain',false],['storm',true]]);
 const html=p.renderParsed(data);assert.match(html,/data-cloud-type="CB"/);assert.match(html,/cumulonimbus en enclume/);
 assert.doesNotMatch(html,/class="wx-profile-storm"/);
 const m=p.render('LFPO 311000Z 24011KT 9999 FEW025TCU SCT036CB BKN160 06/03 Q1004');
 assert.match(m,/data-cloud-type="TCU"/);assert.match(m,/data-cloud-type="CB"/);assert.match(m,/data-cloud-type="unspecified"/);
 assert.equal(p.parseAtis('INFO A. 1000Z. WIND CALM. VIS 10. SKC. TEMP 1, DP 0. ALTIM 29.90.').visibility.meters,null);
 assert.equal(p.atisObservationTime(data.time,'2027-01-01T00:05:00Z'),Date.parse('2026-12-31T23:50:00Z'));
});
test('Orage local : deux éclairs contrastés et visibles au-dessus du sol',()=>{
 for(const raw of [
  'FALE 311000Z 18010KT 4000 TSRA FEW025 FEW045CB 27/22 Q1014',
  'FALE 311000Z 18010KT 9999 TS BKN002CB 27/22 Q1014',
  'FALE 311000Z 18010KT 9999 TS 27/22 Q1014'
 ]){
  const html=p.render(raw);
  assert.match(html,/class="wx-profile-storm" role="img"/);
  assert.equal((html.match(/class="wx-profile-bolt(?: wx-profile-bolt-secondary)?"/g)||[]).length,2);
  assert.match(html,/stroke="#80500c" stroke-width="1.5"/);
  assert.match(html,/Éclairs symboliques/);
  assert.doesNotMatch(html,/NaN/);
 }
 const atis=p.parseAtis('DURBAN ARPT, INFO A. 1000Z. WIND 180 AT 10. VIS 10 KM. THUNDERSTORM. FEW AT 2500, FEW AT 4500 CB. TEMP 27, DP 22. QNH 1014.');
 assert.match(p.renderParsed(atis),/class="wx-profile-storm"/);
});
test('Orage voisin : symbole séparé ; CB seul ou tendance prévue sans éclair',()=>{
 const nearby=p.render('LFBZ 311000Z 18010KT 9999 VCTS SCT015 BKN030 12/10 Q1014');
 assert.match(nearby,/class="wx-profile-storm-nearby"/);
 assert.match(nearby,/Orage à proximité<\/text>/);
 assert.doesNotMatch(nearby,/class="wx-profile-storm"/);
 for(const raw of ['LFBZ 311000Z 18010KT 9999 SCT030CB 12/10 Q1014','LFBZ 311000Z 18010KT 9999 SCT030 12/10 Q1014 TEMPO TSRA BKN020CB'])
  assert.doesNotMatch(p.render(raw),/class="wx-profile-bolt/);
 const css=require('node:fs').readFileSync(require.resolve('../public/weather_profile.css'),'utf8');
 assert.match(css,/\.wx-icons-paused \.wx-profile-bolt\{animation:none/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.wx-profile-bolt\{animation:none/);
});
test('Six paramètres au-dessus du profil météo : WIND, VIS, TEMP, DP, QNH et TRL',()=>{
 const raw='PARIS-ORLY ARPT, INFO HOTEL. 1000Z. WIND 240 AT 11 GUSTING 20. VIS 10 KM. SCT AT 3000. TEMP 7, DP 3. QNH 1004. TRL 70. ADVS ON INITIAL CTC YOU HAVE INFO HOTEL.';
 const parsed=p.parseAtis(raw);
 assert.equal(parsed.trl,70);
 const html=p.renderParsed(parsed,{sourceLabel:'ATIS SayIntentions'});
 assert.match(html,/WIND · Vent<\/span><strong>240° à 11 kt · rafales 20 kt/);
 assert.match(html,/VIS · Visibilité<\/span><strong>10 km/);
 assert.match(html,/TEMP · Température<\/span><strong>7 °C/);
 assert.match(html,/DP · Point de rosée<\/span><strong>3 °C/);
 assert.match(html,/QNH · Pression<\/span><strong>1004 hPa/);
 assert.match(html,/TRL · Niveau de transition<\/span><strong>FL070/);
 assert.ok(html.indexOf('wx-profile-values')<html.indexOf('wx-profile-graphic'));
 assert.equal(p.parseAtis(raw.replace('TRL 70','TRANSITION LEVEL FL 090')).trl,90);
 assert.equal(p.parseAtis(raw.replace('TRL 70','TRL 0')).trl,null);
 assert.equal(p.parseAtis(raw.replace('TRL 70. ','')).trl,null);
 const metar=p.render('METAR LFPO 311000Z VRB05KT CAVOK M02/M04 Q1014',{sourceLabel:'METAR'});
 assert.match(metar,/TEMP · Température<\/span><strong>-2 °C/);
 assert.match(metar,/DP · Point de rosée<\/span><strong>-4 °C/);
 assert.match(metar,/TRL · Niveau de transition<\/span><strong>Non fourni par le METAR/);
 assert.doesNotMatch(metar,/FL070/);
});

