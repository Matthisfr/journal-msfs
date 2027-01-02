/* Shared weather artwork for the route map and the vertical-profile ribbon. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.MSFSFlightWeatherIcons=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const numeric=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
 const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
 const deg=v=>((v%360)+360)%360;
 function windGeometry(point){
  const speed=numeric(point?.wind),dir=numeric(point?.direction);
  if(speed===null||speed<0)return null;
  // Open-Meteo uses the meteorological direction (where wind comes FROM).
  // SVG points right at 0°, so a north wind must rotate by +90° (down).
  const from=dir===null?null:deg(dir),toward=from===null?null:deg(from+180);
  return {speed,from,toward,rotation:from===null?null:deg(from+90),length:Math.round(clamp(13+speed*.27,13,60)*10)/10};
 }
 function label(kind,p){
  if(kind==='clouds'){const coverage=numeric(p?.cloud);return coverage===null?'Couverture nuageuse inconnue':'Nuages : '+Math.round(coverage)+' %'}
  if(kind==='winds'){const w=windGeometry(p);return !w?'Vent non renseigné':w.speed===0?'Vent calme · '+(p?.levelLabel||'niveau indiqué'):'Vent · '+Math.round(w.speed)+' kt'+(w.from===null?' · direction inconnue':' · du '+Math.round(w.from)+'° vers '+Math.round(w.toward)+'°')}
  if(kind==='temp')return 'Température : '+(numeric(p?.temp)==null?'—':Math.round(p.temp)+' °C');
  if(kind==='humidity')return 'Humidité relative : '+(numeric(p?.humidity)==null?'—':Math.round(p.humidity)+' %');
  if(kind==='cold')return 'Conditions froides et humides · indicateur, pas diagnostic de givrage';
  if(kind==='storms')return 'Orage dans la zone';
  if(kind==='precip')return p?.snow?'Neige prévue au sol':'Précipitations prévues au sol';
  return '';
 }
 function clouds(point){
  const cov=clamp(numeric(point?.cloud)??0,0,100);
  const count=cov<35?2:cov<70?3:4;
  const shapes=[
   {x:23,y:22,s:.86,d:-1.6},{x:48,y:29,s:.80,d:-.7},
   {x:34,y:39,s:1.04,d:-2.3},{x:51,y:13,s:.66,d:-1.2}
  ];
  const fill=cov>=70?'#b8cbdc':cov>=35?'#d8e6ee':'#f5fbff';
  return '<svg class="efb-cloud-art" viewBox="0 0 72 58" aria-hidden="true" data-cloud-count="'+count+'">'+shapes.slice(0,count).map((p,i)=>'<g transform="translate('+p.x+' '+p.y+') scale('+p.s+')"><g class="efb-cloud-drift" style="--wx-delay:'+p.d+'s"><path d="M-19 4 C-23 -1 -19 -8 -12 -8 C-10 -17 3 -19 8 -10 C16 -12 23 -4 20 3 C20 7 15 10 10 10 H-10 C-15 10 -19 8 -19 4Z" fill="'+fill+'" stroke="#54718b" stroke-width="1.5" stroke-linejoin="round"/><path d="M-12 5 H10" fill="none" stroke="#fff" stroke-opacity="'+(i===2?.35:.65)+'" stroke-width="1.3" stroke-linecap="round"/></g></g>').join('')+'</svg>';
 }
 function wind(point){
  const w=windGeometry(point);
  if(!w||w.from===null&&w.speed!==0)return '<svg class="efb-wind-art" viewBox="0 0 72 72" aria-hidden="true"><path d="M28 36H44" stroke="#9bc5d6" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="3 4"/></svg>';
  if(w.speed===0)return '<svg class="efb-wind-art" viewBox="0 0 72 72" aria-hidden="true" data-wind-speed="0"><circle cx="36" cy="36" r="4" fill="none" stroke="#90d5e8" stroke-width="2"/></svg>';
  const duration=clamp(2.5-w.speed*.009,1.05,2.4).toFixed(2);
  const lines=[{y:-9,f:.68,delay:-.35},{y:0,f:1,delay:0},{y:9,f:.78,delay:-.65}];
  const art=lines.map((l,i)=>{
   const len=w.length*l.f,x0=-len/2,x1=len/2,y=l.y;
   const d='M'+x0.toFixed(2)+' '+y+' L'+x1.toFixed(2)+' '+y;
   // The faint static track and small head preserve the direction even when animation is disabled.
   return '<path d="'+d+'" stroke="#163d54" stroke-opacity=".65" stroke-width="'+(i===1?4.8:3.8)+'" stroke-linecap="round" fill="none"/><path d="'+d+'" stroke="#7ab5cd" stroke-opacity=".48" stroke-width="1.4" stroke-linecap="round" fill="none"/><path class="efb-wind-trace" pathLength="100" d="'+d+'" stroke="'+(i===1?'#e4faff':'#9ee3fc')+'" stroke-width="'+(i===1?2.8:2.1)+'" stroke-linecap="round" fill="none" style="--wx-delay:'+l.delay+'s;--wx-duration:'+duration+'s"/>'+(i===1?'<path class="efb-wind-head" d="M'+(x1-4.5).toFixed(2)+' -3.2 L'+x1.toFixed(2)+' 0 L'+(x1-4.5).toFixed(2)+' 3.2" stroke="#e4faff" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round" style="--wx-duration:'+duration+'s"/>':'');
  }).join('');
  return '<svg class="efb-wind-art" viewBox="0 0 72 72" aria-hidden="true" data-wind-from="'+w.from+'" data-wind-to="'+w.toward+'" data-wind-speed="'+w.speed+'" data-wind-length="'+w.length+'"><g transform="translate(36 36) rotate('+w.rotation+')">'+art+'</g></svg>';
 }
 function render(kind,p){
  if(kind==='clouds')return clouds(p);
  if(kind==='winds'){
   const w=windGeometry(p);
   const from=w?.from===null||w?.from===undefined?'—':String(Math.round(w.from)%360).padStart(3,'0')+'°';
   const value=!w?'—':w.speed===0?'Calme · 0 kt':from+' · '+Math.round(w.speed)+' kt';
   return '<span class="efb-wind-glyph">'+wind(p)+'<span class="efb-wind-value">'+value+'</span></span>';
  }
  if(kind==='temp')return '<span class="efb-wx-reading efb-wx-temperature">🌡 '+(numeric(p?.temp)==null?'—':Math.round(p.temp)+'°')+'</span>';
  if(kind==='humidity')return '<span class="efb-wx-reading efb-wx-humidity">💧 '+(numeric(p?.humidity)==null?'—':Math.round(p.humidity)+'%')+'</span>';
  if(kind==='cold')return '<span class="efb-wx-reading efb-wx-cold" aria-label="Froid et humide">❄</span>';
  if(kind==='storms')return '⛈️';
  if(kind==='precip')return p?.snow?'🌨️':'🌧️';
  return '';
 }

 // Route-relative components use true ground track, not aircraft heading.
 function trueBearing(a,b){
  const lat1=numeric(a?.lat),lon1=numeric(a?.lon),lat2=numeric(b?.lat),lon2=numeric(b?.lon);
  if([lat1,lon1,lat2,lon2].some(v=>v===null)||Math.abs(lat1)>90||Math.abs(lat2)>90)return null;
  const r=Math.PI/180,phi1=lat1*r,phi2=lat2*r,dl=(lon2-lon1)*r;
  const y=Math.sin(dl)*Math.cos(phi2),x=Math.cos(phi1)*Math.sin(phi2)-Math.sin(phi1)*Math.cos(phi2)*Math.cos(dl);
  if(Math.hypot(x,y)<1e-8)return null;
  return deg(Math.atan2(y,x)/r);
 }
 function trackAt(route,i){
  const q=route?.[i];if(!q)return null;
  for(let j=i+1;j<route.length;j++){const v=trueBearing(q,route[j]);if(v!==null)return v}
  // At the arrival use the incoming track (final great-circle bearing).
  for(let j=i-1;j>=0;j--){const v=trueBearing(q,route[j]);if(v!==null)return deg(v+180)}
  return null;
 }
 function relativeWind(p){
  const w=windGeometry(p),track=numeric(p?.trackTrue);
  if(!w)return null;
  if(w.speed===0)return {long:0,cross:0,track};
  if(track===null||w.from===null)return null;
  const a=(w.from-track)*Math.PI/180;
  const long=-w.speed*Math.cos(a),cross=w.speed*Math.sin(a);
  return {long:Math.abs(long)<1e-8?0:long,cross:Math.abs(cross)<1e-8?0:cross,track:deg(track)};
 }
 const signed=n=>Math.round(Math.abs(n))===0?'0':(n>0?'+':'−')+Math.round(Math.abs(n));
 function crossLabel(c){return Math.round(Math.abs(c))===0?'—':(c>0?'D':'G')+' '+Math.round(Math.abs(c))+' kt'}
 function relativeLabel(p){
  const v=relativeWind(p);
  if(!v)return label('winds',p)+' · Composantes indisponibles';
  if(!v.long&&!v.cross)return 'Vent calme';
  return label('winds',p)+' · Route vraie '+(v.track===null?'—':Math.round(v.track)%360+'°')+' · '+signed(v.long)+' kt longitudinal (− face, + arrière) · '+(Math.round(Math.abs(v.cross))?Math.round(Math.abs(v.cross))+' kt de travers depuis la '+(v.cross>0?'droite':'gauche'):'sans composante traversière significative');
 }
 function profileWind(p){
  const v=relativeWind(p),w=windGeometry(p);
  if(!v)return '<span class="efb-relative-wind efb-relative-unknown"><span class="efb-relative-neutral">—</span><span class="efb-relative-long">N/D</span></span>';
  const magnitude=Math.abs(v.long),cross=Math.abs(v.cross),isLong=Math.round(magnitude)>0;
  let art='',color='#72cfff',kind='cross';
  if(isLong){
   kind=v.long>0?'tail':'head';color=v.long>0?'#62dfa4':'#ff9198';
   const len=clamp(10+magnitude*.42,10,57),duration=clamp(2.5-magnitude*.014,.75,2.4).toFixed(2);
   art=[[-7,.7,-.35],[0,1,0],[7,.78,-.65]].map(([y,f,delay],i)=>{
    const x0=-len*f/2,x1=len*f/2,d='M'+x0.toFixed(2)+' '+y+' L'+x1.toFixed(2)+' '+y;
    return '<path d="'+d+'" stroke="'+color+'" stroke-opacity=".27" stroke-width="2" fill="none" stroke-linecap="round"/><path class="efb-wind-trace" pathLength="100" d="'+d+'" stroke="'+color+'" stroke-width="'+(i===1?2.8:1.9)+'" stroke-linecap="round" fill="none" style="--wx-duration:'+duration+'s;--wx-delay:'+delay+'s"/>'+(i===1?'<path d="M'+(x1-4).toFixed(2)+' -3.4 L'+x1.toFixed(2)+' 0 L'+(x1-4).toFixed(2)+' 3.4" stroke="'+color+'" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>':'');
   }).join('');
   art='<g transform="translate(36 14)'+(v.long<0?' rotate(180)':'')+'">'+art+'</g>';
  } else if(Math.round(cross)>0){
   // Perpendicular to the profile plane: dot or cross, with explicit FROM side below.
   art='<circle cx="36" cy="14" r="8" fill="none" stroke="'+color+'" stroke-width="1.7"/>'+(v.cross>0?'<path d="M33 11 L39 17 M39 11 L33 17" stroke="'+color+'" stroke-width="2" stroke-linecap="round"/>':'<circle cx="36" cy="14" r="3" fill="'+color+'"/>');
  } else {kind='calm';art='<circle cx="36" cy="14" r="4" fill="none" stroke="#a8bdc9" stroke-width="1.5"/>'}
  return '<span class="efb-relative-wind efb-relative-'+kind+'" data-longitudinal="'+v.long.toFixed(2)+'" data-crosswind="'+v.cross.toFixed(2)+'"><svg viewBox="0 0 72 28" class="efb-relative-art" aria-hidden="true">'+art+'</svg><span class="efb-relative-long">'+(w.speed===0?'Calme':signed(v.long)+' kt')+'</span>'+(Math.round(cross)>0?'<span class="efb-relative-cross">'+crossLabel(v.cross)+'</span>':'')+'</span>';
 }
 return {windGeometry,label,render,trueBearing,trackAt,relativeWind,relativeLabel,profileWind};
});
