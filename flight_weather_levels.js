/* Open-Meteo pressure-level interpolation for simulation briefing.
 * Height: geopotential metres above MSL, not fixed ISA heights.
 * Wind: interpolate east/north components, never compass degrees.
 * No inferred icing or turbulence diagnosis.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MSFSFlightWeatherLevels=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const LEVELS=[1000,975,950,925,900,850,800,700,600,500,400,300,250,200,150];
 const FIELDS=['temperature','relative_humidity','cloud_cover','wind_speed','wind_direction','geopotential_height'];
 const SURFACE=['temperature_2m','relative_humidity_2m','wind_speed_10m','wind_direction_10m','cloud_cover','cloud_cover_low','precipitation','weather_code','snowfall'];
 const variables=[...SURFACE,...LEVELS.flatMap(p=>FIELDS.map(f=>f+'_'+p+'hPa'))];
 const n=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const mix=(a,b,f)=>f<=0?a:f>=1?b:a==null||b==null?null:a+(b-a)*f;
 const windXY=(speed,dir)=>{speed=n(speed);dir=n(dir);if(speed===null||speed<0)return null;if(speed===0)return {u:0,v:0};if(dir===null)return null;const a=dir*Math.PI/180;return {u:-speed*Math.sin(a),v:-speed*Math.cos(a)}};
 const windBack=(u,v)=>{if(u==null||v==null)return {wind:null,direction:null};const speed=Math.hypot(u,v);return {wind:speed<.05?0:speed,direction:speed<.05?null:(Math.atan2(-u,-v)*180/Math.PI+360)%360}};
 function timeBracket(time,t){
  const times=(time||[]).map(s=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'Z'));
  if(!times.length||t<times[0]||t>times.at(-1))return null;
  let hi=times.findIndex(x=>x>=t);if(hi<0)return null;if(times[hi]===t||hi===0)return {a:hi,b:hi,f:0,nearest:hi};
  const a=hi-1,f=(t-times[a])/(times[hi]-times[a]);return {a,b:hi,f,nearest:f<.5?a:hi};
 }
 function temporal(h,br,k){return mix(n(h[k]?.[br.a]),n(h[k]?.[br.b]),br.f)}
 function temporalWind(h,br,speed,dir){
  const a=windXY(h[speed]?.[br.a],h[dir]?.[br.a]),b=windXY(h[speed]?.[br.b],h[dir]?.[br.b]);
  return {u:mix(a?.u??null,b?.u??null,br.f),v:mix(a?.v??null,b?.v??null,br.f)};
 }
 function fieldsBetween(a,b,f){
  return {temp:mix(a.temp,b.temp,f),humidity:mix(a.humidity,b.humidity,f),cloud:mix(a.cloud,b.cloud,f),u:mix(a.u,b.u,f),v:mix(a.v,b.v,f)};
 }
 function sample(row,t,altFt,estimated=false){
  const h=row?.hourly,br=h&&timeBracket(h.time,t);if(!br)return null;
  const terrain=n(row.elevation),target=n(altFt)==null?null:Number(altFt)*.3048;
  const surface={temp:temporal(h,br,'temperature_2m'),humidity:temporal(h,br,'relative_humidity_2m'),cloud:temporal(h,br,'cloud_cover'),...temporalWind(h,br,'wind_speed_10m','wind_direction_10m')};
  const ground={precip:n(h.precipitation?.[br.nearest]),snow:n(h.snowfall?.[br.nearest])>0,wxCode:n(h.weather_code?.[br.nearest]),surfaceTime:h.time[br.nearest]};
  let data,method,levelLabel,cloudSource;
  if(estimated||target===null){
   data=surface;method='surface';levelLabel='Surface · vent 10 m, température/humidité 2 m';cloudSource='Couverture nuageuse totale (surface)';
  }else if(terrain!==null&&target<=terrain+20){
   data={...surface,cloud:temporal(h,br,'cloud_cover_low')};method='ground';levelLabel='Proche du sol · vent 10 m, température/humidité 2 m';cloudSource='Couverture de la couche basse (pas un niveau précis)';
  }else{
   const levels=LEVELS.map(p=>({p,z:temporal(h,br,'geopotential_height_'+p+'hPa'),temp:temporal(h,br,'temperature_'+p+'hPa'),humidity:temporal(h,br,'relative_humidity_'+p+'hPa'),cloud:temporal(h,br,'cloud_cover_'+p+'hPa'),...temporalWind(h,br,'wind_speed_'+p+'hPa','wind_direction_'+p+'hPa')})).filter(v=>v.z!==null&&(terrain===null||v.z>=terrain)&&[v.temp,v.humidity,v.cloud,v.u,v.v].some(x=>x!==null)).sort((a,b)=>a.z-b.z);
   if(terrain!==null&&levels.length&&levels[0].z>terrain+10)levels.unshift({p:null,z:terrain+10,...surface,cloud:null});
   let high=levels.findIndex(r=>r.z>=target);
   if(high===0&&Math.abs(levels[0].z-target)<1){data=levels[0];method=levels[0].p?'level':'ground';levelLabel=levels[0].p?levels[0].p+' hPa':'Proche du sol';cloudSource=levels[0].p?'Couverture au niveau de pression':'Couverture non disponible à cette hauteur';}
   else if(high>0){
    const lo=levels[high-1],hi=levels[high],f=clamp((target-lo.z)/Math.max(1,hi.z-lo.z),0,1);
    data=fieldsBetween(lo,hi,f);
    method='level';levelLabel=(lo.p?lo.p+' hPa':'Surface')+' – '+hi.p+' hPa · interpolé';
    cloudSource=data.cloud==null?'Couverture à cette altitude indisponible':'Couverture interpolée au niveau prévu';
   }else{
    data={temp:null,humidity:null,cloud:null,u:null,v:null};method='unavailable';levelLabel='Données en altitude indisponibles';cloudSource='Couverture à cette altitude indisponible';
   }
  }
  const humidity=data.humidity==null?null:clamp(data.humidity,0,100),cloud=data.cloud==null?null:clamp(data.cloud,0,100),wind=windBack(data.u,data.v),temp=data.temp??null;
  // Screening only: no supercooled-liquid-water field, no hazard diagnosis.
  const coldHumid=method==='level'&&temp!==null&&temp>=-20&&temp<=0&&humidity!==null&&humidity>=85&&cloud!==null&&cloud>=40;
  return {temp,humidity,cloud,...wind,...ground,method,levelLabel,cloudSource,coldHumid,weatherTime:new Date(t).toISOString(),modelElevation:terrain};
 }
 function dateRange(start,end){const day=t=>new Date(t).toISOString().slice(0,10);return {start_date:day(start-3600000),end_date:day(end+3600000)}}
 return {LEVELS,variables,sample,windXY,windBack,timeBracket,dateRange};
});
