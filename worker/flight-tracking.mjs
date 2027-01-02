// Private SI live-position service; never return other pilots or comms.
const TRACKER='https://tracker.sayintentions.ai/api/public/active-flights';
const SAPI='https://apipri.sayintentions.ai/sapi/getCommsHistory';
const PREFIX='journal-msfs-flight-v1:';
const cleanNum=(n,min,max)=>n!==null&&n!==undefined&&n!==''&&Number.isFinite(Number(n))&&Number(n)>=min&&Number(n)<=max?Number(n):null;
const cleanText=(n,max=20)=>typeof n==='string'&&/^[A-Z0-9 -]+$/i.test(n)&&n.length<=max?n.toUpperCase():null;
const validId=n=>/^\d{1,20}$/.test(String(n??''))&&Number(n)>0?String(n):null;
export async function trackingToken(api,developer){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(PREFIX+api+':'+developer));
 return Array.from(new Uint8Array(raw),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function authorizedTracking(req,env){
 if(!env.SAYINTENTIONS_API_KEY||!env.SAYINTENTIONS_DEVELOPER_KEY)return false;
 const supplied=req.headers.get('X-Tracking-Token')||'';
 if(!/^[a-f0-9]{64}$/.test(supplied))return false;
 const expected=await trackingToken(env.SAYINTENTIONS_API_KEY,env.SAYINTENTIONS_DEVELOPER_KEY);
 let difference=0;for(let i=0;i<64;i++)difference|=supplied.charCodeAt(i)^expected.charCodeAt(i);return difference===0;
}
async function requestJson(url,headers,fetcher){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
 try{
  const res=await fetcher(url,{headers:{...headers,Accept:'application/json'},redirect:'error',signal:ctl.signal});
  if(res.status===429)throw Object.assign(Error('quota'),{code:'rate_limited'});
  if(!res.ok)throw Object.assign(Error('upstream'),{code:res.status===401||res.status===403?'credentials':'upstream'});
  const raw=await res.text();if(raw.length>15000000)throw Error('response too large');
  return JSON.parse(raw);
 }finally{clearTimeout(timer)}
}
export async function ownFlightId(env,fetcher=fetch){
 const url=new URL(SAPI);url.searchParams.set('api_key',env.SAYINTENTIONS_API_KEY);
 const data=await requestJson(url.href,{'X-Developer-Key':env.SAYINTENTIONS_DEVELOPER_KEY},fetcher);
 const id=validId(data?.flight_id);
 if(id)return id;
 if(data?.error&&!/no active flight|no flight|not found|no session/i.test(String(data.error)))throw Error('session unavailable');
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('session unavailable');
 return null;
}
export function normalizeFlight(list,id,now=Date.now()){
 if(!id)return null;
 if(!Array.isArray(list)){if(list&&typeof list==='object'&&Object.keys(list).length===0)return null;throw Error('Unexpected tracker response')}
 const f=list.find(x=>validId(x?.flight_id)===id);if(!f)return null;
 const lat=cleanNum(f.lat,-90,90),lon=cleanNum(f.lon,-180,180);if(lat===null||lon===null)return null;
 const heading=cleanNum(f.heading,0,360);
 return {flight_id:id,lat,lon,heading:heading===360?0:heading,altitude_ft:cleanNum(f.altitude,-2000,65000),airspeed_kt:cleanNum(f.airspeed,0,1000),origin:cleanText(f.flight_plan_origin||f.origin,4),destination:cleanText(f.flight_plan_destination||f.final_destination,4),callsign:cleanText(f.flight_icao),aircraft:cleanText(f.aircraft_icao,8),minutes_to_tod:cleanNum(f.minutes_to_tod,0,1440),received_at:new Date(now).toISOString()};
}
export class PrivateTracking {
 constructor(env,fetcher=fetch){this.env=env;this.fetcher=fetcher;this.last=null;this.lastAt=0;this.sessionId=null;this.sessionAt=0;this.pending=null}
 async sample(now){
  if(now-this.sessionAt>=30000||!this.sessionAt){this.sessionId=await ownFlightId(this.env,this.fetcher);this.sessionAt=now}
  if(!this.sessionId)return {status:'waiting',flight:null};
  const list=await requestJson(TRACKER,{'x-api-key':this.env.SAYINTENTIONS_API_KEY},this.fetcher);
  let flight=normalizeFlight(list,this.sessionId,now);
  if(!flight&&now-this.sessionAt>=10000){this.sessionId=await ownFlightId(this.env,this.fetcher);this.sessionAt=now;flight=normalizeFlight(list,this.sessionId,now)}
  return flight?{status:'active',flight}:{status:'waiting',flight:null};
 }
 async get(now=Date.now()){
  const ttl=this.last?.status==='active'?4500:this.last?.status==='rate_limited'?60000:12000;
  if(this.last&&now-this.lastAt<ttl)return this.last;
  if(this.pending)return this.pending;
  this.pending=(async()=>{try{this.last=await this.sample(now)}catch(e){this.last={status:e.code==='rate_limited'?'rate_limited':e.code==='credentials'?'credentials':'unavailable',flight:null}}finally{this.lastAt=Date.now();this.pending=null}return this.last})();
  return this.pending;
 }
}
