/* Schéma des pistes OurAirports, vent du METAR, activité SayIntentions. Simulation uniquement. */
((root,factory)=>{const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MSFSRunways=api})(typeof globalThis==='object'?globalThis:this,()=>{
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=n=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:0});
 const rad=x=>x*Math.PI/180;
 const validNum=x=>typeof x==='number'&&Number.isFinite(x);
 const coord=p=>Array.isArray(p)&&p.length===2&&p.every(validNum)&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180;
 function runwayCode(s){const m=String(s||'').trim().toUpperCase().match(/^(?:RWY\s*)?(\d{1,2})([LRC]?)$/);if(!m||Number(m[1])<1||Number(m[1])>36)return '';return String(Number(m[1])).padStart(2,'0')+m[2]}
 function bearing(a,b){
  if(!coord(a)||!coord(b)||(a[0]===b[0]&&a[1]===b[1]))return null;
  const d=rad(b[1]-a[1]),la=rad(a[0]),lb=rad(b[0]);
  return (Math.atan2(Math.sin(d)*Math.cos(lb),Math.cos(la)*Math.sin(lb)-Math.sin(la)*Math.cos(lb)*Math.cos(d))*180/Math.PI+360)%360;
 }
 function heading(r,end){
  const supplied=r[end+'_heading'];
  if(validNum(supplied))return (supplied+360)%360;
  return end==='a'?bearing(r.a_pos,r.b_pos):bearing(r.b_pos,r.a_pos);
 }
 function components(wind,hdg){
  if(!wind||!validNum(wind.speed)||wind.speed<0||!validNum(hdg))return null;
  if(wind.speed===0)return {head:0,cross:0};
  if(!/^\d{3}$/.test(String(wind.direction))||Number(wind.direction)>360)return null;
  const delta=rad(Number(wind.direction)-hdg);
  return {head:Math.round(wind.speed*Math.cos(delta)),cross:Math.round(wind.speed*Math.sin(delta))};
 }
 function activityState(activity,now=Date.now()){
  const time=Date.parse(activity?.checked_at),age=now-time;
  const codes=key=>[...new Set(Array.isArray(activity?.[key])?activity[key].map(runwayCode).filter(Boolean):[])];
  return {recent:Number.isFinite(time)&&age>=-5*60*1000&&age<=2*60*60*1000,active:codes('active'),arrival:codes('arrival'),departure:codes('departure'),time};
 }
 function projection(rows){
  const lines=rows.filter(r=>coord(r.a_pos)&&coord(r.b_pos)&&bearing(r.a_pos,r.b_pos)!==null);
  if(!lines.length)return {lines:[],point:()=>null};
  const points=lines.flatMap(r=>[r.a_pos,r.b_pos]),ref=points[0],latMean=points.reduce((s,p)=>s+p[0],0)/points.length;
  const raw=p=>[(((p[1]-ref[1]+540)%360)-180)*Math.cos(rad(latMean)),p[0]-ref[0]];
  const xy=points.map(raw),xs=xy.map(p=>p[0]),ys=xy.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const sx=maxX-minX,sy=maxY-minY,scale=Math.min(210/Math.max(sx,1e-8),164/Math.max(sy,1e-8));
  return {lines,point:p=>{const [x,y]=raw(p);return [146+(x-(minX+maxX)/2)*scale,121-(y-(minY+maxY)/2)*scale]}};
 }
 function windText(wind,approx){
  if(!wind||!validNum(wind.speed))return 'Vent non disponible';
  if(wind.speed===0)return 'Vent calme';
  return (wind.direction==='VRB'?'Variable':wind.direction+'°')+' / '+fmt(wind.speed)+' kt'+(validNum(wind.gust)?' · rafales '+fmt(wind.gust)+' kt':'')+(approx?' · station voisine':'');
 }
 const rolesFor=(code,sets)=>({arrival:sets.arrival.has(runwayCode(code)),departure:sets.departure.has(runwayCode(code)),active:sets.active.has(runwayCode(code))});
 function roleColor(role){return role.arrival&&!role.departure?'#1568aa':role.departure?'#168349':role.active?'#237446':'#344853'}
 function roleLabel(role){return role.arrival&&role.departure?'ARRIVÉE / DÉPART':role.arrival?'ARRIVÉE':role.departure?'DÉPART':role.active?'ACTIVE':''}
 function draw(rows,wind,sets){
  const proj=projection(rows);if(!proj.lines.length)return '<p class="wx-runway-note">Coordonnées des seuils indisponibles : dimensions et caps ci-dessous.</p>';
  const labels=[],lengthLabels=[],marks=[],arrows=[],arrowBoxes=[],width=360,height=250;
  const pt=p=>p.map(x=>Math.round(x*10)/10).join(' ');
  // Flèche pleine : pointe nettement plus large que la tige, contour contrasté.
  const arrowPoints=(start,u,v,length,head,halfHead,halfShaft)=>{
   const at=(along,across)=>[start[0]+u*along-v*across,start[1]+v*along+u*across];
   const shoulder=length-head;
   return [at(0,-halfShaft),at(shoulder,-halfShaft),at(shoulder,-halfHead),at(length,0),at(shoulder,halfHead),at(shoulder,halfShaft),at(0,halfShaft)];
  };
  const overlapsArrow=(x,y,w,h)=>arrowBoxes.some(b=>Math.abs(x-b.x)<(w+b.w)/2+2&&Math.abs(y-b.y)<(h+b.h)/2+2);

  for(const r of proj.lines){
   const a=proj.point(r.a_pos),b=proj.point(r.b_pos),dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy),ux=dx/d,uy=dy/d;
   const none={arrival:false,departure:false,active:false};
   const ar=r.closed?none:rolesFor(r.a,sets),br=r.closed?none:rolesFor(r.b,sets);
   const aa=ar.active||ar.arrival||ar.departure,bb=br.active||br.arrival||br.departure,isActive=aa||bb;
   const stroke=r.closed?'#8f999f':roleColor({arrival:ar.arrival||br.arrival,departure:ar.departure||br.departure,active:ar.active||br.active});
   const sw=Math.max(6,Math.min(14,(r.width_m||30)/Math.max(r.length_m,1)*d));
   marks.push('<path d="M'+pt(a)+'L'+pt(b)+'" stroke="#7793a4" stroke-width="'+(sw+2)+'" stroke-linecap="round"/><path d="M'+pt(a)+'L'+pt(b)+'" stroke="'+stroke+'" stroke-width="'+sw+'" stroke-linecap="round"'+(r.closed?' stroke-dasharray="5 6"':'')+'/><path d="M'+pt(a)+'L'+pt(b)+'" stroke="'+(isActive?'#dbffe7':'#ffffff')+'" stroke-opacity=".85" stroke-width="1" stroke-dasharray="6 6"/>');
   const dirArrow=(start,u,v,role,offset=0)=>{
    const inset=Math.min(6,d*.08),length=Math.min(36,Math.max(14,d*.42));
    const scale=Math.min(1,length/30),head=Math.min(15,length*.55);
    start=[start[0]+u*inset-v*offset,start[1]+v*inset+u*offset];
    const colors={arrival:['#63d4ff','#073e68'],departure:['#78f09b','#064829'],active:['#f5fff6','#214f3a']};
    const [fill,stroke]=colors[role],points=arrowPoints(start,u,v,length,head,(offset?6.5:8)*scale,2.4*scale);
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    arrowBoxes.push({x:(minX+maxX)/2,y:(minY+maxY)/2,w:maxX-minX,h:maxY-minY});
    arrows.push('<polygon points="'+points.map(pt).join(' ')+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.25" stroke-linejoin="round" data-runway-role="'+role+'"><title>'+roleLabel({arrival:role==='arrival',departure:role==='departure',active:role==='active'})+'</title></polygon>');
   };
   for(const [start,u,v,role] of [[a,ux,uy,ar],[b,-ux,-uy,br]]){
    if(role.arrival)dirArrow(start,u,v,'arrival',role.departure?-14:0);
    if(role.departure)dirArrow(start,u,v,'departure',role.arrival?14:0);
    if(role.active&&!role.arrival&&!role.departure)dirArrow(start,u,v,'active');
   }
   if(proj.lines.length<=5){
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],side=((mid[0]-146)*(-uy)+(mid[1]-121)*ux)>=0?1:-1;
    lengthLabels.push({point:mid,x:mid[0]-uy*side*24,y:mid[1]+ux*side*24,text:fmt(r.length_m)+' m'});
   }
   for(const [code,point,x,y,role] of [[r.a,a,-ux,-uy,ar],[r.b,b,ux,uy,br]]){
    if(!code)continue;
    labels.push({code,point,x:Math.max(14,Math.min(260,point[0]+x*17)),y:Math.max(18,Math.min(232,point[1]+y*17)),role,closed:r.closed});
   }
  }
  // Toutes les flèches restent au-dessus des pistes, y compris aux croisements.
  marks.push(...arrows);
  // Décaler les étiquettes rapprochées, jamais les pistes; trait de rappel vers le seuil.
  const placed=[];for(const label of labels){
   const chips=[...(label.role.arrival?[['A','#1568aa']]:[]),...(label.role.departure?[['D','#168349']]:[])];
   const codeW=Math.max(22,label.code.length*7+8),w=codeW+chips.length*15,candidates=[[0,0],[0,-13],[0,13],[-20,0],[20,0],[-20,-13],[20,13],[-30,16],[30,-16],[0,26],[0,-26]];
   let pos=[label.x,label.y];
   for(const [dx,dy] of candidates){const x=Math.max(w/2+2,Math.min(276-w/2,label.x+dx)),y=Math.max(11,Math.min(239,label.y+dy));if(!overlapsArrow(x,y,w,16)&&!placed.some(p=>Math.abs(p.x-x)<(p.w+w)/2+2&&Math.abs(p.y-y)<14)){pos=[x,y];break}}
   placed.push({x:pos[0],y:pos[1],w});
   const x0=pos[0]-w/2,y0=pos[1]-8;
   marks.push('<path d="M'+pt(label.point)+'L'+pt(pos)+'" stroke="#657f8e" stroke-width=".7"/><rect x="'+x0+'" y="'+y0+'" width="'+codeW+'" height="16" rx="4" fill="'+(label.closed?'#71808a':roleColor(label.role))+'"/><text x="'+(x0+codeW/2)+'" y="'+(pos[1]+4)+'" fill="#fff" font-size="11.5" text-anchor="middle" font-weight="700">'+esc(label.code)+'</text>');
   chips.forEach(([letter,color],i)=>{const x=x0+codeW+i*15;marks.push('<rect x="'+(x+1)+'" y="'+y0+'" width="14" height="16" rx="3" fill="'+color+'"/><text x="'+(x+8)+'" y="'+(pos[1]+4)+'" font-size="10.5" font-weight="750" text-anchor="middle" fill="#fff">'+letter+'</text>')});
  }
  for(const label of lengthLabels){
   const w=Math.max(47,label.text.length*6+8),candidates=[[0,0],[0,-17],[0,17],[-24,0],[24,0],[-24,-17],[24,17]];
   let pos=null;
   for(const [dx,dy] of candidates){const x=Math.max(w/2+3,Math.min(276-w/2,label.x+dx)),y=Math.max(12,Math.min(238,label.y+dy));if(!overlapsArrow(x,y,w,14)&&!placed.some(p=>Math.abs(p.x-x)<(p.w+w)/2+3&&Math.abs(p.y-y)<17)){pos=[x,y];break}}
   if(!pos)continue;
   placed.push({x:pos[0],y:pos[1],w});
   marks.push('<path d="M'+pt(label.point)+'L'+pt(pos)+'" stroke="#688492" stroke-width=".7"/><rect x="'+(pos[0]-w/2)+'" y="'+(pos[1]-7)+'" width="'+w+'" height="14" rx="3" fill="#f3f8fa" stroke="#adc2cf"/><text x="'+pos[0]+'" y="'+(pos[1]+3.5)+'" text-anchor="middle" fill="#29485e" font-size="10.5" font-weight="700">'+esc(label.text)+'</text>');
  }
  let arrow='';
  const d=Number(wind?.direction);
  if(wind&&wind.speed>0&&/^\d{3}$/.test(String(wind.direction))&&d<=360){
   // Le vent est annoncé d'où il vient ; la pointe indique où il souffle.
   const ux=Math.sin(rad(d)),uy=-Math.cos(rad(d)),start=[316+ux*26,62+uy*26];
   const points=arrowPoints(start,-ux,-uy,52,19,10.5,3);
   arrow='<polygon data-wind-arrow="true" points="'+points.map(pt).join(' ')+'" fill="#ffca42" stroke="#734709" stroke-width="1.6" stroke-linejoin="round"><title>Vent du '+esc(wind.direction)+'°</title></polygon>';
  } else arrow='<text x="316" y="67" text-anchor="middle" fill="#536b7d" font-size="11">'+(wind?.speed===0?'Calme':wind?.direction==='VRB'?'VRB':'—')+'</text>';
  return '<svg class="wx-runway-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="Pistes orientées nord, seuils et direction du vent"><rect width="360" height="250" rx="9" fill="#e1edf0"/><path d="M281 0V250" stroke="#b8cbd3" stroke-width="1"/><circle cx="316" cy="62" r="32" fill="#f3f8fa" stroke="#b1c4cf"/><path d="M316 32V92 M286 62H346" stroke="#bbcad1" stroke-dasharray="3 4"/><text x="316" y="24" font-weight="700" font-size="12" text-anchor="middle" fill="#2b485d">N</text>'+arrow+'<text x="316" y="105" text-anchor="middle" font-size="11" fill="#39566a">VENT</text><text x="316" y="124" text-anchor="middle" font-size="14" font-weight="700" fill="#17394d">'+esc(wind?.speed===0?'Calme':wind?.direction==='VRB'?'VRB':wind?.direction?wind.direction+'°':'—')+'</text><text x="316" y="142" text-anchor="middle" font-size="14" font-weight="700" fill="#17394d">'+(validNum(wind?.speed)?fmt(wind.speed)+' kt':'—')+'</text>'+(validNum(wind?.gust)?'<text x="316" y="159" text-anchor="middle" font-size="10" fill="#734709">Raf. '+fmt(wind.gust)+' kt</text>':'')+'<g font-family="system-ui,sans-serif">'+marks.join('')+'</g><g transform="translate(20 23)" fill="#2b485d"><path d="M0 -10L-5 7L0 3L5 7Z"/><text x="0" y="-13" text-anchor="middle" font-size="10">N</text></g></svg>';
 }
 function activityDate(st){return Number.isFinite(st.time)?' · relevé '+new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(st.time))+' UTC':'';}
 function renderAtis(activity,options={}){
  const st=activityState(activity,options.now??Date.now()),date=activityDate(st);
  const refresh='<small class="wx-runway-note">ATIS : collecte automatique chaque heure ; Nice et les aéroports du dernier plan de vol publié toutes les 30 min environ. Le bouton Tout actualiser charge la dernière publication disponible.</small>';
  const bulletin=typeof activity?.atis==='string'&&activity.atis.trim()?activity.atis.trim():'';
  const atis='<div class="wx-atis"><h4>ATIS SayIntentions</h4>'+(bulletin?'<p class="wx-atis-date'+(!st.recent?' wx-atis-stale':'')+'" style="font-weight:600;color:'+(st.recent?'#167044':Number.isFinite(st.time)&&Date.now()-st.time<4*3600000?'#9a5700':'#b42318')+'">'+esc((st.recent?'Dernier bulletin récupéré':'Bulletin ancien — à actualiser')+date)+'</p><pre class="wx-atis-text">'+esc(bulletin)+'</pre>':'<p class="wx-runway-note">Pas de bulletin ATIS SayIntentions disponible.</p>')+'</div>';
  return atis+(options.liveConfigured?'':refresh);
 }
 function render(rows,activity,wind,options={}){
  const code=String(options.icao||'');
  const st=activityState(activity,options.now??Date.now());
  const sets=Object.fromEntries(['active','arrival','departure'].map(k=>[k,new Set(st[k])]));
  const valid=Array.isArray(rows)?rows.filter(r=>r&&validNum(r.length_m)&&r.length_m>0):[];
  const known=new Set(valid.filter(r=>!r.closed).flatMap(r=>[runwayCode(r.a),runwayCode(r.b)]));
  const listed=[...new Set([...st.active,...st.arrival,...st.departure])];
  const matched=listed.filter(x=>known.has(x));
  const isActive=st.recent&&matched.length>0;
  let meta='SayIntentions : configuration non disponible.';
  if(listed.length&&st.recent){
   const lines=[];
   if(st.arrival.length)lines.push('Arrivée : '+st.arrival.join(', '));
   if(st.departure.length)lines.push('Départ : '+st.departure.join(', '));
   const other=st.active.filter(x=>!st.arrival.includes(x)&&!st.departure.includes(x));
   if(other.length)lines.push('Active (rôle non précisé) : '+other.join(', '));
   meta='SayIntentions : '+lines.join(' · ')+(listed.some(x=>!known.has(x))?' · '+(isActive?'certains seuils ne correspondent pas à la base.':'configuration non reconnue dans la base des pistes.'):'');
  }
  else if(listed.length)meta='Dernière configuration SayIntentions (ancienne, non confirmée) : '+[st.arrival.length?'Arrivée : '+st.arrival.join(', '):'',st.departure.length?'Départ : '+st.departure.join(', '):'',st.active.length?'Active : '+st.active.join(', '):''].filter(Boolean).join(' · ')+'.';
  else if(st.recent)meta='SayIntentions : aucune piste active renseignée.';
  const date=activityDate(st);
  const legend='<div class="wx-runway-legend"><span><b class="wx-runway-chip-arr">A</b> Arrivée</span><span><b class="wx-runway-chip-dep">D</b> Départ</span><span><i class="wx-runway-chip-active"></i> Active, rôle non précisé</span></div>';
  const atis=options.includeAtis===false?'':renderAtis(activity,options);
  const parts=valid.map(r=>{
   const codes=[r.a,r.b].filter(Boolean).join(' / '),width=validNum(r.width_m)?' × '+fmt(r.width_m):'';
   const rows=['a','b'].filter(e=>r[e]).map(e=>{
    const hc=components(wind,heading(r,e)),role=r.closed?{}:rolesFor(r[e],sets),label=roleLabel(role),cls=role.arrival&&role.departure?'both':role.arrival?'arrival':role.departure?'departure':role.active?'active':'';
    const direction=hc?(hc.head<0?'Arrière '+fmt(-hc.head):'Face '+fmt(hc.head))+' kt · travers '+fmt(Math.abs(hc.cross))+' kt'+(hc.cross===0?'':hc.cross>0?' D':' G'):'Composantes non calculables';
    const graphic=hc&&cls?'<span style="display:inline-flex;gap:8px;align-items:center;color:#17394d;font-weight:600" aria-label="'+esc(direction)+'"><span title="Vent longitudinal">'+(hc.head<0?'↑':'↓')+' '+fmt(Math.abs(hc.head))+' kt</span><span title="Vent traversier">'+(hc.cross>0?'←':hc.cross<0?'→':'↔')+' '+fmt(Math.abs(hc.cross))+' kt</span></span>':'';
    return '<div class="wx-runway-end'+(cls?' wx-runway-end-'+cls:'')+'"><strong>'+esc(r[e])+(label?' · '+label:'')+'</strong><span>'+esc(direction)+'</span>'+graphic+'</div>';
   }).join('');
   return '<div class="wx-runway-row"><div class="wx-runway-row-head"><strong>'+esc(codes)+(r.closed?' · FERMÉE':'')+'</strong><span>'+fmt(r.length_m)+width+' m</span></div>'+rows+'</div>';
  }).join('');
  return '<section class="wx-runways"><h4>Vue de dessus — pistes et vent</h4><div class="wx-runway-status'+(isActive?' wx-runway-status-active':'')+'">'+esc(meta+date)+'</div><div class="wx-runway-wind">'+(options.windSource?esc('Source du vent : '+options.windSource):'')+(options.approximate?' · station voisine':'')+'</div>'+(valid.length?draw(valid,wind,sets)+legend+atis+parts:'<p class="wx-runway-note">Aucune piste renseignée dans la base OurAirports.</p>'+atis)+'<p class="wx-runway-note">Source : OurAirports. Caps vrais, dimensions en mètres ; largeur graphique agrandie pour la lisibilité. Composantes indicatives, pour simulation. '+(options.windSource==='ATIS SayIntentions'?'La référence du vent ATIS peut différer des caps vrais. ':'')+(options.approximate?'Vent issu de la station voisine. ':'')+'Rôles A/D : seulement ceux explicitement annoncés dans l’ATIS. Si le bulletin est ancien, le dessin représente la dernière configuration connue, non confirmée. Piste active ≠ ensemble des pistes ouvertes.</p>'+'</section>';
 }
 return {runwayCode,bearing,heading,components,activityState,projection,renderAtis,render};
});

