const assert=require('node:assert/strict');
const test=require('node:test');
const r=require('../public/runway_map.js');
const data=require('../public/airport_runways.json').airports;
const now=Date.parse('2026-12-31T12:00:00Z');
const nice=data.LFMN;
test('Nice : identifiants, dimensions et géométrie réelles',()=>{
 assert.equal(nice.length,2);
 assert.deepEqual(nice.map(x=>[x.a,x.b,x.length_m,x.width_m]),[['04L','22R',2628,45],['04R','22L',2963,45]]);
 assert.equal(r.heading(nice[1],'a'),45);
 const p=r.projection(nice);assert.equal(p.lines.length,2);
 for(const x of nice){const a=p.point(x.a_pos),b=p.point(x.b_pos);assert.ok(b[0]>a[0]);assert.ok(b[1]<a[1]);}
});
test('Cap vrai et vent : face, arrière et travers',()=>{
 assert.deepEqual(r.components({direction:'090',speed:15},45),{head:11,cross:11});
 assert.deepEqual(r.components({direction:'090',speed:15},225),{head:-11,cross:-11});
 assert.equal(r.components({direction:'VRB',speed:8},45),null);
 assert.deepEqual(r.components({direction:'VRB',speed:0},45),{head:0,cross:0});
 assert.equal(r.runwayCode('RWY 4R'),'04R');assert.equal(r.runwayCode('37R'),'');
});
test('Configuration récente confirmée ; configuration ancienne clairement signalée',()=>{
 const activity={active:['04R'],checked_at:'2026-12-31T11:30:00Z'};
 const live=r.render(nice,activity,{direction:'090',speed:15},{icao:'LFMN',now});
 assert.match(live,/04R · ACTIVE/);assert.match(live,/2[\s\u202f]963 × 45 m/);assert.match(live,/Face 11 kt · travers 11 kt D/);
 assert.doesNotMatch(live,/22L · ACTIVE/);
 const stale=r.render(nice,{...activity,checked_at:'2026-12-31T08:30:00Z'},null,{icao:'LFMN',now});
 assert.match(stale,/ancienne, non confirmée/);assert.doesNotMatch(stale,/wx-runway-status-active/);assert.match(stale,/04R · ACTIVE/);assert.match(stale,/dernière configuration connue, non confirmée/);
 assert.match(r.render(nice,{active:['36'],checked_at:activity.checked_at},null,{now}),/non reconnue/);
 assert.match(r.render([],activity,null,{now}),/Aucune piste renseignée/);
});
test('Coordonnées inconnues : liste de dimensions et pas de dessin inventé',()=>{
 const html=r.render([{a:'04',b:'22',length_m:800,width_m:25,a_heading:45,b_heading:225}],null,{direction:'VRB',speed:8},{now});
 assert.match(html,/Coordonnées des seuils indisponibles/);assert.match(html,/800 × 25 m/);assert.doesNotMatch(html,/<svg/);
});
test('ATIS : arrivée A bleue, départ D vert, et source affichée sans HTML actif',()=>{
 const bulletin='Landing runway 04L. Departing runway 04R. <script>alert(1)</script>';
 const activity={active:['04R'],arrival:['04L'],departure:['04R'],atis:bulletin,checked_at:'2026-12-31T11:30:00Z'};
 const html=r.render(nice,activity,null,{icao:'LFMN',now});
 assert.match(html,/04L · ARRIVÉE/);
 assert.match(html,/04R · DÉPART/);
 assert.match(html,/data-runway-role="arrival"/);
 assert.match(html,/data-runway-role="departure"/);
 assert.match(html,/ATIS SayIntentions/);
 assert.match(html,/collecte automatique chaque heure/);
 assert.doesNotMatch(html,/github\.com\/.*workflow/);
 assert.doesNotMatch(r.render(nice,activity,null,{icao:'LFMN',now,liveConfigured:true}),/collecte automatique chaque heure/);
 assert.match(html,/&lt;script&gt;/);
 assert.doesNotMatch(html,/<script>/);
 const stale=r.render(nice,{...activity,checked_at:'2026-12-31T08:30:00Z'},null,{now});
 assert.match(stale,/Bulletin ancien/);
 assert.doesNotMatch(stale,/wx-runway-status-active/);assert.match(stale,/ancienne, non confirmée/);assert.match(stale,/data-runway-role="arrival"/);
});
test('Flèches pleines : grandes pointes contrastées et direction correcte',()=>{
 const activity={active:['04R'],arrival:['04L'],departure:['04R'],checked_at:'2026-12-31T11:30:00Z'};
 const html=r.render(nice,activity,{direction:'090',speed:15},{now});
 const polygons=[...html.matchAll(/<polygon [^>]+>/g)].map(m=>m[0]);
 assert.equal(polygons.length,3);
 const points=tag=>tag.match(/points="([^"]+)"/)[1].split(' ').map(Number).reduce((a,n,i)=>{if(i%2===0)a.push([n]);else a.at(-1).push(n);return a},[]);
 const wind=polygons.find(tag=>tag.includes('data-wind-arrow'));
 const wp=points(wind);
 assert.ok(wp[3][0]<wp[0][0],'vent d’est : pointe vers l’ouest');
 assert.ok(Math.hypot(wp[2][0]-wp[4][0],wp[2][1]-wp[4][1])>=20);
 assert.ok(Math.hypot(wp[0][0]-wp[6][0],wp[0][1]-wp[6][1])<=6.1);
 for(const role of ['arrival','departure']){
  const tag=polygons.find(tag=>tag.includes('data-runway-role="'+role+'"'));
  const pp=points(tag);
  assert.match(tag,/stroke="#[0-9a-f]{6}" stroke-width="1.25"/);
  assert.ok(Math.hypot(pp[2][0]-pp[4][0],pp[2][1]-pp[4][1])>=15);
  assert.ok(pp[3][0]>pp[0][0]&&pp[3][1]<pp[0][1],'cap nord-est des 04');
 }
 const dual=r.render(nice,{...activity,arrival:['04R']},{direction:'VRB',speed:10},{now});
 assert.match(dual,/data-runway-role="arrival"/);assert.match(dual,/data-runway-role="departure"/);assert.doesNotMatch(dual,/data-wind-arrow/);
});

