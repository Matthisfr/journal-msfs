#!/usr/bin/env python3
"""Read airport-level ATIS and runway metadata; never publish credentials or pilot telemetry."""
from __future__ import annotations
import argparse, datetime as dt, json, os, pathlib, re, sys, time, urllib.error, urllib.parse, urllib.request

ROOT=pathlib.Path(__file__).resolve().parents[1]
PUBLIC=ROOT/'public'
URL='https://apipri.sayintentions.ai/sapi/getWX'
AIRPORT=re.compile(r'^[A-Z0-9]{4}$')
RUNWAY=re.compile(r'^(?:RWY\s*)?(\d{1,2})([LRC]?)$')
BATCH=25

def normalize_runway(value):
    match=RUNWAY.fullmatch(str(value or '').strip().upper())
    if not match or not 1<=int(match.group(1))<=36: return None
    return f'{int(match.group(1)):02d}{match.group(2)}'

def extract_active(value):
    if isinstance(value,str):
        values=re.split(r'\s*(?:[,;/]|\band\b|\bet\b)\s*',value,flags=re.I)
    elif isinstance(value,list):
        values=value
    else:
        values=[]
    # Only the explicit active_runway field is accepted; never infer from wind/ATIS.
    return list(dict.fromkeys(r for v in values if (r:=normalize_runway(v))))

# Match only explicitly labelled arrival/departure runway designators.
# ATIS may be plain aviation text or a speech rendering of the same bulletin.
DIGITS={'ZERO':'0','OH':'0','ONE':'1','TWO':'2','THREE':'3','TREE':'3','FOUR':'4','FIFE':'5','FIVE':'5','SIX':'6','SEVEN':'7','EIGHT':'8','NINE':'9','NINER':'9'}
WORDNUM=r'(?:'+ '|'.join(DIGITS)+r')'
DESIGNATOR=r'(?:[0-9]{1,2}|'+WORDNUM+r'(?:\s+'+WORDNUM+r')?)(?:\s*(?:LEFT|RIGHT|CENTRE|CENTER|[LRC]))?(?![A-Z0-9])'
DESIGNATORS=DESIGNATOR+r'(?:\s*(?:,\s*(?:AND\s+)?|/|\bAND\b|&)\s*'+DESIGNATOR+r')*'
RWY=r'(?:RUNWAYS?|RWYS?)'
ARR=r'(?:ARRIV(?:ALS?|ING)|ARVG|ARRS?|LAND(?:INGS?|ING)?)'
DEP=r'(?:DEPART(?:URES?|ING)|DPTG|DEPS?|TAKE[ -]?OFFS?)'
JOIN=r'(?:\s*(?:AND|/)\s*)'
ROLE=r'(?:'+ARR+JOIN+DEP+'|'+DEP+JOIN+ARR+'|'+ARR+'|'+DEP+')'
def text_runways(value):
    out=[]
    for match in re.finditer(DESIGNATOR,value):
        token=match.group().strip()
        for word,digit in DIGITS.items():
            token=re.sub(r'\b'+word+r'\b',digit,token)
        for word,letter in [('LEFT','L'),('RIGHT','R'),('CENTRE','C'),('CENTER','C')]:
            token=re.sub(r'\b'+word+r'\b',letter,token)
        r=normalize_runway(re.sub(r'\s+','',token))
        if r and r not in out: out.append(r)
    return out

def extract_roles(atis):
    roles={'arrival':[], 'departure':[]}
    if not atis: return roles
    # Keep clause context: no role inferred from a generic active runway, approach
    # type, wind, taxiway numbers or an explicitly closed/unavailable runway.
    text=atis.upper().replace('–','-').replace('—','-')
    patterns=[
        rf'(?P<role>{ROLE})(?:\s+AIRCRAFT)?\s*(?:(?:ARE|IS|USE|USING|ON)\s+)*{RWY}\s*(?:(?:IS|ARE|IN USE)\s*)?[:=]?\s*(?P<rwys>{DESIGNATORS})',
        rf'{RWY}\s*[:=]?\s*(?P<rwys>{DESIGNATORS})\s*(?:FOR|IN USE FOR|USED FOR|AVAILABLE FOR)\s+(?P<role>{ROLE})',
        rf'(?:^|[;,])\s*(?P<role>{ROLE})\s*[:=]\s*(?:{RWY}\s+)?(?P<rwys>{DESIGNATORS})',
    ]
    for clause in re.split(r'[.;\n]+',text):
        if re.search(r'\b(?:CLOSED|CLSD|UNAVAILABLE|NOT IN USE|NOT AVAILABLE|EXPECT|EXPECTED|PLANNED|NOTAM)\b',clause): continue
        for pattern in patterns:
            for m in re.finditer(pattern,clause):
                role=m.group('role')
                for target,word in [('arrival',ARR),('departure',DEP)]:
                    if re.search(word,role):
                        for runway in text_runways(m.group('rwys')):
                            if runway not in roles[target]: roles[target].append(runway)
    return roles

def clean_atis(value, secrets):
    if not isinstance(value,str): return ''
    value=value.strip()
    # Do not publish arbitrary response objects, credentials or URLs.
    if not value or len(value)>6000 or any(s and s in value for s in secrets) or re.search(r'https?://|\b(?:api[_ -]?key|developer[_ -]?key|authorization)\s*[:=]',value,re.I): return ''
    return ''.join(c for c in value if c in '\n\r\t' or ord(c)>=32)

