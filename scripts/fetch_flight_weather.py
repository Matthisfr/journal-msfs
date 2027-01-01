"""Publish real NOAA TAF and retain previously collected local METAR reports."""
import argparse, datetime as dt, gzip, json, pathlib, urllib.request, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]/'public'
def read(path, default):
    try: return json.loads(path.read_text())
    except (OSError,ValueError): return default
def collect(root=ROOT, local=None):
    target=root/'flight_weather.json'
    old=read(target,{})
    coords=read(root/'airport_coordinates.json',{})
    weather=read(root/'weather_all.json',{})
    history=old.get('history',{})
    for report in weather.get('stations',[]):
        code=report.get('icao')
        if not code or not report.get('raw') or not report.get('observed_at'): continue
        row={k:report[k] for k in ('raw','observed_at')}
        rows={r['observed_at']:r for r in history.get(code,[])}
        rows[row['observed_at']]=row
        history[code]=sorted(rows.values(),key=lambda x:x['observed_at'],reverse=True)[:5]
    tafs=old.get('tafs',{})
    checked=old.get('checked_at')
    try:
        raw=pathlib.Path(local).read_bytes() if local else urllib.request.urlopen(urllib.request.Request('https://aviationweather.gov/data/cache/tafs.cache.xml.gz',headers={'User-Agent':'Journal-MSFS/1.0'}),timeout=45).read()
        tree=ET.fromstring(gzip.decompress(raw))
        result={}
        for node in tree.findall('.//TAF'):
            code=node.findtext('station_id')
            if not code or len(code)!=4: continue
            seg=[]
            for f in node.findall('forecast'):
                row={k:f.findtext(v) for k,v in {'from':'fcst_time_from','to':'fcst_time_to','change':'change_indicator','becoming':'time_becoming','wind_dir':'wind_dir_degrees','wind_kt':'wind_speed_kt','gust_kt':'wind_gust_kt','visibility_sm':'visibility_statute_mi','wx':'wx_string'}.items() if f.findtext(v) is not None}
                row['clouds']=[{'cover':c.get('sky_cover'),'base_ft':c.get('cloud_base_ft_agl')} for c in f.findall('sky_condition')]
                seg.append(row)
            result[code]={'raw':node.findtext('raw_text'),'issued':node.findtext('issue_time'),'from':node.findtext('valid_time_from'),'to':node.findtext('valid_time_to'),'segments':seg}
        if not result: raise ValueError('TAF empty')
        tafs={code:value for code,value in result.items() if code in coords}
        def epoch(value):
            if not value: return None
            try: return int(dt.datetime.fromisoformat(value.replace('Z','+00:00')).timestamp())
            except ValueError: return None
        def pack(value):
            return [value['raw'],epoch(value['issued']),epoch(value['from']),epoch(value['to']),[
                [epoch(s.get('from')),epoch(s.get('to')),s.get('change'),epoch(s.get('becoming')),
                 *[s.get(k) for k in ('wind_dir','wind_kt','gust_kt','visibility_sm','wx')],
                 [[c.get('cover'),c.get('base_ft')] for c in s['clouds']]] for s in value['segments']]]
        for suffix, test in [('a-m',lambda c:c[0]<='M'),('n-z',lambda c:c[0]>'M')]:
            path=root/f'taf_world_{suffix}.json'
            tmp=path.with_suffix('.tmp')
            tmp.write_text(json.dumps({code:pack(v) for code,v in result.items() if test(code)},ensure_ascii=True,separators=(',',':')))
            tmp.replace(path)
        checked=dt.datetime.now(dt.timezone.utc).isoformat()
    except Exception as exc: print('TAF not refreshed, previous data retained:',exc)
    data={'checked_at':checked,'tafs':tafs,'history':history}
    tmp=target.with_suffix('.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')));tmp.replace(target)
    print(f'{len(tafs)} TAF / {len(history)} METAR stations')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--local-taf');a=p.parse_args();collect(local=a.local_taf)

