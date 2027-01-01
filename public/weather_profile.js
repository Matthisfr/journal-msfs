/* Coupe verticale METAR : hauteurs des bases, jamais épaisseurs déduites. */
((root,factory)=>{
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.MSFSWeatherProfile=api;
})(typeof globalThis==='object'?globalThis:this,()=>{
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=n=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(n);
 const labels={FEW:'Quelques nuages',SCT:'Épars',BKN:'Fragmenté',OVC:'Couvert',VV:'Visibilité verticale'};
 const clearCodes={CAVOK:'CAVOK · pas de nuages significatifs signalés',NSC:'NSC · pas de nuages significatifs signalés',NCD:'NCD · aucun nuage détecté',SKC:'SKC · ciel clair',CLR:'CLR · ciel clair signalé'};
 const ageLimit=3*60*60*1000;
 function observation(raw){
  return String(raw||'').trim().toUpperCase().replace(/=$/,'').split(/\s+(?:RMK|TEMPO|BECMG|NOSIG|PROB(?:30|40)|FM\d{4,6})(?=\s|$)/)[0];
 }
 function parse(raw){
  const tokens=observation(raw).split(/\s+/);
  const clouds=[],phenomena=[];
  let wind=null,visibility=null,temp=null,dew=null,qnh=null,clear=null;
  const wIndex=tokens.findIndex(t=>/^(\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS|KMH)$/.test(t));
  if(wIndex>=0){
   const w=tokens[wIndex].match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS|KMH)$/);
   const ratio=w[4]==='MPS'?1.943844:w[4]==='KMH'?1/1.852:1;
   wind={direction:w[1],speed:Math.round(Number(w[2])*ratio),gust:w[3]?Math.round(Number(w[3])*ratio):null};
  }
  if(tokens.includes('CAVOK'))visibility={text:'10 km ou plus',meters:10000};
  else if(wIndex>=0){
   const window=tokens.slice(wIndex+1,wIndex+5);
   for(let i=0;i<window.length;i++){
    const t=window[i];
    if(/^\d{4}(?:NDV)?$/.test(t)){
     const m=Number(t.slice(0,4));visibility={text:m===9999?'10 km ou plus':m===0?'Moins de 50 m':m>=1000?fmt(m/1000)+' km':fmt(m)+' m',meters:m===9999?10000:m};break;
    }
    const sm=t.match(/^([PM]?)(\d+(?:\/\d+)?)SM$/);
    if(sm){
     const n=sm[2].split('/').map(Number),whole=i>0&&/^\d+$/.test(window[i-1])&&n.length===2?Number(window[i-1]):0;
     const mi=whole+(n.length===2?n[0]/n[1]:n[0]);
     if(Number.isFinite(mi)){visibility={text:(sm[1]==='P'?'Plus de ':sm[1]==='M'?'Moins de ':'')+fmt(mi*1.609344)+' km',meters:mi*1609.344};break}
    }
   }
  }
  const value=s=>s[0]==='M'?-Number(s.slice(1)):Number(s);
  for(const t of tokens){
   const c=t.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)(CB|TCU|\/\/\/)?$/);
   if(c)clouds.push({kind:c[1],base:c[2]==='///'?null:Number(c[2])*100,type:c[3]==='CB'||c[3]==='TCU'?c[3]:''});
   if(clearCodes[t])clear=clearCodes[t];
   const p=t.match(/^(M?\d{2})\/(M?\d{2}|\/\/)?$/);
   if(p){temp=value(p[1]);if(p[2]&&p[2]!=='//')dew=value(p[2])}
   const q=t.match(/^([QA])(\d{4})$/);
   if(q)qnh=q[1]==='Q'?Number(q[2])+' hPa':fmt(Number(q[2])/100)+' inHg (≈ '+Math.round(Number(q[2])/100*33.8638866667)+' hPa)';
   // Groupes météo présents, hors remarques, codes de piste et couches nuageuses.
   const m=t.match(/^([+-]|VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)*)$/);
   if(!m||(!m[2]&&!m[3]))continue;
   const descriptor=m[2]||'',codes=m[3].match(/../g)||[],vicinity=m[1]==='VC';
   const kinds=[];
   if(descriptor==='TS')kinds.push(['storm','Orage']);
   if(codes.includes('RA')||codes.includes('DZ'))kinds.push(['rain',(descriptor==='FZ'?'Pluie verglaçante':descriptor==='SH'?'Averses de pluie':codes.includes('RA')?'Pluie':'Bruine')]);
   if(codes.includes('SN')||codes.includes('SG'))kinds.push(['snow',descriptor==='BL'?'Neige soulevée':descriptor==='SH'?'Averses de neige':'Neige']);
   if(codes.includes('FG'))kinds.push(['fog',descriptor==='FZ'?'Brouillard givrant':'Brouillard']);
   if(codes.includes('BR'))kinds.push(['mist','Brume']);
   if(codes.includes('GR')||codes.includes('GS')||codes.includes('PL'))kinds.push(['hail','Grêle / grésil']);
   if(codes.some(x=>['HZ','FU','DU','SA','VA','SS','DS'].includes(x)))kinds.push(['haze','Obscurcissement']);
   for(const [kind,label] of kinds)phenomena.push({kind,code:t,label:label+(m[1]==='-'?' faible':m[1]==='+'?' fort(e)':'')+(vicinity?' à proximité':''),vicinity});
  }
  return {clouds,phenomena,wind,visibility,temp,dew,qnh,clear,trl:null};
 }
 function parseAtis(raw){
  if(typeof raw!=='string'||raw.length>6000)return null;
  const text=raw.toUpperCase().replace(/\s+/g,' ').trim();
  const wm=text.match(/(?:^|\.\s*)WIND\s+([^.]*)\.\s*/);if(!wm)return null;
  const tail=text.slice(wm.index+wm[0].length),tm=tail.match(/\bTEMP\s+([+-]?\d{1,2})(?:\s*,?\s*(?:DP|DEW POINT)\s+([+-]?\d{1,2}))?\b/);if(!tm)return null;
  const time=text.slice(0,wm.index).match(/\b([01]\d|2[0-3])([0-5]\d)Z\b/);
  const w=wm[1].trim().match(/^(\d{3}|VRB)\s+AT\s+(\d{1,3})(?:\s*(?:KT|KTS|KNOTS))?(?:\s+GUST(?:ING|S)?\s+(\d{1,3})(?:\s*(?:KT|KTS|KNOTS))?)?$/);
  let wind=wm[1].trim()==='CALM'?{direction:'000',speed:0,gust:null}:w&&(w[1]==='VRB'||Number(w[1])<=360)?{direction:w[1],speed:Number(w[2]),gust:w[3]?Number(w[3]):null}:null;
  const clouds=[],phenomena=[];let visibility=null,clear=null;
  const kinds={'RAIN SHOWERS':['rain','Averses de pluie'],RAIN:['rain','Pluie'],DRIZZLE:['rain','Bruine'],'SNOW SHOWERS':['snow','Averses de neige'],SNOW:['snow','Neige'],THUNDERSTORM:['storm','Orage'],THUNDERSTORMS:['storm','Orages'],SHOWERS:['precip','Averses'],FOG:['fog','Brouillard'],MIST:['mist','Brume'],HAZE:['haze','Brume sèche'],SMOKE:['haze','Fumée'],HAIL:['hail','Grêle']};
  const intensities={LIGHT:' faible',MODERATE:' modéré(e)',HEAVY:' fort(e)',PATCHY:' par plaques',DRIFTING:' soulevée',FREEZING:' givrant'};
  for(const sentence of tail.slice(0,tm.index).split(/\.\s+|\.$/).map(x=>x.trim()).filter(Boolean)){
   if(clearCodes[sentence]){clear=clearCodes[sentence];if(sentence==='CAVOK')visibility={text:'10 km ou plus',meters:10000};continue}
   const vis=sentence.match(/^(?:VIS|VISIBILITY)\s+(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(KM|METERS?|M|SM|STATUTE MILES?|MI)?$/);
   if(vis){
    const value=vis[1].split(' ').reduce((n,v)=>{const a=v.split('/').map(Number);return n+(a.length===2?a[0]/a[1]:a[0])},0);
    const unit=vis[2],meters=!unit?null:unit==='KM'?value*1000:/^(SM|STATUTE|MI)/.test(unit)?value*1609.344:value;
    if(Number.isFinite(value))visibility={text:meters===null?vis[1]+' (unité non précisée)':meters>=1000?fmt(meters/1000)+' km':fmt(meters)+' m',meters};
    continue;
   }
   for(const part of sentence.split(',').map(x=>x.trim())){
    const cloud=part.match(/^(FEW|SCT|BKN|OVC|VV)\s+(?:AT\s+)?(\d{1,5}|\/\/\/)(?:\s*(?:FT|FEET))?(?:\s+(CB|TCU|TOWERING CUMULUS|CUMULONIMBUS|CUMULUSNIMBUS))?$/);
    if(cloud){
     const base=cloud[2]==='///'?null:Number(cloud[2]),type=cloud[3]?(/^(TCU|TOWERING)/.test(cloud[3])?'TCU':'CB'):'';
     if(base===null||base<=60000)clouds.push({kind:cloud[1],base,type});continue;
    }
    const wx=part.match(/^(?:(VCNTY|VICINITY|NEARBY)\s+)?(?:(LIGHT|MODERATE|HEAVY|PATCHY|DRIFTING|FREEZING)\s+)?(RAIN SHOWERS|RAIN|DRIZZLE|SNOW SHOWERS|SNOW|THUNDERSTORMS?|SHOWERS|FOG|MIST|HAZE|SMOKE|HAIL)$/);
    if(wx){const [kind,label]=kinds[wx[3]],vicinity=!!wx[1];phenomena.push({kind,code:part,label:label+(intensities[wx[2]]||'')+(vicinity?' à proximité':''),vicinity})}
   }
  }
  const rest=tail.slice(tm.index+tm[0].length);
  const trl=rest.match(/(?:^|\.\s*)(?:TRL|TRANSITION LEVEL)\s+(?:FL\s*)?(\d{1,3})(?=\s*(?:\.|$))/);
  const q=rest.match(/(?:^|\.\s*)(QNH\s+(\d{3,4})|ALTIM(?:ETER)?\s+(\d{2}\.\d{2}))\b/);
  return {clouds,phenomena,wind,visibility,temp:Number(tm[1]),dew:tm[2]===undefined?null:Number(tm[2]),qnh:q?(q[2]?Number(q[2])+' hPa':fmt(Number(q[3]))+' inHg (≈ '+Math.round(Number(q[3])*33.8638866667)+' hPa)'):null,clear,trl:trl&&Number(trl[1])>0?Number(trl[1]):null,time:time?time[1]+time[2]:null};
 }
 function atisObservationTime(hhmm,checkedAt){
  const checked=Date.parse(checkedAt);if(!/^([01]\d|2[0-3])[0-5]\d$/.test(hhmm||'')||!Number.isFinite(checked))return null;
  const d=new Date(checked);let stamp=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),Number(hhmm.slice(0,2)),Number(hhmm.slice(2)));
  if(stamp>checked+300000)stamp-=86400000;
  return stamp;
 }
 function chooseWeatherSource(report,activity,requested='atis',now=Date.now()){
  const data=parseAtis(activity?.atis),checked=Date.parse(activity?.checked_at),observedAt=atisObservationTime(data?.time,activity?.checked_at);
  const fresh=t=>Number.isFinite(t)&&t>=now-7200000&&t<=now+300000;
  const usable=data?.wind&&(data.clear||data.clouds.some(c=>c.base!==null));
  const atis=usable&&fresh(checked)&&fresh(observedAt)?{source:'atis',data,observedAt,approximate:false}:null;
  const metar=report?.raw&&!/\bNIL\b/.test(report.raw)?{source:'metar',data:parse(report.raw),observedAt:Date.parse(report.observed_at),approximate:report.approximate===true,station:report.source_icao||'',old:!recent(report,now)}:null;
  if(requested==='metar'&&metar)return metar;
  if(requested==='atis'&&atis)return atis;
  if(metar)return {...metar,reason:!activity?.atis?'ATIS indisponible':!usable||observedAt===null?'ATIS météo incomplet':'ATIS trop ancien'};
  if(atis)return {...atis,reason:'METAR indisponible'};
  return {source:'none',data:null,reason:'Aucun bulletin météo exploitable'};
 }
 function timeFromMetar(raw,now=Date.now()){
  const m=String(raw||'').match(/(?:^|\s)(\d{2})(\d{2})(\d{2})Z(?:\s|$)/);
  if(!m)return null;
  const day=Number(m[1]),hour=Number(m[2]),minute=Number(m[3]);
  if(day<1||day>31||hour>23||minute>59)return null;
  const d=new Date(now),choices=[];
  for(const offset of [-1,0,1]){
   const month=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+offset,1));
   const stamp=Date.UTC(month.getUTCFullYear(),month.getUTCMonth(),day,hour,minute);
   const check=new Date(stamp);
   if(check.getUTCMonth()===month.getUTCMonth()&&check.getUTCDate()===day&&stamp<=now+5*60*1000)choices.push(stamp);
  }
  return choices.length?Math.max(...choices):null;
 }
 function recent(report,now=Date.now()){
  const t=Date.parse(report?.observed_at);return Number.isFinite(t)&&t>=now-ageLimit&&t<=now+5*60*1000;
 }
 function fromVatsim(payload,icao,now=Date.now()){
  if(!Array.isArray(payload))throw Error('Réponse VATSIM inattendue.');
  const found=payload.find(x=>String(x?.id||'').toUpperCase()===icao);
  if(!found||typeof found.metar!=='string')return null;
  const raw=found.metar.trim().replace(/\s+/g,' ');
  const header=raw.match(/^(?:(?:METAR|SPECI)\s+)?(?:(?:COR|AUTO)\s+)?([A-Z0-9]{4})\s+(?:(?:COR|AUTO)\s+)?\d{6}Z\b/i);
  if(header&&header[1].toUpperCase()!==icao)return null;
  if(!header&&!/^(?:(?:METAR|SPECI)\s+)?(?:(?:COR|AUTO)\s+)?\d{6}Z\b/i.test(raw))return null;
  if(/\bNIL\b/.test(raw)||raw.length>2000||!/\b\d{6}Z\b/.test(raw))return null;
  const t=timeFromMetar(raw,now);if(t===null)return null;
  const report={icao,raw:header?raw:'METAR '+icao+' '+raw.replace(/^(?:METAR|SPECI)\s+/i,''),observed_at:new Date(t).toISOString(),manual_source:'VATSIM'};
  return recent(report,now)?report:null;
 }
 async function fetchStation(icao,{fetcher=globalThis.fetch,now=Date.now(),timeout=10000}={}){
  if(!/^[A-Z0-9]{4}$/.test(icao))throw Error('Code ICAO invalide.');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{
   const r=await fetcher('https://metar.vatsim.net/'+encodeURIComponent(icao)+'?format=json',{headers:{Accept:'application/json'},cache:'no-store',signal:controller.signal});
   if(r.status===404||r.status===204)return null;
   if(!r.ok)throw Error('Service METAR indisponible (HTTP '+r.status+').');
   return fromVatsim(await r.json(),icao,now);
  }finally{clearTimeout(timer)}
 }
 function newerOrCorrected(incoming,existing){
  if(!existing)return true;
  const next=Date.parse(incoming.observed_at),old=Date.parse(existing.observed_at);
  return !Number.isFinite(old)||next>old||(next===old&&incoming.raw!==existing.raw);
 }
 function chooseReport(published,local,now=Date.now()){
  if(!local||!recent(local,now))return published;
  if(!published)return local;
  if(!local.approximate&&published.approximate)return local;
  if(local.approximate&&!published.approximate&&recent(published,now))return published;
  if(local.approximate!==published.approximate&&!recent(published,now))return local;
  return Date.parse(local.observed_at)>=Date.parse(published.observed_at)?local:published;
 }
 function svgClouds(row,y){
  const n={FEW:2,SCT:4,BKN:6,OVC:8,VV:0}[row.kind]||0;
  if(row.kind==='VV')return '<g class="wx-profile-vv" data-cloud-type="VV" stroke="#718aa0" stroke-dasharray="3 4"><path d="M56 '+y+'H219 M60 '+Math.max(14,y-10)+'H215"/></g>';
  const type=row.type==='TCU'?'TCU':row.type==='CB'?'CB':'unspecified',width=173,cloudWidth=29,step=n>1?(width-cloudWidth)/(n-1):0,fill=row.kind==='OVC'?'#dce4ed':row.kind==='BKN'?'#eef2f6':'#fff';
  let out='';
  for(let i=0;i<n;i++){
   const x=47+i*step;
   const shape=type==='TCU'?'M0 0 Q-6 -4 1 -10 Q-4 -19 6 -21 Q1 -29 11 -32 Q22 -36 23 -24 Q33 -25 30 -15 Q38 -8 30 0 Z':type==='CB'?'M0 0 Q-7 -5 1 -11 Q-3 -18 6 -21 L8 -31 Q-7 -34 -3 -38 Q4 -43 13 -39 Q24 -44 29 -41 Q38 -38 33 -34 L23 -30 Q35 -22 28 -15 Q40 -7 30 0 Z':'M0 0 q-4 -1 -3 -5 q0 -6 8 -6 q3 -10 12 -7 q8 0 11 8 q9 -2 9 4 q1 6 -6 6Z';
   out+='<g transform="translate('+x+' '+y+')"><path d="'+shape+'" fill="'+(type==='CB'?'#8198ae':fill)+'" stroke="'+(type==='CB'?'#526b82':'#8fa9bd')+'" stroke-width=".75"/>'+(type==='TCU'?'<path d="M6 -11 Q2 -18 11 -19 M13 -25 Q13 -30 20 -29 M15 -6 Q27 -7 25 -15" fill="none" stroke="#b5c6d5" stroke-width="1"/>':type==='CB'?'<path d="M2 -9 Q13 -14 28 -9 M8 -24 Q17 -27 25 -23 M1 -36 Q15 -39 31 -36" fill="none" stroke="#ccd8e4" stroke-width="1.1"/>':'')+'</g>';
  }
  return '<g data-cloud-type="'+type+'"><title>'+({TCU:'TCU : cumulus bourgeonnant',CB:'CB : cumulonimbus en enclume',unspecified:'Type non précisé'})[type]+'</title>'+out+'</g>';
 }
 // Un éclair large, entouré de blanc et d'un contour sombre pour rester
 // lisible sur les nuages, les précipitations et le fond clair.
 function lightningBolt(x,y,scale=1,secondary=false){
  const shape='M13 0 L2 21 H11 L5 40 L24 15 H15 L21 0 Z';
  return '<g transform="translate('+x+' '+y+') scale('+scale+')"><g class="wx-profile-bolt'+(secondary?' wx-profile-bolt-secondary':'')+'"><path d="'+shape+'" fill="#ffdb42" stroke="#fff9cd" stroke-width="4" stroke-linejoin="round"/><path d="'+shape+'" fill="#ffd52b" stroke="#80500c" stroke-width="1.5" stroke-linejoin="round"/></g></g>';
 }
 function render(raw,options={}){
  return renderParsed(parse(raw),{...options,hasTrend:/\b(?:TEMPO|BECMG|PROB(?:30|40)|FM\d{4,6})\b/.test(String(raw||'').toUpperCase().split(/\s+RMK\b/)[0])});
 }
 function renderParsed(p,{approximate=false,source='',sourceLabel='',hasTrend=false}={}){
  const known=p.clouds.filter(x=>x.base!==null).sort((a,b)=>a.base-b.base),unknown=p.clouds.filter(x=>x.base===null);
  const symbolKinds=[...new Set(p.phenomena.map(q=>q.kind))];
  const localKinds=[...new Set(p.phenomena.filter(q=>!q.vicinity).map(q=>q.kind))];
  const localStorm=localKinds.includes('storm'),nearbyStorm=!localStorm&&symbolKinds.includes('storm');
  const height=Math.max(254,Math.min(410,known.length*27+124))+(nearbyStorm?32:0),top=(known.some(c=>c.type)?48:22)+(nearbyStorm?32:0),bottom=height-28,span=bottom-top;
  const maxBase=Math.max(0,...known.map(c=>c.base)),step=maxBase<=10000?2000:maxBase<=25000?5000:10000,maxFt=Math.max(10000,Math.ceil(maxBase/step)*step);
  const y=ft=>bottom-ft/maxFt*span;
  let grid='',marks='',annotations='';
  for(let ft=0;ft<=maxFt;ft+=step){const ay=y(ft);grid+='<path d="M42 '+ay+'H225" stroke="#8ba8be" stroke-opacity=".48" stroke-dasharray="3 4"/><text x="37" y="'+(ay+4)+'" text-anchor="end">'+esc(fmt(ft))+'</text>'}
  const descending=[...known].reverse(),gap=29;
  const placements=descending.map(c=>Math.max(25,Math.min(bottom-20,y(c.base)-7)));
  for(let i=1;i<placements.length;i++)placements[i]=Math.max(placements[i],placements[i-1]+gap);
  for(let i=placements.length-1;i>=0;i--)placements[i]=Math.min(placements[i],bottom-20-(placements.length-1-i)*gap);
  descending.forEach((c,i)=>{
   const ay=y(c.base),ly=placements[i];
   marks+='<path d="M43 '+ay+'H224" stroke="#557b98" stroke-width=".8" stroke-dasharray="2 3"/>'+svgClouds(c,ay);
   annotations+='<path d="M225 '+ay+' L233 '+ly+'" stroke="#507892" stroke-width=".9" fill="none"/><text x="237" y="'+(ly-2)+'" font-weight="700">'+esc(fmt(c.base))+' ft</text><text x="237" y="'+(ly+11)+'" class="wx-profile-cloud-label">'+esc(c.kind+(c.type?' '+c.type:'')+' · '+(c.kind==='FEW'?'Peu nuageux':c.kind==='VV'?'Vis. verticale':labels[c.kind]))+'</text>';
  });
  let ground='';
  if(localKinds.includes('fog')||localKinds.includes('mist')||localKinds.includes('haze'))ground+='<g stroke="#829aad" stroke-linecap="round" stroke-width="'+(localKinds.includes('fog')?3:2)+'" opacity=".8"><path d="M51 '+(bottom-6)+'h162 M66 '+(bottom-12)+'h144 M48 '+(bottom-18)+'h111"/></g>';
  if(localKinds.includes('rain'))ground+='<g class="wx-profile-rain" stroke="#2387c6" stroke-width="1.8" stroke-linecap="round"><path d="M65 '+(bottom-14)+'l-5 9 M96 '+(bottom-14)+'l-5 9 M127 '+(bottom-14)+'l-5 9 M158 '+(bottom-14)+'l-5 9 M189 '+(bottom-14)+'l-5 9"/></g>';
  if(localKinds.includes('snow')||localKinds.includes('hail'))ground+='<g class="wx-profile-snow" fill="#fff" stroke="#7296b2" stroke-width=".8">'+[72,103,134,165,196].map((x,i)=>'<circle cx="'+x+'" cy="'+(bottom-8-i%2*4)+'" r="2.7"/>').join('')+'</g>';
  let stormGraphic='';
  if(localStorm){
   const lowestReported=known.find(c=>c.type==='CB')||known[0];
   const start=Math.max(top+5,Math.min(bottom-49,lowestReported?y(lowestReported.base)+4:bottom-56));
   stormGraphic='<g class="wx-profile-storm" role="img" aria-label="Orage signalé sur l’aéroport"><title>Éclairs : orage signalé, positions indicatives</title>'+lightningBolt(92,start,1.10)+lightningBolt(163,Math.min(bottom-38,start+9),.80,true)+'</g>';
  }else if(nearbyStorm){
   // VCTS ne signifie pas un orage sur l'aérodrome : badge séparé du profil.
   stormGraphic='<g class="wx-profile-storm-nearby" role="img" aria-label="Orage à proximité"><title>Orage à proximité, pas nécessairement sur l’aéroport</title><rect x="46" y="3" width="180" height="28" rx="6" fill="#fff2c7" stroke="#b48526"/>'+lightningBolt(55,7,.50)+'<text x="76" y="21" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#724c13">Orage à proximité</text></g>';
  }
  let clear='';
  if(!known.length&&!unknown.length){
   clear='<text x="136" y="'+(top+span*.43)+'" text-anchor="middle" class="wx-profile-empty">'+(p.clear?'Pas de couche significative':'Aucune base de nuage')+'</text><text x="136" y="'+(top+span*.43+17)+'" text-anchor="middle" class="wx-profile-empty">'+(p.clear?'signalée':'renseignée')+'</text>';
   if(p.clear&&!symbolKinds.length)clear+='<circle cx="135" cy="'+(top+span*.24)+'" r="17" fill="#ffcf48" stroke="#e5a528"/>';
  }
  const legend=p.phenomena.map(q=>'<span class="wx-profile-phenomenon">'+esc(({rain:'🌧️',snow:'❄️',storm:'⚡',fog:'≋',mist:'≋',hail:'◉',haze:'≋'})[q.kind]||'')+' '+esc(q.label)+' ('+esc(q.code)+')</span>').join('');
  const unknownText=unknown.length?'<p class="wx-profile-note">Hauteur inconnue : '+unknown.map(c=>esc(c.kind+(c.type?' '+c.type:''))).join(', ')+'.</p>':'';
  const wind=p.wind?(p.wind.speed===0?'Calme':(p.wind.direction==='VRB'?'Variable':p.wind.direction+'°')+' à '+p.wind.speed+' kt'+(p.wind.gust!==null?' · rafales '+p.wind.gust+' kt':'')):null;
  const param=(name,v)=>'<div><span>'+name+'</span><strong>'+esc(v??'Non renseigné')+'</strong></div>';
  const degrees=v=>Number.isFinite(v)?v+' °C':null;
  const transition=Number.isInteger(p.trl)&&p.trl>0?'FL'+String(p.trl).padStart(3,'0'):sourceLabel==='METAR'?'Non fourni par le METAR':null;
  const bases=p.clouds.filter(c=>['BKN','OVC','VV'].includes(c.kind)&&Number.isFinite(c.base)).map(c=>c.base),ceiling=bases.length?Math.min(...bases):null;
  const vis=p.visibility?.meters,visWidth=Number.isFinite(vis)?Math.max(0,Math.min(100,vis/100)):0;
  const extra='<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0;color:#173b55"><div style="background:#e8f0f6;padding:8px;border-radius:6px"><strong>Plafond</strong><br>'+esc(ceiling===null?'Non renseigné':fmt(ceiling)+' ft AGL')+'</div><div style="background:#e8f0f6;padding:8px;border-radius:6px"><strong>Visibilité</strong><br>'+esc(p.visibility?.text||'—')+'<div style="height:5px;background:#b9cbd6;border-radius:4px;margin-top:5px"><div style="height:5px;background:#247aa5;border-radius:4px;width:'+visWidth+'%"></div></div><small>Échelle 0–10 km</small></div></div>'+(Number.isFinite(p.temp)&&p.temp<=0?'<p style="color:#17628a;font-weight:600">❄ Température négative ou nulle — risque de gel selon les conditions.</p>':'');
  const values='<div class="wx-profile-values" aria-label="Informations du bulletin météo">'+param('WIND · Vent',wind)+param('VIS · Visibilité',p.visibility?.text)+param('TEMP · Température',degrees(p.temp))+param('DP · Point de rosée',degrees(p.dew))+param('QNH · Pression',p.qnh)+param('TRL · Niveau de transition',transition)+'</div>';

  return '<section class="wx-profile"><h4>Vue de côté — météo '+(approximate?'de '+esc(source):'de l’aéroport')+(sourceLabel?' · '+esc(sourceLabel):'')+'</h4>'+values+extra+'<div class="wx-profile-graphic"><svg viewBox="0 0 360 '+height+'" role="img" aria-label="Coupe schématique des bases nuageuses en pieds au-dessus de '+(approximate?'la station voisine':'l’aérodrome')+'"><rect width="360" height="'+height+'" rx="8" fill="#dcebf6"/><g fill="#34556e" font-size="10.5" font-family="system-ui,sans-serif">'+grid+'<text x="7" y="12" font-weight="700">ft</text></g><path d="M42 '+top+'V'+bottom+'" stroke="#91a9bc"/>'+clear+marks+'<g font-family="system-ui,sans-serif" font-size="11.5" fill="#173b55">'+annotations+'</g>'+ground+stormGraphic+'<rect y="'+bottom+'" width="360" height="28" fill="#667d66"/><text x="10" y="'+(bottom+17)+'" font-family="system-ui,sans-serif" font-size="11.5" fill="#fff">Sol · hauteur au-dessus de '+(approximate?'la station':'l’aérodrome')+'</text><path d="M291 '+(bottom+10)+'h55l-5 9h-55z" fill="#454b51" stroke="#d2d6d9"/><path d="M292 '+(bottom+14.5)+'h48" stroke="#fff" stroke-dasharray="6 4"/></svg></div>'+(legend?'<div class="wx-profile-phenomena">'+legend+'</div>':'')+unknownText+'<p class="wx-profile-note">Bases à l’échelle. Silhouettes indicatives : Épaisseur et sommet des nuages inconnus. '+(known.some(c=>c.type==='TCU')?'TCU : cumulus bourgeonnants. ':'')+(known.some(c=>c.type==='CB')?'CB : cumulonimbus. ':'')+'Altitude d’origine des précipitations inconnue.'+(localStorm?' Éclairs symboliques, positions non renseignées.':'')+(approximate?' Coupe de la station voisine, pas du terrain sélectionné.':'')+(hasTrend?' Tendance prévue non représentée ; voir le bulletin original.':'')+'</p></section>';
 }
 return {observation,parse,timeFromMetar,fromVatsim,fetchStation,recent,newerOrCorrected,chooseReport,parseAtis,atisObservationTime,chooseWeatherSource,renderParsed,render};
});
