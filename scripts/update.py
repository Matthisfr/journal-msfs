#!/usr/bin/env python3
"""Collecte gratuite : METAR/TAF récents NOAA et annonces MSFS officielles.
Aucune version de scène inventée, aucun appel à un modèle payant.
"""
from __future__ import annotations
import datetime as dt
import email.utils
import gzip
import html
import io
import math
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / 'public'
UTC = dt.timezone.utc
NOW = dt.datetime.now(UTC)
USER_AGENT = 'LeJournalMSFS/1.0 (noncommercial aviation weather dashboard)'
API = 'https://aviationweather.gov/api/data/'
OFFICIAL_RSS = 'https://forums.flightsimulator.com/c/official/news-and-announcements/141.rss'
MAX_METAR_AGE = dt.timedelta(hours=3)
NEARBY_MAX_NM = 50
GLOBAL_METAR_CACHE = 'https://aviationweather.gov/data/cache/metars.cache.xml.gz'

def iso(value):
    if not value: return None
    if isinstance(value, (int, float)): return dt.datetime.fromtimestamp(value, UTC)
    if isinstance(value, str):
        try:
            d = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
            return d if d.tzinfo else d.replace(tzinfo=UTC)
        except ValueError: return None
    return None

def get(url, timeout=25):
    req = urllib.request.Request(url, headers={
        'User-Agent': USER_AGENT,
        'Accept': 'application/json, application/rss+xml, application/xml;q=0.9, */*;q=0.8'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return b'' if r.status == 204 else r.read(3_000_000)

def chunks(items, n=45):
    for i in range(0,len(items),n): yield items[i:i+n]

def severity(m):
    """Score indicatif non utilisable pour une décision opérationnelle réelle."""
    raw = str(m.get('rawOb') or m.get('raw') or '').upper()
    wx = str(m.get('wxString') or '').upper()
    tokens = set(re.split(r'\s+', wx+' '+raw))
    def num(key):
        try: return float(m[key]) if m.get(key) is not None else None
        except (ValueError, TypeError): return None
    vis, gust, ceil = num('visib'), num('wgst'), num('ceil')
    ts = any(re.search(r'(?:\+|\-|VC)?TS(?:RA|GR|GS|SN)?',t) for t in tokens)
    sn = any(re.search(r'(?<![A-Z])(?:\+|\-)?SN(?:$|[A-Z])',t) for t in tokens)
    fg = any(re.search(r'^(?:\+|\-|VC)?(?:FG|FZFG)$',t) for t in tokens)
    ra = any(re.search(r'^(?:\+|\-|VC)?(?:RA|SHRA|DZ|FZRA)',t) for t in tokens)
    score, notes = 0, []
    if ts: score+=110; notes.append('orage')
    if sn: score+=75; notes.append('neige')
    if fg: score+=65; notes.append('brouillard')
    if vis is not None:
        if vis<1: score+=80; notes.append('visibilité < 1 SM')
        elif vis<3: score+=45; notes.append('visibilité < 3 SM')
        elif vis<5: score+=20; notes.append('visibilité < 5 SM')
    if ceil is not None:
        if ceil<500: score+=65; notes.append('plafond < 500 ft')
        elif ceil<1000: score+=45; notes.append('plafond < 1 000 ft')
        elif ceil<2000: score+=20; notes.append('plafond < 2 000 ft')
    if gust is not None:
        if gust>=35: score+=45; notes.append('rafales ≥ 35 kt')
        elif gust>=25: score+=22; notes.append('rafales ≥ 25 kt')
    if ra: score+=12; notes.append('précipitations')
    if ts: icon,phenomenon='⛈️','Orage'
    elif sn: icon,phenomenon='🌨️','Neige'
    elif fg: icon,phenomenon='🌫️','Brouillard'
    elif ra: icon,phenomenon='🌧️','Précipitations'
    elif gust is not None and gust>=25: icon,phenomenon='💨','Vent fort'
    elif re.search(r'\b(?:OVC|BKN)\d{3}',raw): icon,phenomenon='☁️','Ciel couvert'
    elif re.search(r'\b(?:SCT|FEW)\d{3}',raw): icon,phenomenon='🌤️','Éclaircies'
    elif re.search(r'\b(?:CLR|SKC|CAVOK|NSC)\b',raw): icon,phenomenon='☀️','Ciel dégagé'
    else: icon,phenomenon='☁️','Ciel non précisé'
    level='Très dégradé' if score>=110 else 'Dégradé' if score>=50 else 'À surveiller' if score>=20 else 'Faible contrainte'
    return score,', '.join(notes) if notes else phenomenon,icon,phenomenon,level

def airport_location(row):
    """Coordonnées vérifiables, en degrés décimaux."""
    try:
        lat,lon=float(row.get('lat')),float(row.get('lon'))
        if -90<=lat<=90 and -180<=lon<=180: return (lat,lon)
    except (TypeError,ValueError,AttributeError): pass
    return None

def distance_nm(a,b):
    lat1,lon1,lat2,lon2=map(math.radians,(*a,*b))
    h=math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
    return 3440.065*2*math.asin(math.sqrt(max(0,min(1,h))))

def recent_observation(value):
    observed=iso(value)
    return observed if observed and NOW-MAX_METAR_AGE<=observed<=NOW+dt.timedelta(minutes=10) else None

def parse_global_metars(xml):
    """Cache METAR XML officiel AWC : un bulletin réel récent par station."""
    reports={}
    for node in ET.fromstring(xml).iter():
        if node.tag.rsplit('}',1)[-1]!='METAR': continue
        fields={child.tag.rsplit('}',1)[-1]:child.text for child in node}
        code=str(fields.get('station_id') or '').strip().upper()
        raw=str(fields.get('raw_text') or '').strip()
        observed=recent_observation(fields.get('observation_time'))
        coords=airport_location({'lat':fields.get('latitude'),'lon':fields.get('longitude')})
        if not re.fullmatch('[A-Z0-9]{4}',code) or not raw or not observed or not coords: continue
        if code in reports and reports[code][0]>=observed: continue
        ceilings=[]
        for child in node:
            if child.tag.rsplit('}',1)[-1]=='sky_condition' and child.get('sky_cover') in ('BKN','OVC','VV'):
                try: ceilings.append(int(child.get('cloud_base_ft_agl','')))
                except ValueError: pass
        try: ceilings.append(int(fields.get('vert_vis_ft') or ''))
        except ValueError: pass
        reports[code]=(observed,{'icaoId':code,'rawOb':raw,'lat':coords[0],'lon':coords[1],
            'wxString':fields.get('wx_string'),'visib':fields.get('visibility_statute_mi'),
            'wgst':fields.get('wind_gust_kt'),'ceil':min(ceilings) if ceilings else None})
    return reports

def load_global_metars():
    request=urllib.request.Request(GLOBAL_METAR_CACHE,headers={'User-Agent':USER_AGENT})
    with urllib.request.urlopen(request,timeout=40) as response:
        blob=response.read(12_000_001)
    if len(blob)>12_000_000: raise ValueError('Cache METAR compressé trop volumineux')
    with gzip.GzipFile(fileobj=io.BytesIO(blob)) as archive:
        xml=archive.read(50_000_001)
    if len(xml)>50_000_000: raise ValueError('Cache METAR décompressé trop volumineux')
    reports=parse_global_metars(xml)
    if not reports: raise ValueError('Cache mondial sans METAR récent valide')
    return reports

def nearby_weather(airports, fresh, eligible):
    """METAR voisin identifié séparément : jamais d'observation locale inventée."""
    try:
        coords=json.loads((PUBLIC/'airport_coordinates.json').read_text(encoding='utf-8'))
    except (OSError,ValueError):
        return [],'unavailable'
    targets={str(a.get('icao') or '').strip().upper() for a in airports}
    locations={code:location for code in targets if (location:=airport_location(coords.get(code,{})))}
    if not any(code not in fresh for code in locations): return [],'not_needed'
    try:
        candidates=load_global_metars()
        source_status='ok'
    except (OSError,ValueError,ET.ParseError,EOFError) as e:
        print('METAR : cache mondial indisponible, stations du Journal seulement :',str(e)[:160],file=sys.stderr)
        candidates={}
        source_status='partial'
    # Un bulletin local retrouvé dans le cache reste un METAR direct, jamais approximatif.
    for code in eligible:
        if code not in fresh and code in candidates:
            fresh[code]=candidates[code]
    # Les METAR directs complètent aussi le cache si une station y manque.
    for code,(observed,metar) in fresh.items():
        location=airport_location(metar) or airport_location(coords.get(code,{}))
        if not location or not str(metar.get('rawOb') or metar.get('raw') or '').strip(): continue
        if code not in candidates or candidates[code][0]<observed:
            candidates[code]=(observed,{**metar,'lat':location[0],'lon':location[1]})
    nearby=[]
    try: world=json.loads((PUBLIC/'world_airports.json').read_text(encoding='utf-8'))
    except (OSError,ValueError): world={}
    stations=[(code,observed,m,location) for code,(observed,m) in candidates.items() if (location:=airport_location(m))]
    for code,location in sorted(locations.items()):
        if code in fresh: continue
        best=None
        for station,observed,m,point in stations:
            # Aucun report local n'est étiqueté voisin.
            if station==code: continue
            distance=distance_nm(location,point)
            if distance>NEARBY_MAX_NM: continue
            if best is None or (distance,station)<(best[0],best[1]):
                best=(distance,station,observed,m)
        if best is None: continue
        distance,station,observed,m=best
        world_entry=world.get(station)
        station_name=coords.get(station,{}).get('name') or (world_entry[2] if isinstance(world_entry,list) and len(world_entry)>2 else '') or station
        nearby.append({'icao':code,'source_icao':station,'source_name':station_name,
            'distance_nm':round(distance,1),'observed_at':observed.isoformat(),
            'raw':str(m.get('rawOb') or m.get('raw') or ''),'approximate':True,
            'source_url':'https://aviationweather.gov/'})
    return nearby,source_status

def collect_weather(airports):
    icaos=sorted({a['icao'] for a in airports if re.fullmatch('[A-Z]{4}',a.get('icao','')) and a['icao']!='KLVB'})
    names={}
    for a in airports: names.setdefault(a['icao'],a.get('name',''))
    rows,failures=[],[]
    for batch in chunks(icaos):
        url=API+'metar?'+urllib.parse.urlencode({'ids':','.join(batch),'format':'json','hours':'3'})
        try:
            blob=get(url)
            data=json.loads(blob) if blob else []
            if not isinstance(data,list): raise ValueError('Réponse METAR non-list')
            rows.extend(data)
        except (OSError,ValueError) as e: failures.append(str(e)[:140])
        time.sleep(.35)
    fresh={}
    for m in rows:
        code=str(m.get('icaoId') or m.get('station') or '').upper()
        if code not in icaos: continue
        observed=iso(m.get('obsTime') or m.get('reportTime') or m.get('observation_time'))
        if not observed or observed>NOW+dt.timedelta(minutes=10) or NOW-observed>MAX_METAR_AGE or not str(m.get('rawOb') or m.get('raw') or '').strip(): continue
        if code in fresh and fresh[code][0]>=observed: continue
        fresh[code]=(observed,m)
    nearby,nearby_status=nearby_weather(airports,fresh,icaos)
    ranked=[]
    for code,(observed,m) in fresh.items():
        score,summary,icon,phenomenon,level=severity(m)
        ranked.append({'icao':code,'name':names.get(code,''),'observed_at':observed.isoformat(),
            'raw':str(m.get('rawOb') or m.get('raw') or ''),'score':score,
            'summary':summary,'icon':icon,'phenomenon':phenomenon,'level':level,
            'source_url':'https://aviationweather.gov/'})
    ranked.sort(key=lambda a:(-a['score'],a['icao']))
    (PUBLIC/'weather_all.json').write_text(json.dumps({'checked_at':NOW.isoformat(),'stations':ranked,'nearby_stations':nearby,'nearby_max_nm':NEARBY_MAX_NM,'nearby_status':nearby_status},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    top=ranked[:10]
    taf_status='no_data'
    if top:
        try:
            url=API+'taf?'+urllib.parse.urlencode({'ids':','.join(x['icao'] for x in top),'format':'json'})
            blob=get(url)
            tafs=json.loads(blob) if blob else []
            if not isinstance(tafs,list): raise ValueError('Réponse TAF non-list')
            by_id={str(t.get('icaoId') or '').upper():t for t in tafs}
            for x in top:
                t=by_id.get(x['icao'])
                if t: x['taf_raw']=str(t.get('rawTAF') or t.get('rawTaf') or '')
            taf_status='ok' if tafs else 'no_data'
        except (OSError,ValueError) as e: failures.append('TAF : '+str(e)[:130]);taf_status='error'
    if failures and not fresh: raise RuntimeError(' ; '.join(failures[:3]))
    print('METAR voisins:',len(nearby),'statut:',nearby_status,'rayon max:',NEARBY_MAX_NM,'NM')
    return top,{'eligible':len(icaos),'received':len({str(m.get('icaoId') or '') for m in rows if str(m.get('icaoId') or '') in icaos}|set(fresh)),'fresh':len(fresh),'nearby':len(nearby)},'partial' if failures else 'ok',taf_status,failures

def text_from_html(value):
    return re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>',' ',value or ''))).strip()

def translate_news_to_french(items):
    """Traduit les champs éditoriaux, sans modifier les sources ni les métadonnées.

    Service public de traduction : en cas d'indisponibilité, conserver le
    texte original et signaler l'échec, plutôt que fabriquer une traduction.
    """
    cache = {}
    errors = []
    for item in items:
        for field in ('title', 'summary'):
            original = item.get(field, '')
            if not original or not re.search(r'[A-Za-z]{3}', original):
                continue
            if original not in cache:
                try:
                    params = urllib.parse.urlencode({
                        'client': 'gtx', 'sl': 'auto', 'tl': 'fr',
                        'dt': 't', 'q': original,
                    })
                    request = urllib.request.Request(
                        'https://translate.googleapis.com/translate_a/single?' + params,
                        headers={'User-Agent': USER_AGENT})
                    with urllib.request.urlopen(request, timeout=12) as response:
                        data = json.loads(response.read(200_000))
                    translated = ''.join(part[0] for part in data[0] if part and part[0])
                    if not translated.strip():
                        raise ValueError('Traduction vide')
                    cache[original] = translated.strip()
                except (OSError, ValueError, IndexError, TypeError, KeyError) as exc:
                    cache[original] = original
                    errors.append(f"Traduction FR ({item.get('id', '?')}/{field}): {type(exc).__name__}")
            item[field] = cache[original]
    return errors

def collect_news(previous):
    blob=get(OFFICIAL_RSS)
    if not blob: raise ValueError('Flux officiel vide')
    root=ET.fromstring(blob)
    known={a.get('url') for a in previous}
    results=[]
    for item in root.findall('.//item'):
        title=(item.findtext('title') or '').strip()
        link=(item.findtext('link') or '').strip()
        if not title or not link.startswith('https://forums.flightsimulator.com/'): continue
        if re.search(r'\b(?:msfs|flight simulator)\s*2020\b',title,re.I): continue
        try: published=email.utils.parsedate_to_datetime(item.findtext('pubDate') or '').astimezone(UTC)
        except (ValueError,TypeError): continue
        if NOW-published>dt.timedelta(days=21): continue
        desc=text_from_html(item.findtext('description') or '')
        if len(desc)>240: desc=desc[:237].rsplit(' ',1)[0]+'…'
        results.append({'id':link.rsplit('/',1)[-1],'title':title,'category':'MSFS officiel',
            'date':published.date().isoformat(),'source':'Forum officiel Microsoft Flight Simulator',
            'url':link,'summary':desc,
            'impact':'Consulter la publication officielle pour les détails et la compatibilité avec les add-ons.',
            'new':bool(link not in known and NOW-published<dt.timedelta(hours=36))})
    results.sort(key=lambda x:x['date'],reverse=True)
    return results[:10]

def run():
    status_path=PUBLIC/'status.json'
    status=json.loads(status_path.read_text(encoding='utf-8'))
    airports=json.loads((PUBLIC/'airports.json').read_text(encoding='utf-8'))
    status['last_run']=NOW.isoformat()
    status['edition']=NOW.date().isoformat()
    status['errors']=[]
    src=status.setdefault('source_status',{})
    try:
        top,coverage,metar_state,taf_state,errors=collect_weather(airports)
        status['weather']=top
        status['weather_coverage']=coverage
        status['weather_checked_at']=NOW.isoformat()
        src['metar']=metar_state
        src['taf']=taf_state
        status['errors'].extend(errors)
        print('METAR:',coverage,'top:',len(top))
    except Exception as e:
        src['metar']='error'
        src['taf']='error'
        status['errors'].append('METAR: '+str(e)[:250])
        print('METAR failure:',e,file=sys.stderr)
    news_from_sources=[]
    try:
        news_from_sources=collect_news(status.get('news',[]))
        status['news_checked_at']=NOW.isoformat()
        src['official_news']='ok' if news_from_sources else 'no_data'
        print('Actualités officielles MSFS:',len(news_from_sources))
    except Exception as e:
        src['official_news']='error'
        status['errors'].append('Actualités MSFS: '+str(e)[:250])
        print('MSFS news failure:',e,file=sys.stderr)
    try:
        from releases import release_items
        releases,release_errors=release_items(status.get('news',[]))
        news_from_sources.extend(releases)
        src['official_releases']='partial' if release_errors else 'ok'
        status['releases_checked_at']=NOW.isoformat()
        status['errors'].extend('Versions GitHub: '+e for e in release_errors)
        print('Versions officielles GitHub:',len(releases))
    except Exception as e:
        src['official_releases']='error'
        status['errors'].append('Versions GitHub: '+str(e)[:250])
    try:
        from sayintentions_news import collect_sayintentions
        si_news,si_state=collect_sayintentions(status.get('news',[]))
        news_from_sources.extend(si_news)
        src['sayintentions_news']=si_state
        print('SayIntentions articles:',len(si_news),'status:',si_state)
    except Exception as e:
        src['sayintentions_news']='error'
        status['errors'].append('SayIntentions blog: '+str(e)[:250])
    try:
        from editorial_news import collect_editorial_news
        editorial_items,editorial_states=collect_editorial_news(status.get('news',[]))
        news_from_sources.extend(editorial_items)
        src.update(editorial_states)
        print('Articles FSElite / éditeurs:',len(editorial_items),editorial_states)
    except Exception as e:
        src['gsx_fselite_news']='error'
        status['errors'].append('Articles éditoriaux: '+str(e)[:250])
    # Les annonces confirmées restent dans une source persistante distincte du status généré.
    try:
        confirmed_path=PUBLIC/'sayintentions_confirmed_news.json'
        if confirmed_path.exists():
            confirmed=json.loads(confirmed_path.read_text(encoding='utf-8'))
            news_from_sources.extend(confirmed.get('items',[]))
    except (OSError,ValueError,TypeError) as e:
        status['errors'].append('SayIntentions confirmed news: '+str(e)[:180])
    if news_from_sources:
        status['errors'].extend(translate_news_to_french(news_from_sources))
        unique={x['url']:x for x in status.get('news',[]) if x.get('url')}
        for x in news_from_sources: unique[x['url']]=x
        threshold=(NOW-dt.timedelta(days=60)).date().isoformat()
        status['news']=sorted((x for x in unique.values() if x.get('date','')>=threshold),
                              key=lambda x:x.get('date',''),reverse=True)[:35]
        status['errors'].extend(translate_news_to_french(status['news']))
    try:
        from versions import update_versions
        coverage,version_errors=update_versions(airports)
        # Chaque scène a été auditée par versions.update_versions(), avec
        # statut précis : vérifiée, non publiée, source bloquée ou édition
        # incompatible. Ne jamais écraser ces résultats par un UNKNOWN générique.
        from versions import is_newer as compare_versions
        verified=sum(a.get('version_check_state')=='verified' and a.get('version_checked_at')==NOW.date().isoformat() for a in airports)
        coverage.update({
            'inventory_total':len(airports),
            'official_url_known':sum(bool(a.get('source_url')) for a in airports),
            'without_official_url':sum(not a.get('source_url') for a in airports),
            'manual_source':sum(a.get('version_check_state')=='not_automatable' for a in airports),
            'unverified':len(airports)-verified,
            'verified_today':verified,
            'updates_confirmed':sum(a.get('version_check_state')=='verified'
                and a.get('version_checked_at')==NOW.date().isoformat()
                and compare_versions(a.get('installed'),a.get('server_version'),a.get('folder','')) for a in airports),
            'audited_at':NOW.isoformat(),
        })
        previous=status.get('version_coverage') or {}
        if previous.get('audited_at') and previous.get('audited_at')!=coverage['audited_at']:
            status['version_coverage_previous']={k:previous.get(k) for k in ('audited_at','verified_today','unverified','no_source','unavailable','no_version','source_older','inconsistent','not_automatable','inventory_total')}
        status['version_coverage']=coverage
        status['versions_checked_at']=NOW.isoformat()
        src['airport_versions']='ok' if coverage['verified_today']==len(airports) else 'partial'
        status['errors'].extend(('Versions : '+e) for e in version_errors[:5])
        (PUBLIC/'airports.json').write_text(json.dumps(airports,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        print('Versions éditeurs:',coverage)
    except Exception as e:
        src['airport_versions']='error'
        status['errors'].append('Versions : '+str(e)[:200])
        print('Versions failure:',e,file=sys.stderr)
    # Suivi logiciel indépendant : versions exactes et notes de changement.
    try:
        from software_versions import update as update_software
        software,software_news,software_errors=update_software()
        status['software_coverage']={
            'total':software['total'],'verified':software['verified'],
            'changed':software['changed'],'checked_at':software['checked_at'],
            'unverified':software['total']-software['verified']}
        src['software_versions']='partial' if software_errors else 'ok'
        status['errors'].extend('Logiciels : '+e for e in software_errors[:5])
        if software_news:
            merged={x['id']:x for x in status.get('news',[]) if x.get('id')}
            for entry in software_news:merged[entry['id']]=entry
            status['news']=sorted(merged.values(),key=lambda x:x.get('date',''),reverse=True)[:70]
    except Exception as e:
        src['software_versions']='error'
        status['errors'].append('Versions logiciels : '+str(e)[:180])
    # Un panneau NEWS n'est nouveau que pendant les deux jours qui
    # suivent sa publication/détection, pas indéfiniment.
    for item in status.get('news', []):
        try:
            age=(NOW.date()-dt.date.fromisoformat(item.get('date',''))).days
            if age>2: item['new']=False
        except (ValueError,TypeError):
            item['new']=False
    status['note']='Collecte quotidienne automatique : METAR/TAF NOAA, flux officiel MSFS, versions GitHub publiées, audit des scènes répertoriées, extraction des versions des boutiques publiques reconnues et surveillance des sites publics. Les versions non publiées ou inaccessibles restent UNKNOWN ; une page modifiée n’est pas une mise à jour confirmée.'
    status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Updated',status_path)

if __name__=='__main__': run()
