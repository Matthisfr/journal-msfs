(()=>{'use strict';
const $=id=>document.getElementById(id);
const privateMode=document.documentElement.dataset.siPrivate==='1';
const isNum=n=>n!==null&&n!==undefined&&n!==''&&Number.isFinite(Number(n));
const format=(n,suffix)=>isNum(n)?Math.round(Number(n)).toLocaleString('fr-FR')+suffix:'—';
const state={enabled:false,follow:true,flight:null,last:null,trace:[],timer:null,controller:null,seq:0,endpoint:null,token:null};
const key='journal-msfs-si-credentials';
function credentials(){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
async function makeToken(keys){
 const v=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('journal-msfs-flight-v1:'+keys.api+':'+keys.developer));
 return Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,'0')).join('');
}
async function endpoint(){
 if(privateMode)return new URL('/api/si-tracking',location.origin).href;
 const res=await fetch('airport_live_config.json',{cache:'no-store'});if(!res.ok)throw Error('configuration');
 const cfg=await res.json();if(!cfg.tracking_endpoint){
  if(!cfg.tracking_private_url)throw Error('not_deployed');
  const url=new URL(cfg.tracking_private_url);
  if(url.origin!=='https://journal-msfs-suivi-prive.bushypapaya16.chatgpt.site'||url.pathname!=='/'||url.username||url.password||url.search||url.hash)throw Error('configuration');
  url.searchParams.set('live','1');
  if(window.MSFSFlightMap?.context()?.flight)url.searchParams.set('ofp','1');
  for(const [name,id] of [['dep','simbrief-departure'],['arr','simbrief-arrival']]){const code=$(id)?.value?.trim().toUpperCase();if(/^[A-Z0-9]{4}$/.test(code||''))url.searchParams.set(name,code)}
  url.hash='meteo';location.assign(url.href);throw Error('redirecting');
 }
 const url=new URL(cfg.tracking_endpoint);
 if(url.protocol!=='https:'||!/^journal-msfs-atis\.[a-z0-9-]+\.workers\.dev$/i.test(url.hostname)||url.pathname!=='/tracking'||url.username||url.password||url.search||url.hash||url.port)throw Error('configuration');
 return url.href;
}
function status(text,kind='waiting'){const el=$('si-tracking-status');if(el){el.textContent=text;el.dataset.state=kind}}
function switchUI(){const a=$('si-tracking-toggle'),b=$('si-tracking-follow'),panel=$('si-tracking-panel');if(!a||!b)return;a.setAttribute('aria-pressed',String(state.enabled));a.textContent=state.enabled?'■ Arrêter le suivi':'✈ Suivi avion SI';b.hidden=!state.enabled;b.setAttribute('aria-pressed',String(state.follow));b.textContent=state.follow?'◎ Suivi centré':'◎ Centrer';panel.classList.toggle('is-tracking',state.enabled)}
function displayFlight(f,stale=false){
 const el=$('si-tracking-data');if(!el)return;el.hidden=!f;
 if(!f){el.textContent='';return}
 el.replaceChildren();
 const add=(label,value)=>{const s=document.createElement('span'),b=document.createElement('b');b.textContent=value;s.append(b,document.createTextNode(' '+label));el.append(s)};
 const title=document.createElement('strong');title.textContent=[f.callsign,f.aircraft].filter(Boolean).join(' · ')||'Mon avion';el.append(title);
 add('alt.',format(f.altitude_ft,' ft'));add('IAS',format(f.airspeed_kt,' kt'));add('cap',isNum(f.heading)?String(Math.round(f.heading)%360).padStart(3,'0')+'°':'—');
 if(isNum(f.minutes_to_tod))add('TOD',format(f.minutes_to_tod,' min'));
 const detail=document.createElement('small');detail.textContent=[f.origin&&f.destination?f.origin+' → '+f.destination:'',f.progress!=null?Math.round(f.progress*100)+' % du trajet OFP (estim.)':'',stale?'Dernière position connue':'Reçue à '+new Date(f.received_at).toLocaleTimeString('fr-FR')].filter(Boolean).join(' · ');el.append(detail);
}
function emit(f,stale=false){
 const progress=f?window.MSFSFlightEFB?.trackingPosition?.(f?{...f,stale}:null)??null:null;
 if(f)f.progress=progress;window.MSFSFlightMap?.trackingPosition?.(f,state.trace,state.follow&&!stale,stale);
 displayFlight(f,stale);
}
function clearFlight(){state.flight=null;state.trace=[];state.last=null;emit(null)}
function acceptFlight(f){
 if(!f||!/^\d+$/.test(String(f.flight_id))||!isNum(f.lat)||!isNum(f.lon)||Math.abs(f.lat)>90||Math.abs(f.lon)>180||!Number.isFinite(Date.parse(f.received_at)))throw Error('invalid');
 if(state.flight?.flight_id!==f.flight_id){state.trace=[];state.last=null}
 const last=state.trace.at(-1),lon=last?Number(f.lon)+360*Math.round((last[1]-Number(f.lon))/360):Number(f.lon);
 if(!last||Math.abs(last[0]-f.lat)>0.00001||Math.abs(last[1]-lon)>0.00001){state.trace.push([Number(f.lat),lon]);if(state.trace.length>3600)state.trace.shift()}
 state.flight=f;state.last=Date.now();emit(f);
}
function schedule(delay=5000){clearTimeout(state.timer);if(state.enabled&&!document.hidden)state.timer=setTimeout(poll,delay)}
async function poll(){
 if(!state.enabled||document.hidden||state.controller)return;
 const seq=state.seq,ctl=new AbortController();state.controller=ctl;const timeout=setTimeout(()=>ctl.abort(),16000);let delay=5000;
 try{
  if(!state.endpoint)state.endpoint=await endpoint();if(!state.enabled||seq!==state.seq)return;
  if(!privateMode&&!state.token){const keys=credentials();if(!keys?.api||!keys?.developer){status('Configure les clés SI pour activer le suivi.','error');$('si-tracking-setup').hidden=false;delay=0;return}state.token=await makeToken(keys)}
  const response=await fetch(state.endpoint,{headers:privateMode?{Accept:'application/json'}:{'X-Tracking-Token':state.token,Accept:'application/json'},cache:'no-store',credentials:privateMode?'same-origin':'omit',signal:ctl.signal});
  if(!state.enabled||seq!==state.seq)return;
  if(response.status===401){status(privateMode?'Connexion au Journal privé requise.':'Clés SI non reconnues par le relais.','error');$('si-tracking-setup').hidden=privateMode;state.token=null;delay=0;clearFlight();return}
  if(!response.ok)throw Error('network');
  const data=await response.json();if(!state.enabled||seq!==state.seq)return;
  if(data.status==='active'){acceptFlight(data.flight);status('● En direct · SayIntentions','live')}
  else if(data.status==='waiting'){clearFlight();status('En attente d’un vol actif sur SI…');delay=15000}
  else {if(state.flight)emit(state.flight,true);status(data.status==='rate_limited'?'Quota SI · nouvel essai dans 1 min':'Position SI indisponible · nouvel essai','error');delay=data.status==='rate_limited'?60000:15000}
 }catch(e){
  if(!state.enabled||seq!==state.seq)return;
  if(state.flight)emit(state.flight,true);
  if(e.message==='redirecting'){status('Ouverture du Journal privé…');delay=0}
  else if(e.message==='not_deployed'){status('Relais SI pas encore configuré.','error');delay=30000}
  else{status('Connexion SI indisponible · nouvel essai','error');delay=15000}
 }finally{clearTimeout(timeout);if(state.controller===ctl)state.controller=null;if(state.enabled&&seq===state.seq&&delay)schedule(delay)}
}
function start(){if(state.enabled)return;state.enabled=true;state.follow=true;state.seq++;state.endpoint=null;state.token=null;clearFlight();$('si-tracking-setup').hidden=true;switchUI();status('Recherche du vol actif…');poll()}
function stop(){state.enabled=false;state.seq++;clearTimeout(state.timer);state.controller?.abort();state.controller=null;state.token=null;clearFlight();$('si-tracking-setup').hidden=true;switchUI();status('')}
function mount(){
 if(!$('si-tracking-toggle'))return;
 $('si-tracking-toggle').onclick=()=>state.enabled?stop():start();
 $('si-tracking-follow').onclick=()=>{state.follow=true;switchUI();if(state.flight)window.MSFSFlightMap?.trackingPosition?.(state.flight,state.trace,true,false)};
 $('si-tracking-setup').onclick=()=>{if(window.MSFSFlightMap?.configureSI?.()){state.token=null;$('si-tracking-setup').hidden=true;status('Recherche du vol actif…');poll()}};
 document.addEventListener('msfs:tracking-user-pan',()=>{if(state.enabled){state.follow=false;switchUI()}});
 document.addEventListener('msfs:flight-plan-change',()=>{if(state.flight)emit(state.flight,!state.last||Date.now()-state.last>20000)});
 document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(state.timer);state.controller?.abort()}else if(state.enabled){if(!state.controller)poll();else schedule(5000)}});
 document.addEventListener('pagehide',stop);
 window.addEventListener('hashchange',()=>{if(location.hash!=='#meteo'&&state.enabled)stop()});
 switchUI();
 if(privateMode){
  const link=document.createElement('a');link.href='https://matthisfr.github.io/journal-msfs/#meteo';link.className='si-track-return';link.textContent='Retour Journal';$('si-tracking-toggle').parentNode.append(link);
  const params=new URLSearchParams(location.search);if(params.get('live')==='1'){
   if(location.hash!=='#meteo')location.hash='meteo';
   if(params.get('ofp')==='1')Promise.resolve(window.MSFSFlightMap?.loadLatest?.()).catch(()=>{});
   else for(const [name,field] of [['dep','departure'],['arr','arrival']]){const code=params.get(name);if(/^[A-Z0-9]{4}$/.test(code||''))window.MSFSFlightMap?.setAirport?.(field,code)}
   start();
  }
 }
}
document.addEventListener('DOMContentLoaded',mount);
})();
