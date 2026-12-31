#!/usr/bin/env python3
"""Build a compact runway geometry index for the Journal airport inventory."""
from __future__ import annotations
import argparse, csv, datetime as dt, json, math, pathlib, urllib.request, io

ROOT=pathlib.Path(__file__).resolve().parents[1]
PUBLIC=ROOT/'public'
URL='https://ourairports.com/data/runways.csv'
def number(value):
    try:
        x=float(value)
        return x if math.isfinite(x) else None
    except (ValueError,TypeError):
        return None
def coordinate(row,prefix):
    lat=number(row.get(prefix+'_latitude_deg')); lon=number(row.get(prefix+'_longitude_deg'))
    return [round(lat,6),round(lon,6)] if lat is not None and lon is not None and -90<=lat<=90 and -180<=lon<=180 else None
def heading(row,prefix):
    x=number(row.get(prefix+'_heading_degT'))
    return round(x%360,1) if x is not None and 0<=x<=360 else None
def meters(value):
    x=number(value)
    return int(round(x*.3048)) if x is not None and x>0 else None
def make_index(rows,codes):
    result={}
    for row in rows:
        code=str(row.get('airport_ident') or '').strip().upper()
        if code not in codes: continue
        a=str(row.get('le_ident') or '').strip().upper()
        b=str(row.get('he_ident') or '').strip().upper()
        if not a and not b: continue
        length=meters(row.get('length_ft'));width=meters(row.get('width_ft'))
        if length is None: continue
        item={'a':a,'b':b,'length_m':length,'width_m':width,'surface':str(row.get('surface') or '')[:32],'closed':row.get('closed')=='1','a_pos':coordinate(row,'le'),'b_pos':coordinate(row,'he'),'a_heading':heading(row,'le'),'b_heading':heading(row,'he')}
        result.setdefault(code,[]).append(item)
    for code in result: result[code].sort(key=lambda r:(r['a'],r['b'],r['length_m']))
    return result
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--csv',type=pathlib.Path,help='Local CSV for test or offline rebuild')
    args=parser.parse_args()
    codes=set(json.loads((PUBLIC/'airport_coordinates.json').read_text(encoding='utf-8')))
    if args.csv:
        source=args.csv.read_bytes()
    else:
        with urllib.request.urlopen(urllib.request.Request(URL,headers={'User-Agent':'MSFS-Journal-Runways/1.0'}),timeout=60) as response:
            source=response.read()
    rows=csv.DictReader(io.StringIO(source.decode('utf-8-sig')))
    if not {'airport_ident','length_ft','le_ident','he_ident','le_heading_degT','he_heading_degT'}.issubset(rows.fieldnames or []):
        raise RuntimeError('Format OurAirports inattendu : index précédent conservé.')
    index=make_index(rows,codes)
    if len(index)<min(100,max(1,len(codes)//2)) or ('LFMN' in codes and len(index.get('LFMN',[]))<2):
        raise RuntimeError('Index pistes incomplet : index précédent conservé.')
    data={'source':'OurAirports','source_url':URL,'checked_at':dt.datetime.now(dt.timezone.utc).isoformat(),'airports':index}
    output=PUBLIC/'airport_runways.json'
    tmp=output.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
    tmp.replace(output)
    print(f"Pistes : {len(index)}/{len(codes)} aéroports, {sum(map(len,index.values()))} pistes, dont {sum(1 for v in index.values() for r in v if r['a_pos'] and r['b_pos'])} géométries.")
if __name__=='__main__': main()
