import {PrivateTracking,authorizedTracking} from './flight-tracking.mjs';
import coordinates from '../public/airport_coordinates.json' with {type:'json'};

const ORIGIN='https://matthisfr.github.io';
const UPSTREAM='https://apipri.sayintentions.ai/sapi/getWX';
const TTL=5*60*1000, FORCED_MIN=30*1000, ERROR_TTL=60*1000;
const MINUTE_MAX=10, DAY_MAX=250;
const CODE=/^[A-Z0-9]{4}$/;
const known=code=>CODE.test(code)&&Object.hasOwn(coordinates,code);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
const runwayCode=s=>{const m=String(s??'').trim().toUpperCase().match(/^(?:RWY\s*)?(\d{1,2})([LRC]?)$/);return m&&+m[1]>=1&&+m[1]<=36?String(+m[1]).padStart(2,'0')+m[2]:null};
const unique=x=>[...new Set(x.filter(Boolean))];

// Match the same explicit D-ATIS role clauses as the scheduled Python collector.
const digits={ZERO:'0',OH:'0',ONE:'1',TWO:'2',THREE:'3',TREE:'3',FOUR:'4',FIFE:'5',FIVE:'5',SIX:'6',SEVEN:'7',EIGHT:'8',NINE:'9',NINER:'9'};
const wordnum='(?:'+Object.keys(digits).join('|')+')';
const designator='(?:[0-9]{1,2}|'+wordnum+'(?:\\s+'+wordnum+')?)(?:\\s*(?:LEFT|RIGHT|CENTRE|CENTER|[LRC]))?(?![A-Z0-9])';
const designators=designator+'(?:\\s*(?:,\\s*(?:AND\\s+)?|/|\\bAND\\b|&)\\s*'+designator+')*';
const rwy='(?:RUNWAYS?|RWYS?)',arr='(?:ARRIV(?:ALS?|ING)|ARVG|ARRS?|LAND(?:INGS?|ING)?)',dep='(?:DEPART(?:URES?|ING)|DPTG|DEPS?|TAKE[ -]?OFFS?)',join='(?:\\s*(?:AND|/)\\s*)';
const role='(?:'+arr+join+dep+'|'+dep+join+arr+'|'+arr+'|'+dep+')';
const rolePatterns=[
 '('+role+')(?:\\s+AIRCRAFT)?\\s*(?:(?:ARE|IS|USE|USING|ON)\\s+)*'+rwy+'\\s*(?:(?:IS|ARE|IN USE)\\s*)?[:=]?\\s*('+designators+')',
 rwy+'\\s*[:=]?\\s*('+designators+')\\s*(?:FOR|IN USE FOR|USED FOR|AVAILABLE FOR)\\s+('+role+')',
 '(?:^|[;,])\\s*('+role+')\\s*[:=]\\s*(?:'+rwy+'\\s+)?('+designators+')'
];
function textRunways(value){
 return unique([...value.matchAll(new RegExp(designator,'g'))].map(m=>{
  let t=m[0].trim();
  for(const [w,d] of Object.entries(digits))t=t.replace(new RegExp('\\b'+w+'\\b','g'),d);
  for(const [w,d] of Object.entries({LEFT:'L',RIGHT:'R',CENTRE:'C',CENTER:'C'}))t=t.replace(new RegExp('\\b'+w+'\\b','g'),d);
  return runwayCode(t.replace(/\s+/g,''));
 }));
}
export function extractRoles(atis){
 const result={arrival:[],departure:[]};
 for(const clause of String(atis||'').toUpperCase().replace(/[–—]/g,'-').split(/[.;\n]+/)){
  if(/\b(?:CLOSED|CLSD|UNAVAILABLE|NOT IN USE|NOT AVAILABLE|EXPECT|EXPECTED|PLANNED|NOTAM)\b/.test(clause))continue;
  rolePatterns.forEach((s,i)=>{
   for(const m of clause.matchAll(new RegExp(s,'g'))){
    const type=m[i===1?2:1],rwys=textRunways(m[i===1?1:2]);
    for(const [name,re] of [['arrival',arr],['departure',dep]])if(new RegExp(re).test(type))result[name]=unique([...result[name],...rwys]);
   }
  });
 }
 return result;
}
function cleanAtis(value,secrets){
 if(typeof value!=='string')return '';
 const s=value.trim();
 if(!s||s.length>6000||secrets.some(k=>k&&s.includes(k))||/https?:\/\/|\b(?:api[_ -]?key|developer[_ -]?key|authorization)\s*[:=]/i.test(s))return '';
 return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
}
export function airportMetadata(record,code,secrets,now=Date.now()){
 const item=record&&String(record.airport||'').trim().toUpperCase()===code?record:null;
 const atis=cleanAtis(item?.atis_cpdlc,secrets)||cleanAtis(item?.atis,secrets);
 const x=item?.active_runway;
 const active=unique((Array.isArray(x)?x:typeof x==='string'?x.split(/\s*(?:[,;/]|\band\b|\bet\b)\s*/i):[]).map(runwayCode));
 return {active,...extractRoles(atis),atis,checked_at:new Date(now).toISOString(),state:item?'ok':'unavailable'};
}

