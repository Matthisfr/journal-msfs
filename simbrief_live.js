/* Latest OFP, requested directly from the SimBrief public fetcher. */
(() => {
'use strict';
const n=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
const records=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):v&&typeof v==='object'?[v]:[];
const icao=v=>String(v||'').trim().toUpperCase();
const airport=a=>({icao:icao(a.icao_code||a.icao),name:a.name,lat:n(a.pos_lat),lon:n(a.pos_long),elevation_ft:n(a.elevation),transition_altitude_ft:n(a.trans_alt),transition_level_ft:n(a.trans_level),plan_rwy:a.plan_rwy,metar:a.metar,metar_time:a.metar_time,taf:a.taf,taf_time:a.taf_time});
const time=v=>{if(typeof v==='string'&&/^\d+:\d{2}:\d{2}$/.test(v))return v;if(typeof v==='string'&&/^\d+:\d{2}$/.test(v))return v+':00';if(n(v)==null||Number(v)<0)return null;const t=Math.floor(Number(v));return [Math.floor(t/3600),Math.floor(t%3600/60),t%60].map(x=>String(x).padStart(2,'0')).join(':')};
const stamp=v=>{if(v==null||v==='')return null;const s=String(v),d=/^\d{10,13}$/.test(s)?new Date(Number(s)*(s.length===10?1000:1)):new Date(s);return Number.isFinite(d.getTime())?d.toISOString():null};
function normalize(d){
 const a=airport(d.origin||{}),b=airport(d.destination||{});if(!/^[A-Z]{4}$/.test(a.icao)||!/^[A-Z]{4}$/.test(b.icao)||a.icao===b.icao)throw Error('Aucun OFP valide reçu de SimBrief');
 const g=d.general||{},ac=d.aircraft||{},t=d.times||{},p=d.params||{},fuel=d.fuel||{},points=[];
 const fixes=Array.isArray(d.navlog)?d.navlog:records(d.navlog?.fix);
 for(const f of fixes){const lat=n(f.pos_lat),lon=n(f.pos_long);if(lat==null||lon==null||Math.abs(lat)>90||Math.abs(lon)>180)continue;const q={lat,lon,name:String(f.ident||''),altitude_ft:n(f.altitude_feet),ground_height_ft:n(f.ground_height),wind_dir:n(f.wind_dir),wind_kt:n(f.wind_spd),oat_c:n(f.oat),stage:f.stage,airway:f.via_airway,time_total:time(f.time_total),leg_nm:n(f.distance)};const prev=points.at(-1);if(!prev||prev.lat!==lat||prev.lon!==lon)points.push(q)}
 const generated=stamp(p.time_generated||p.time_generated_utc);if(!generated)throw Error('Date de génération OFP absente');
 return {state:'ok',source:'simbrief-live',username:'Matthis',retrieved_at:new Date().toISOString(),origin:a,destination:b,alternates:records(d.alternate).map(airport).filter(x=>/^[A-Z]{4}$/.test(x.icao)),flight_number:g.flight_number||g.callsign,airline:g.icao_airline,aircraft:ac.icaocode||ac.name,route:g.route,altitude:g.initial_altitude,route_distance_nm:n(g.route_distance),gc_distance_nm:n(g.gc_distance),sid:g.sid_ident,star:g.star_ident,airac:p.airac,fuel:{units:p.units,ramp:n(fuel.plan_ramp),takeoff:n(fuel.plan_takeoff),landing:n(fuel.plan_landing)},enroute_time:time(t.est_time_enroute),block_time:time(t.est_block||t.sched_block),scheduled_departure:stamp(t.sched_out||t.sched_off),scheduled_arrival:stamp(t.sched_in||t.sched_on),estimated_departure:stamp(t.est_off),estimated_arrival:stamp(t.est_on),generated_at:generated,route_points:points};
}
let pending=null,last=null;
async function fetchLatest(){
 if(pending)return pending;
 pending=(async()=>{const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const u=new URL('https://www.simbrief.com/api/xml.fetcher.php');u.searchParams.set('username','Matthis');u.searchParams.set('json','v2');u.searchParams.set('_',Date.now().toString());
 const r=await fetch(u.toString(),{cache:'no-store',signal:controller.signal,credentials:'omit'});
 if(!r.ok)throw Error('SimBrief HTTP '+r.status);
 const f=normalize(await r.json());last=f;document.dispatchEvent(new CustomEvent('msfs:simbrief-live',{detail:f}));return f;
 }finally{clearTimeout(timer)}})();
 try{return await pending}finally{pending=null}
}
window.MSFSSimbriefLive={fetchLatest,normalize,getLast:()=>last};
})();
