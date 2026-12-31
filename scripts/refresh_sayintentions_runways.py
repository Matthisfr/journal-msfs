#!/usr/bin/env python3
"""Read only airport active-runway metadata; never publish credentials or pilot telemetry."""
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

def collect(codes,api_key,developer_key,requester=request_batch,now=None,delay=.65):
    result={}
    for offset in range(0,len(codes),BATCH):
        batch=codes[offset:offset+BATCH]
        records=requester(batch,api_key,developer_key)
        stamp=(now or dt.datetime.now(dt.timezone.utc)).isoformat()
        found={}
        for item in records:
            if not isinstance(item,dict): continue
            code=str(item.get('airport') or '').strip().upper()
            if code in batch: found[code]=extract_active(item.get('active_runway'))
        for code in batch:
            result[code]={'active':found.get(code,[]),'checked_at':stamp,'state':'ok' if code in found else 'unavailable'}
        if offset+BATCH<len(codes): time.sleep(delay)
    return result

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
    all_codes=args.airports.strip().upper() in ('','ALL')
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
    print(f'SayIntentions : {len(updated)} aéroports vérifiés, {sum(bool(v["active"]) for v in updated.values())} avec piste active.')
    return 0
if __name__=='__main__': raise SystemExit(main())
