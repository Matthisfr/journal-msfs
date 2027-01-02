import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trackingToken,authorizedTracking,normalizeFlight,ownFlightId,PrivateTracking} from '../worker/flight-tracking.mjs';
const env={SAYINTENTIONS_API_KEY:'fake-pilot',SAYINTENTIONS_DEVELOPER_KEY:'fake-dev'};
const sample=[{flight_id:123,lat:43.5,lon:7.2,heading:270,altitude:17000,airspeed:245,origin:'LFMN',final_destination:'LFPO',flight_icao:'AFR2809',aircraft_icao:'A320',displayname:'private',userId:1},{flight_id:456,lat:0,lon:0,heading:90,displayname:'other'}];
test('Accès privé : token dérivé et non transmis à SI',async()=>{
 const token=await trackingToken(env.SAYINTENTIONS_API_KEY,env.SAYINTENTIONS_DEVELOPER_KEY);
 assert.equal(token.length,64);
 const req=x=>new Request('https://worker.workers.dev/tracking',{headers:x?{'X-Tracking-Token':x}:{}});
 assert.equal(await authorizedTracking(req(),env),false);
 assert.equal(await authorizedTracking(req('a'.repeat(64)),env),false);
 assert.equal(await authorizedTracking(req(token),env),true);
 assert.equal(await authorizedTracking(req(token),{}),false);
});
test('Ne sélectionne que la session SI authentifiée, champs limités',()=>{
 const f=normalizeFlight(sample,'123');assert.equal(f.lat,43.5);assert.equal(f.origin,'LFMN');assert.equal(f.heading,270);assert.equal(f.airspeed_kt,245);assert.equal(f.flight_id,'123');assert.equal(f.displayname,undefined);assert.equal(f.userId,undefined);assert.equal(normalizeFlight(sample,'999'),null);assert.equal(normalizeFlight({},'123'),null);assert.equal(normalizeFlight([{flight_id:123,lat:null,lon:7}],'123'),null);
});
test('La session est déterminée par les credentials personnels, pas par le callsign',async()=>{
 let calls=0;const tracker=new PrivateTracking(env,async(url,options)=>{
  calls++;assert.equal(options.redirect,'error');
  if(url.includes('getCommsHistory')){assert.equal(options.headers['X-Developer-Key'],env.SAYINTENTIONS_DEVELOPER_KEY);return Response.json({flight_id:123,comm_history:[{private:'secret'}]})}
  assert.equal(options.headers['x-api-key'],env.SAYINTENTIONS_API_KEY);return Response.json(sample);
 });
 const f=await tracker.get();assert.equal(f.status,'active');assert.equal(f.flight.flight_id,'123');assert.equal(calls,2);assert.equal((await tracker.get()).status,'active');assert.equal(calls,2);
});
test('No active flight: no public tracker call and no fake coordinates',async()=>{
 const tracker=new PrivateTracking(env,async()=>Response.json({error:'No active flight could be found.'}));
 assert.deepEqual(await tracker.get(),{status:'waiting',flight:null});
});
test('Rate limit respects explicit error state',async()=>{
 const tracker=new PrivateTracking(env,async()=>new Response('',{status:429}));assert.deepEqual(await tracker.get(),{status:'rate_limited',flight:null});
});
