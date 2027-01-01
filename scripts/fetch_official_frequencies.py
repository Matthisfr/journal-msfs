"""Public aviation frequency snapshots for simulation, with per-airport source.
Never replace the last valid source snapshot with an empty/partial failure.
"""
import argparse, csv, datetime as dt, io, json, pathlib, re, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from lxml import html

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'airport_frequencies_official.json'
ANCHOR = dt.date(2026, 12, 24)
FAA = 'https://nfdc.faa.gov/webContent/28DaySub/extra/'
SIA = 'https://www.sia.aviation-civile.gouv.fr/media/dvd/'
OA = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv'
ROLES = ('ATIS','DEL','GND','TWR','DEP','APP','CTAF','UNIC','AFIS','AWOS','ASOS')
MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()
def cycle(today=None):
    today = today or dt.datetime.now(dt.timezone.utc).date()
    return ANCHOR + dt.timedelta(days=((today-ANCHOR).days//28)*28)
def token(d): return f'{d.day:02d}_{MONTHS[d.month-1].title()}_{d.year}'
def fetch(url, timeout=30):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Journal-MSFS/1.0 (public aviation data; simulation)'}),timeout=timeout) as r:
        return r.read()
def csv_rows(data):
    return csv.DictReader(io.StringIO(data.decode('utf-8-sig',errors='replace')))
def zipped_rows(data,name):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return list(csv_rows(z.read(name)))
def frequency(value):
    try:
        v=float(value)
        if 118 <= v <= 136.975: return f'{v:.3f}'
    except (ValueError,TypeError): pass
def dedup(rows):
    by={}
    for role,mhz,label in rows:
        key=(role,mhz)
        if key not in by or (label and not by[key]): by[key]=label
    return [[a,b,c] if c else [a,b] for (a,b),c in sorted(by.items(),key=lambda x:(ROLES.index(x[0][0]),float(x[0][1])))]
def faa_roles(use):
    u=use.strip().upper()
    roles=[]
    if u in ('ATIS','D-ATIS'): roles.append('ATIS')
    if re.search(r'(^| )CD(?:/[PS])?(?: |$)',u): roles.append('DEL')
    if re.search(r'(^| )GND(?:/[PS])?(?: |$)',u): roles.append('GND')
    if re.search(r'(^| )LCL(?:/[PS])?(?: |$)',u): roles.append('TWR')
    if re.search(r'(^| )APCH(?:/[PS])?(?: |$)',u): roles.append('APP')
    if re.search(r'(^| )DEP(?:/[PS])?(?: |$)',u): roles.append('DEP')
    if u=='CTAF': roles.append('CTAF')
    if u=='UNICOM': roles.append('UNIC')
    return roles
def faa_import(date,apt,frq):
    # Join airport local IDs AND state; do not infer ICAO by prefix.
    codes={}
    for r in zipped_rows(apt,'APT_BASE.csv'):
        if r['EFF_DATE'] != date.strftime('%Y/%m/%d'): raise ValueError('FAA APT cycle mismatch')
        code=r['ICAO_ID'].strip().upper()
        if re.fullmatch('[A-Z]{4}',code): codes[(r['ARPT_ID'].strip(),r['STATE_CODE'].strip())]=code
    records={}
    for r in zipped_rows(frq,'FRQ.csv'):
        if r['EFF_DATE'] != date.strftime('%Y/%m/%d'): raise ValueError('FAA FRQ cycle mismatch')
        code=codes.get((r['SERVICED_FACILITY'].strip(),r['SERVICED_STATE'].strip()))
        mhz=frequency(r['FREQ'])
        if not code or not mhz: continue
        for role in faa_roles(r['FREQ_USE']):
            label='D-ATIS' if r['FREQ_USE']=='D-ATIS' else ('Secours' if r['FREQ_USE'].endswith('/S') and role in ('TWR','DEL','GND') else '')
            records.setdefault(code,[]).append((role,mhz,label))
    if len(records)<1000 or not all(k in records for k in ('KAUS','KSEA','KJFK','KLAX')): raise ValueError('FAA coverage incomplete')
    return {k:{'source':'FAA','cycle':date.isoformat(),'rows':dedup(v)} for k,v in records.items()}
def sia_role(service,call,remark):
    s=service.strip().upper(); c=call.upper(); r=remark.upper()
    if s in ('ATIS','D-ATIS'): return 'ATIS'
    if 'DELIVERY' in c or 'PREVOL' in c or 'PRÉVOL' in c or s in ('DEL','CLD'): return 'DEL'
    if re.search(r'\b(GROUND|SOL)\b',c) or s=='GND': return 'GND'
    if s in ('DEP','DEPARTURE') or (s=='APP' and (re.search(r'\b(DÉPART|DEPARTURE|DEPART|DEP)\b',r) and not re.search(r'\b(ARRIVÉE|ARRIVAL|ARR|APPROACH)\b',r))): return 'DEP'
    if s in ('APP','APPROACH'): return 'APP'
    if s=='TWR' and not re.search(r'\b(APRON|TRAFIC)\b',c): return 'TWR'
    if s=='AFIS': return 'AFIS'
    return None
def sia_parse(code,data):
    tree=html.fromstring(data)
    for el in tree.xpath('//del|//strike|//s|//*[contains(concat(" ",normalize-space(@class)," ")," Deleted ")]'):
        el.drop_tree()
    sections=tree.xpath('//*[@id=$id]',id=code+'-AD-2.18')
    if not sections: return []
    result=[]
    prev={}
    for tr in sections[0].xpath('.//table[1]//tr'):
        cells=tr.xpath('./td')
        if not cells: continue
        # Resolve rowspans, preserving actual column identities.
        values=[]; col=0; carry={}
        def take_pending():
            nonlocal col
            while col in prev:
                val,left=prev[col]; values.append(val)
                if left>1: carry[col]=(val,left-1)
                col+=1
        for cell in cells:
            take_pending()
            val=' '.join(cell.text_content().split())
            for _ in range(int(cell.get('colspan','1'))):
                values.append(val)
                if int(cell.get('rowspan','1'))>1: carry[col]=(val,int(cell.get('rowspan'))-1)
                col+=1
        take_pending(); prev=carry
        if len(values)<5: continue
        service,call,freq,hours,remark=values[:5]
        role=sia_role(service,call,remark)
        if not role: continue
        for raw in re.findall(r'(?<!\d)(1[123]\d\.\d{1,3})(?!\d)',freq):
            mhz=frequency(raw)
            if not mhz: continue
            label=''
            if role=='ATIS':
                lang=set(re.findall(r'\((FR|EN)\)',remark.upper()))
                if len(lang)==1: label=next(iter(lang))
                else:
                    lang=set(re.findall(r'\((FR|EN)\)',call.upper()))
                    if len(lang)==1: label=next(iter(lang))
            if re.search(r'supplétive|auxiliary',remark,re.I): label='Suppl.'
            elif role in ('APP','DEP'):
                if re.search(r'arrivée Est|East sector',remark,re.I): label='Est'
                elif re.search(r'arrivée Ouest|West sector',remark,re.I): label='Ouest'
            result.append((role,mhz,label))
    return dedup(result)
def sia_url(code,date):
    return SIA+f'eAIP_{token(date).upper()}/FRANCE/AIRAC-{date.isoformat()}/html/eAIP/FR-AD-2.{code}-fr-FR.html'
def sia_import(date,old,airport_csv):
    codes={r['ident'] for r in csv_rows(airport_csv) if r['iso_country']=='FR' and r['type'] in ('large_airport','medium_airport') and re.fullmatch('LF[A-Z]{2}',r['ident'])}
    for path in (ROOT/'public/airports.json',ROOT/'data/airports.json'):
        if path.exists():
            try: codes.update(r['icao'] for r in json.loads(path.read_text()) if re.fullmatch('LF[A-Z]{2}',r.get('icao','')))
            except (ValueError,TypeError): pass
    def load(code):
        try:
            url=sia_url(code,date); rows=sia_parse(code,fetch(url,20))
            if rows: return code,{'source':'SIA','cycle':date.isoformat(),'rows':rows}
        except Exception as e: print(f'SIA {code}: {type(e).__name__}')
        return code,None
    with ThreadPoolExecutor(max_workers=5) as pool:
        results=dict(pool.map(load,sorted(codes)))
    valid={k:v for k,v in results.items() if v}
    if len(valid)<30 or not all(k in valid for k in ('LFMN','LFPO','LFPG')): raise ValueError(f'SIA coverage insufficient: {len(valid)}')
    # Preserve previously verified airports missing from the new cycle; their older cycle remains visible.
    return {**old,**valid}
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--local-dir',type=pathlib.Path)
    parser.add_argument('--source',choices=['all','FAA','SIA'],default='all')
    args=parser.parse_args()
    date=cycle()
    try: old=json.loads(OUT.read_text())['airports']
    except (OSError,ValueError,KeyError): old={}
    merged=dict(old)
    for source in ('FAA','SIA'):
        if args.source not in ('all',source): continue
        prev={k:v for k,v in old.items() if v.get('source')==source}
        if len(prev)>30 and all(v.get('cycle')==date.isoformat() for v in prev.values()): print(source,'already on current cycle'); continue
        try:
            if source=='FAA':
                def archive(name):
                    return (args.local_dir/(name+'.zip')).read_bytes() if args.local_dir else fetch(FAA+token(date)+'_'+name+'_CSV.zip',90)
                new=faa_import(date,archive('APT'),archive('FRQ'))
                # A complete, cycle-validated FAA snapshot replaces FAA only.
                merged={k:v for k,v in merged.items() if v.get('source')!='FAA'}
            else:
                data=(args.local_dir/'airports.csv').read_bytes() if args.local_dir else fetch(OA,90)
                new=sia_import(date,prev,data)
            merged.update(new); print(source,len(new),'airports')
        except Exception as e: print(source,'kept previous data:',str(e))
    if not merged: raise SystemExit('No valid official data; refusing to publish')
    if merged==old: return
    OUT.parent.mkdir(exist_ok=True)
    tmp=OUT.with_suffix('.tmp')
    tmp.write_text(json.dumps({'airports':merged},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    tmp.replace(OUT)
if __name__=='__main__': main()
