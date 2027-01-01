"""Publish only the flight-planning fields of the latest public SimBrief OFP."""
import datetime as dt
import json
import pathlib
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "simbrief_last.json"
URL = "https://www.simbrief.com/api/xml.fetcher.php?" + urllib.parse.urlencode({"username": "Matthis", "json": "v2"})

def number(v):
    try:
        n=float(v)
        return n if __import__('math').isfinite(n) else None
    except (ValueError,TypeError): return None

def records(value):
    if isinstance(value,list): return [v for v in value if isinstance(v,dict)]
    if isinstance(value,dict): return [value]
    return []

def airport(d):
    return {'icao':d.get('icao_code'),'name':d.get('name'),
            'lat':number(d.get('pos_lat')),'lon':number(d.get('pos_long')),
            'elevation_ft':number(d.get('elevation')),
            'transition_altitude_ft':number(d.get('trans_alt')),
            'transition_level_ft':number(d.get('trans_level')),
            'plan_rwy':d.get('plan_rwy'),
            'metar':d.get('metar'),'metar_time':d.get('metar_time'),
            'taf':d.get('taf'),'taf_time':d.get('taf_time')}

def route_points(data):
    navlog=data.get('navlog') or []
    fixes=navlog.get('fix') or [] if isinstance(navlog,dict) else navlog
    points=[]
    for f in records(fixes):
        lat,lon=number(f.get('pos_lat')),number(f.get('pos_long'))
        if lat is None or lon is None or not (-90<=lat<=90 and -180<=lon<=180): continue
        p={'lat':lat,'lon':lon,'name':str(f.get('ident') or ''),
           'altitude_ft':number(f.get('altitude_feet')),'ground_height_ft':number(f.get('ground_height')),
           'wind_dir':number(f.get('wind_dir')),'wind_kt':number(f.get('wind_spd')),
           'oat_c':number(f.get('oat')),'stage':f.get('stage'),'airway':f.get('via_airway'),
           'time_total':f.get('time_total'),'leg_nm':number(f.get('distance'))}
        if not points or (lat,lon)!=(points[-1]['lat'],points[-1]['lon']): points.append(p)
    return points

def build_record(data):
    origin,dest=data.get('origin') or {},data.get('destination') or {}
    if not origin.get('icao_code') or not dest.get('icao_code'): raise ValueError('OFP without airports')
    g,ac,times,params,fuel=data.get('general') or {},data.get('aircraft') or {},data.get('times') or {},data.get('params') or {},data.get('fuel') or {}
    return {'state':'ok','username':'Matthis','retrieved_at':dt.datetime.now(dt.timezone.utc).isoformat(),
      'origin':airport(origin),'destination':airport(dest),
      'alternates':[airport(a) for a in records(data.get('alternate')) if a.get('icao_code')],
      'flight_number':g.get('flight_number') or g.get('callsign'),'airline':g.get('icao_airline'),
      'aircraft':ac.get('icaocode') or ac.get('name'),'route':g.get('route'),'altitude':g.get('initial_altitude'),
      'route_distance_nm':number(g.get('route_distance')),'gc_distance_nm':number(g.get('gc_distance')),
      'sid':g.get('sid_ident'),'star':g.get('star_ident'),'airac':params.get('airac'),
      'fuel':{'units':params.get('units'),'ramp':number(fuel.get('plan_ramp')),'takeoff':number(fuel.get('plan_takeoff')),'landing':number(fuel.get('plan_landing'))},
      'enroute_time':times.get('est_time_enroute'),'block_time':times.get('est_block') or times.get('sched_block'),
      'scheduled_departure':times.get('sched_out') or times.get('sched_off'),'scheduled_arrival':times.get('sched_in') or times.get('sched_on'),
      'estimated_departure':times.get('est_off'),'estimated_arrival':times.get('est_on'),
      'generated_at':params.get('time_generated'),'route_points':route_points(data)}

def run():
    try:
        req=urllib.request.Request(URL,headers={'User-Agent':'JournalMSFS/1.0','Accept':'application/json'})
        with urllib.request.urlopen(req,timeout=18) as response: data=json.load(response)
        record=build_record(data)
        tmp=OUT.with_suffix('.tmp')
        tmp.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        tmp.replace(OUT)
        print('SimBrief OFP captured:',record['origin']['icao'],record['destination']['icao'])
    except Exception as exc:
        print('SimBrief unavailable:',type(exc).__name__,str(exc)[:180])
        if not OUT.exists(): OUT.write_text(json.dumps({'state':'unavailable','username':'Matthis'})+'\n',encoding='utf-8')

if __name__=='__main__': run()
