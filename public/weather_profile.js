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
  return {clouds,phenomena,wind,visibility,temp,dew,qnh,clear};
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
  if(row.kind==='VV')return '<g class="wx-profile-vv" stroke="#718aa0" stroke-dasharray="3 4"><path d="M56 '+y+'H219 M60 '+Math.max(14,y-10)+'H215"/></g>';
  const width=173,cloudWidth=29,step=n>1?(width-cloudWidth)/(n-1):0,fill=row.kind==='OVC'?'#dce4ed':row.kind==='BKN'?'#eef2f6':'#fff';
  let out='';
  for(let i=0;i<n;i++){
   const x=47+i*step;
   out+='<path d="M'+x+' '+y+' q-4 -1 -3 -5 q0 -6 8 -6 q3 -10 12 -7 q8 0 11 8 q9 -2 9 4 q1 6 -6 6Z" fill="'+fill+'" stroke="#8fa9bd" stroke-width=".65"/>';
  }
  return '<g>'+out+'</g>';
 }
 function render(raw,{approximate=false,source=''}={}){
  const p=parse(raw),hasTrend=/\b(?:TEMPO|BECMG|PROB(?:30|40)|FM\d{4,6})\b/.test(String(raw||'').toUpperCase().split(/\s+RMK\b/)[0]),known=p.clouds.filter(x=>x.base!==null).sort((a,b)=>a.base-b.base),unknown=p.clouds.filter(x=>x.base===null);
  const height=Math.max(254,Math.min(410,known.length*27+124)),top=18,bottom=height-28,span=bottom-top;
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
   marks+='<path d="M43 '+ay+'H224" stroke="#557b98" stroke-width=".8" stroke-dasharray="2 3"/>'+svgClouds(c,Math.max(18,ay));
   annotations+='<path d="M225 '+ay+' L233 '+ly+'" stroke="#507892" stroke-width=".9" fill="none"/><text x="237" y="'+(ly-2)+'" font-weight="700">'+esc(fmt(c.base))+' ft</text><text x="237" y="'+(ly+11)+'" class="wx-profile-cloud-label">'+esc(c.kind+(c.type?' '+c.type:'')+' · '+(c.kind==='FEW'?'Peu nuageux':c.kind==='VV'?'Vis. verticale':labels[c.kind]))+'</text>';
  });
  const symbolKinds=[...new Set(p.phenomena.map(q=>q.kind))];
  const localKinds=[...new Set(p.phenomena.filter(q=>!q.vicinity).map(q=>q.kind))];
  let ground='';
  if(localKinds.includes('fog')||localKinds.includes('mist')||localKinds.includes('haze'))ground+='<g stroke="#829aad" stroke-linecap="round" stroke-width="'+(localKinds.includes('fog')?3:2)+'" opacity=".8"><path d="M51 '+(bottom-6)+'h162 M66 '+(bottom-12)+'h144 M48 '+(bottom-18)+'h111"/></g>';
  if(localKinds.includes('rain'))ground+='<g class="wx-profile-rain" stroke="#2387c6" stroke-width="1.8" stroke-linecap="round"><path d="M65 '+(bottom-14)+'l-5 9 M96 '+(bottom-14)+'l-5 9 M127 '+(bottom-14)+'l-5 9 M158 '+(bottom-14)+'l-5 9 M189 '+(bottom-14)+'l-5 9"/></g>';
  if(localKinds.includes('snow')||localKinds.includes('hail'))ground+='<g class="wx-profile-snow" fill="#fff" stroke="#7296b2" stroke-width=".8">'+[72,103,134,165,196].map((x,i)=>'<circle cx="'+x+'" cy="'+(bottom-8-i%2*4)+'" r="2.7"/>').join('')+'</g>';
  if(localKinds.includes('storm'))ground+='<path class="wx-profile-storm" d="M211 '+(bottom-25)+'l-8 12h6l-4 9 13-14h-6l4-7z" fill="#e6ad18" stroke="#98690b" stroke-width=".6"/>';
  let clear='';
  if(!known.length&&!unknown.length){
   clear='<text x="136" y="'+(top+span*.43)+'" text-anchor="middle" class="wx-profile-empty">'+(p.clear?'Pas de couche significative':'Aucune base de nuage')+'</text><text x="136" y="'+(top+span*.43+17)+'" text-anchor="middle" class="wx-profile-empty">'+(p.clear?'signalée':'renseignée')+'</text>';
   if(p.clear&&!symbolKinds.length)clear+='<circle cx="135" cy="'+(top+span*.24)+'" r="17" fill="#ffcf48" stroke="#e5a528"/>';
  }
  const legend=p.phenomena.map(q=>'<span class="wx-profile-phenomenon">'+esc(({rain:'🌧️',snow:'❄️',storm:'⚡',fog:'≋',mist:'≋',hail:'◉',haze:'≋'})[q.kind]||'')+' '+esc(q.label)+' ('+esc(q.code)+')</span>').join('');
  const unknownText=unknown.length?'<p class="wx-profile-note">Hauteur inconnue : '+unknown.map(c=>esc(c.kind+(c.type?' '+c.type:''))).join(', ')+'.</p>':'';
  const wind=p.wind?(p.wind.direction==='VRB'?'Variable':p.wind.direction+'°')+' / '+p.wind.speed+' kt'+(p.wind.gust!==null?' · rafales '+p.wind.gust+' kt':''):'Non renseigné';
  const param=(name,v)=>'<div><span>'+name+'</span><strong>'+esc(v??'Non renseigné')+'</strong></div>';
  return '<section class="wx-profile"><h4>Vue de côté — météo '+(approximate?'de '+esc(source):'de l’aéroport')+'</h4><div class="wx-profile-graphic"><svg viewBox="0 0 360 '+height+'" role="img" aria-label="Coupe schématique des bases nuageuses en pieds au-dessus de '+(approximate?'la station voisine':'l’aérodrome')+'"><rect width="360" height="'+height+'" rx="8" fill="#dcebf6"/><g fill="#34556e" font-size="10.5" font-family="system-ui,sans-serif">'+grid+'<text x="7" y="12" font-weight="700">ft</text></g><path d="M42 '+top+'V'+bottom+'" stroke="#91a9bc"/>'+clear+marks+'<g font-family="system-ui,sans-serif" font-size="11.5" fill="#173b55">'+annotations+'</g>'+ground+'<rect y="'+bottom+'" width="360" height="28" fill="#667d66"/><text x="10" y="'+(bottom+17)+'" font-family="system-ui,sans-serif" font-size="11.5" fill="#fff">Sol · hauteur au-dessus de '+(approximate?'la station':'l’aérodrome')+'</text><path d="M291 '+(bottom+10)+'h55l-5 9h-55z" fill="#454b51" stroke="#d2d6d9"/><path d="M292 '+(bottom+14.5)+'h48" stroke="#fff" stroke-dasharray="6 4"/></svg></div>'+(legend?'<div class="wx-profile-phenomena">'+legend+'</div>':'')+unknownText+'<p class="wx-profile-note">Bases à l’échelle. Épaisseur des nuages et altitude d’origine des précipitations inconnues.'+(approximate?' Coupe de la station voisine, pas du terrain sélectionné.':'')+(hasTrend?' Tendance prévue non représentée ; voir le bulletin original.':'')+'</p><div class="wx-profile-values">'+param('💨 Vent',wind)+param('👁 Visibilité',p.visibility?.text)+param('🌡 Température',p.temp===null?null:p.temp+' °C'+(p.dew===null?'':' · rosée '+p.dew+' °C'))+param('◉ QNH',p.qnh)+'</div></section>';
 }
 return {observation,parse,timeFromMetar,fromVatsim,fetchStation,recent,newerOrCorrected,chooseReport,render};
});
