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
 return {windGeometry,label,render};
});