export async function fetchAirport(code,env,fetcher=fetch){
 if(!known(code)||!env.SAYINTENTIONS_API_KEY||!env.SAYINTENTIONS_DEVELOPER_KEY)throw Error('Service indisponible');
 const keys=[env.SAYINTENTIONS_API_KEY,env.SAYINTENTIONS_DEVELOPER_KEY];
 const url=new URL(UPSTREAM);url.searchParams.set('api_key',keys[0]);url.searchParams.set('icao',code);
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
 try{
  const response=await fetcher(url.href,{headers:{'X-Developer-Key':keys[1],Accept:'application/json'},redirect:'error',signal:controller.signal});
  if(!response.ok)throw Error('API indisponible');
  if(Number(response.headers?.get('content-length')||0)>2000000)throw Error('Réponse trop longue');
  const body=await response.text();if(body.length>2000000)throw Error('Réponse trop longue');
  const data=JSON.parse(body);
  if(!Array.isArray(data?.airports)||data.error)throw Error('Réponse inattendue');
  const record=data.airports.find(x=>x&&String(x.airport||'').trim().toUpperCase()===code);
  return airportMetadata(record,code,keys);
 }catch(_){throw Error('Service SayIntentions indisponible')}finally{clearTimeout(timer)}
}

// One global Durable Object, so even forged Origin headers cannot bypass the
// upstream minute/day quotas. No user identity, pilot telemetry or IP stored.
export class AirportCache {
 constructor(state,env){this.storage=state.storage;this.env=env;this.pending=new Map();this.tracking=new PrivateTracking(env)}
 async reserve(now){
  const minute=Math.floor(now/60000),day=Math.floor(now/86400000);
  return this.storage.transaction(async tx=>{
   let q=await tx.get('quota')||{};
   if(q.minute!==minute){q.minute=minute;q.minCount=0}
   if(q.day!==day){q.day=day;q.dayCount=0}
   if(q.minCount>=MINUTE_MAX||q.dayCount>=DAY_MAX)return false;
   q.minCount++;q.dayCount++;await tx.put('quota',q);return true;
  });
 }
 async obtain(code,force){
  const key='airport:'+code,previous=await this.storage.get(key),now=Date.now();
  const cached=previous?.activity,age=now-(previous?.attempt||0);
  if(cached&&previous.ok&&age<(force?FORCED_MIN:TTL))return {airport:code,activity:cached,status:'cached'};
  if(previous&&!previous.ok&&age<ERROR_TTL)return {airport:code,activity:cached,status:'stale'};
  if(!await this.reserve(now))return {airport:code,activity:cached,status:'stale'};
  try{
   const activity=await fetchAirport(code,this.env);
   await this.storage.put(key,{attempt:Date.now(),ok:true,activity});
   return {airport:code,activity,status:'fresh'};
  }catch(_){
   await this.storage.put(key,{attempt:Date.now(),ok:false,activity:cached});
   return {airport:code,activity:cached,status:'stale'};
  }
 }
 async fetch(request){
  const url=new URL(request.url);if(url.pathname==='/tracking')return json(await this.tracking.get());const code=url.searchParams.get('icao')||'';
  if(!known(code))return json({error:'Aéroport non autorisé'},400);
  let p=this.pending.get(code);
  if(!p){
   p=this.obtain(code,url.searchParams.get('force')==='1');
   this.pending.set(code,p);
  }
  try{
   const result=await p;
   return result.activity?json(result):json({airport:code,status:'unavailable'},503);
  }catch(_){return json({error:'Service temporairement indisponible'},503)}
  finally{if(this.pending.get(code)===p)this.pending.delete(code)}
 }
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!['/airport','/tracking'].includes(url.pathname))return json({error:'Not found'},404);
  if(request.headers.get('Origin')!==ORIGIN)return new Response('Forbidden',{status:403,headers:{'Cache-Control':'no-store'}});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':url.pathname==='/tracking'?'Accept, X-Tracking-Token':'Accept','Access-Control-Max-Age':'600'}});
  if(request.method!=='GET')return json({error:'Méthode interdite'},405);
  if(url.pathname==='/tracking'){
   if(!await authorizedTracking(request,env))return json({error:'Authentification requise'},401);
   try{const stub=env.AIRPORT_CACHE.get(env.AIRPORT_CACHE.idFromName('journal-msfs-v1'));return await stub.fetch('https://airport-cache.internal/tracking')}catch(_){return json({status:'unavailable',flight:null},503)}
  }
  const code=url.searchParams.get('icao')||'';
  if(!known(code))return json({error:'Aéroport non autorisé'},400);
  try{
   const stub=env.AIRPORT_CACHE.get(env.AIRPORT_CACHE.idFromName('journal-msfs-v1'));
   const internal=new URL('https://airport-cache.internal/airport');internal.searchParams.set('icao',code);
   if(url.searchParams.get('force')==='1')internal.searchParams.set('force','1');
   return await stub.fetch(internal.href);
  }catch(_){return json({error:'Service temporairement indisponible'},503)}
 }
};
