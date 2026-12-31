import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{AirportCache,extractRoles,airportMetadata,fetchAirport} from '../worker/airport-live.mjs';
const bulletin='NICE COTE D AZUR. INFO OSCAR. RNAV APCH RWY 22R. ARVG RWY 22R. DPTG RWY 22L. WIND 250 AT 18.';
test('D-ATIS: rôles explicites, numéros, phrases négatives',()=>{
 assert.deepEqual(extractRoles(bulletin),{arrival:['22R'],departure:['22L']});
 assert.deepEqual(extractRoles('ARVG AND DPTG RWYS 04L, 04R.'),{arrival:['04L','04R'],departure:['04L','04R']});
 assert.deepEqual(extractRoles('Landing runway zero four left. Departing runway zero four right.'),{arrival:['04L'],departure:['04R']});
 assert.deepEqual(extractRoles('ILS RWY 22R OTS. RWY 22L CLSD. EXPECT LANDING RWY 04R.'),{arrival:[],departure:[]});
});
test('Réponse limitée aux données génériques de l’aéroport',()=>{
 const data=airportMetadata({airport:'LFMN',atis_cpdlc:bulletin,private:'never',api_key:'dummy-secret'},'LFMN',['dummy-secret']);
 assert.deepEqual(data.arrival,['22R']);assert.deepEqual(data.departure,['22L']);assert.ok(!JSON.stringify(data).includes('dummy-secret'));assert.ok(!JSON.stringify(data).includes('never'));
 assert.equal(airportMetadata({airport:'LFMN',atis:'api_key: dummy-secret'},'LFMN',['dummy-secret']).atis,'');
 assert.equal(airportMetadata({airport:'LFMD',atis:bulletin},'LFMN',[]).atis,'');
});
test('appel amont limité au code demandé, sans fuite de clé',async()=>{
 const env={SAYINTENTIONS_API_KEY:'test-private-key',SAYINTENTIONS_DEVELOPER_KEY:'test-private-developer'};
 const result=await fetchAirport('LFMN',env,async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,'https://apipri.sayintentions.ai');assert.equal(u.searchParams.get('icao'),'LFMN');assert.equal(opts.redirect,'error');assert.equal(opts.headers['X-Developer-Key'],env.SAYINTENTIONS_DEVELOPER_KEY);
  return new Response(JSON.stringify({airports:[{airport:'LFMN',atis_cpdlc:bulletin,api_key:'test-private-key'}]}));
 });
 assert.equal(result.atis,bulletin);assert.ok(!JSON.stringify(result).includes('test-private-key'));
 await assert.rejects(fetchAirport('XXXX',env,async()=>assert.fail('forbidden airport')),/indisponible/);
});
test('origine, méthode et ICAO contrôlés avant la requête',async()=>{
 let count=0;const env={AIRPORT_CACHE:{idFromName:()=>1,get:()=>({fetch:async()=>{count++;return new Response('ok')}})}};
 const req=(url,origin='https://matthisfr.github.io',method='GET')=>new Request('https://worker.workers.dev'+url,{method,headers:{Origin:origin}});
 assert.equal((await worker.fetch(req('/airport?icao=LFMN','https://other.example'),env)).status,403);
 assert.equal((await worker.fetch(req('/airport?icao=XXXX'),env)).status,400);
 assert.equal((await worker.fetch(req('/airport?icao=LFMN',undefined,'POST'),env)).status,405);
 assert.equal((await worker.fetch(req('/airport?icao=LFMN'),env)).status,200);
 assert.equal(count,1);
});
test('Quota global : 10 appels par minute et 250 par jour',async()=>{
 const map=new Map();const storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),transaction:async f=>f(storage)};
 const cache=new AirportCache({storage},{});
 const now=Date.parse('2026-12-31T12:00:00Z');
 for(let i=0;i<10;i++)assert.equal(await cache.reserve(now),true);
 assert.equal(await cache.reserve(now),false);assert.equal(await cache.reserve(now+60000),true);
 for(let m=2;m<=25;m++)for(let n=0;n<10;n++){if((m-2)*10+n+11<250)assert.equal(await cache.reserve(now+m*60000),true)}
 assert.equal(await cache.reserve(now+26*60000),false);
 assert.equal(await cache.reserve(now+86400000),true);
});
test('cache durable anti-rafales, même si actualisation explicite',async()=>{
 const map=new Map();const storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v),transaction:async f=>f(storage)};
 const cache=new AirportCache({storage},{});
 const activity=airportMetadata({airport:'LFMN',atis_cpdlc:bulletin},'LFMN',[]);
 await storage.put('airport:LFMN',{ok:true,attempt:Date.now(),activity});
 let result=await cache.obtain('LFMN',false);assert.equal(result.status,'cached');
 result=await cache.obtain('LFMN',true);assert.equal(result.status,'cached');
 assert.equal(await storage.get('quota'),undefined);
});