def airport_metadata(item, secrets):
    atis=clean_atis(item.get('atis'),secrets)
    cpdlc=clean_atis(item.get('atis_cpdlc'),secrets)
    # Analyse exactly the bulletin displayed, so each role can be verified.
    bulletin=cpdlc or atis
    return {'active':extract_active(item.get('active_runway')),**extract_roles(bulletin),'atis':bulletin}

def request_batch(codes,api_key,developer_key):
    params=urllib.parse.urlencode({'api_key':api_key,'icao':','.join(codes)})
    req=urllib.request.Request(URL+'?'+params,headers={'X-Developer-Key':developer_key,'Accept':'application/json','User-Agent':'Journal-MSFS/1.0'})
    try:
        # Never output req, its URL, the response body, or raw exception messages.
        with urllib.request.urlopen(req,timeout=45) as response:
            payload=json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'SayIntentions HTTP {error.code}; cache préservé.') from None
    except (urllib.error.URLError,TimeoutError,ValueError,OSError):
        raise RuntimeError('SayIntentions indisponible ou réponse illisible; cache préservé.') from None
    if not isinstance(payload,dict) or payload.get('error') or not isinstance(payload.get('airports'),list):
        raise RuntimeError('Réponse SayIntentions inattendue; cache préservé.')
    return payload['airports']

def collect(codes,api_key,developer_key,requester=request_batch,now=None,delay=2.0):
    result={}
    for offset in range(0,len(codes),BATCH):
        batch=codes[offset:offset+BATCH]
        records=requester(batch,api_key,developer_key)
        stamp=(now or dt.datetime.now(dt.timezone.utc)).isoformat()
        found={}
        for item in records:
            if not isinstance(item,dict): continue
            code=str(item.get('airport') or '').strip().upper()
            if code in batch: found[code]=airport_metadata(item,(api_key,developer_key))
        for code in batch:
            result[code]={**found.get(code,{'active':[],'arrival':[],'departure':[],'atis':''}),'checked_at':stamp,'state':'ok' if code in found else 'unavailable'}
        if offset+BATCH<len(codes): time.sleep(delay)
    return result

def priority_codes(known, plan):
    """Nice et les terrains du dernier plan de vol publié, sans inventer d'ICAO."""
    plan=plan if isinstance(plan,dict) and plan.get('state')=='ok' else {}
    codes=[]
    for key in ('origin','destination','alternate'):
        field=plan.get(key)
        if isinstance(field,dict):
            codes.append(str(field.get('icao') or '').strip().upper())
    codes.append('LFMN')
    return list(dict.fromkeys(c for c in codes if AIRPORT.fullmatch(c) and c in known))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--airports',default='ALL')
    args=parser.parse_args()
    api_key=os.environ.get('SAYINTENTIONS_API_KEY','').strip()
    developer_key=os.environ.get('SAYINTENTIONS_DEVELOPER_KEY','').strip()
    if not api_key or not developer_key:
        print('SayIntentions : secrets absents. Aucune requête, cache conservé.')
        return 0
    known=set(json.loads((PUBLIC/'airport_coordinates.json').read_text(encoding='utf-8')))
    mode=args.airports.strip().upper()
    all_codes=mode in ('','ALL')
    if mode=='PRIORITY':
        try:
            plan=json.loads((PUBLIC/'simbrief_last.json').read_text(encoding='utf-8'))
        except (OSError,ValueError):
            plan={}
        codes=priority_codes(known,plan)
        if not codes:
            print('SayIntentions : aucun aéroport prioritaire du Journal.')
            return 0
    else:
        codes=sorted(c for c in known if AIRPORT.fullmatch(c)) if all_codes else list(dict.fromkeys(c.strip().upper() for c in args.airports.split(',') if c.strip()))
    if not codes or any(not AIRPORT.fullmatch(c) or c not in known for c in codes):
        print('Code ICAO invalide ou absent du Journal.',file=sys.stderr)
        return 2
    output=PUBLIC/'runway_activity.json'
    try:
        previous=json.loads(output.read_text(encoding='utf-8')).get('airports',{})
    except (OSError,ValueError,TypeError):
        previous={}
    try:
        updated=collect(codes,api_key,developer_key)
    except RuntimeError as err:
        print(str(err),file=sys.stderr)
        return 1
    # Freshly checked stations supersede their previous cache, even when no active runway.
    merged={c:v for c,v in previous.items() if c in known and c not in updated} if not all_codes and isinstance(previous,dict) else {}
    merged.update(updated)
    data={'source':'SayIntentions','checked_at':dt.datetime.now(dt.timezone.utc).isoformat(),'airports':merged}
    tmp=output.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
    tmp.replace(output)
    print(f'SayIntentions : {len(updated)} aéroports vérifiés, {sum(bool(v["active"]) for v in updated.values())} avec piste active, {sum(bool(v["atis"]) for v in updated.values())} avec ATIS, {sum(bool(v["arrival"] or v["departure"]) for v in updated.values())} avec rôle explicite.')
    return 0
if __name__=='__main__': raise SystemExit(main())
