import datetime as dt
import importlib.util
import unittest
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

SPEC=importlib.util.spec_from_file_location('update',Path(__file__).resolve().parents[1]/'scripts'/'update.py')
u=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(u)

class UpdateTests(unittest.TestCase):
    def test_severity_order(self):
        clear=u.severity({'rawOb':'LFMN 250600Z 22010KT CAVOK','visib':10})
        fog=u.severity({'rawOb':'LFPO 250600Z 08005KT 0300 FG OVC001','wxString':'FG','visib':0.3,'ceil':100})
        storm=u.severity({'rawOb':'LFPG 250600Z 27035G43KT 1500 +TSRA BKN006','wxString':'+TSRA','visib':1,'ceil':600,'wgst':43})
        self.assertGreater(storm[0],fog[0])
        self.assertGreater(fog[0],clear[0])
        self.assertEqual(storm[2],'⛈️')

    def test_metar_top10_and_taf(self):
        when=(u.NOW-dt.timedelta(minutes=20)).isoformat()
        metars=[
          {'icaoId':'LFMN','obsTime':when,'rawOb':'LFMN 250600Z 20015KT CAVOK','visib':10},
          {'icaoId':'LFPG','obsTime':when,'rawOb':'LFPG 250600Z 28035G43KT 1500 +TSRA BKN006','wxString':'+TSRA','visib':1,'ceil':600,'wgst':43}]
        def fake_get(url,**kw):
            if 'metar?' in url: return __import__('json').dumps(metars).encode()
            if 'taf?' in url: return b'[{"icaoId":"LFPG","rawTAF":"TAF LFPG 250500Z 2506/2612 28020KT"}]'
            raise AssertionError(url)
        with tempfile.TemporaryDirectory() as tmp, patch.object(u,'PUBLIC',Path(tmp)), patch.object(u,'get',side_effect=fake_get),patch.object(u.time,'sleep'):
            top,coverage,state,taf,errors=u.collect_weather([
              {'icao':'LFPG','name':'Paris'},{'icao':'LFMN','name':'Nice'},
              {'icao':'KLVB','name':'Fictif'},{'icao':'58CA','name':'Local'}])
        self.assertEqual(coverage['eligible'],2)
        self.assertEqual(coverage['fresh'],2)
        self.assertEqual(top[0]['icao'],'LFPG')
        self.assertTrue(top[0]['taf_raw'].startswith('TAF LFPG'))
        self.assertEqual(state,'ok')

    def test_global_metar_cache_freshness(self):
        fresh=(u.NOW-dt.timedelta(minutes=30)).isoformat()
        old=(u.NOW-dt.timedelta(hours=4)).isoformat()
        xml=f"""<response><data>
        <METAR><raw_text>METAR LFPG 301400Z CAVOK</raw_text><station_id>LFPG</station_id><observation_time>{fresh}</observation_time><latitude>49</latitude><longitude>2.5</longitude><sky_condition sky_cover="BKN" cloud_base_ft_agl="1000"/></METAR>
        <METAR><raw_text>METAR LFPO 301000Z CAVOK</raw_text><station_id>LFPO</station_id><observation_time>{old}</observation_time><latitude>48.7</latitude><longitude>2.4</longitude></METAR>
        <METAR><raw_text>METAR LFLL 301400Z CAVOK</raw_text><station_id>LFLL</station_id><observation_time>{fresh}</observation_time><latitude>999</latitude><longitude>5</longitude></METAR>
        </data></response>"""
        stations=u.parse_global_metars(xml)
        self.assertEqual(set(stations),{'LFPG'})
        self.assertEqual(stations['LFPG'][1]['ceil'],1000)

    def test_nearest_weather_is_indicative_and_bounded(self):
        when=u.NOW-dt.timedelta(minutes=20)
        coords={'TAAA':{'lat':45,'lon':5,'name':'Target'},
                'TBBB':{'lat':55,'lon':10,'name':'Remote'},
                'TCCC':{'lat':45,'lon':5.1,'name':'Direct'},
                'TDDD':{'lat':45.05,'lon':5,'name':'Local recovered'}}
        global_metars={
            'SAAA':(when,{'icaoId':'SAAA','lat':45.01,'lon':5,'rawOb':'METAR SAAA 301400Z CAVOK'}),
            'SBBB':(when,{'icaoId':'SBBB','lat':45.3,'lon':5,'rawOb':'METAR SBBB 301400Z CAVOK'}),
            'TDDD':(when,{'icaoId':'TDDD','lat':45.05,'lon':5,'rawOb':'METAR TDDD 301400Z CAVOK'})}
        fresh={'TCCC':(when,{'icaoId':'TCCC','rawOb':'METAR TCCC 301400Z CAVOK'})}
        with tempfile.TemporaryDirectory() as tmp,patch.object(u,'PUBLIC',Path(tmp)),patch.object(u,'load_global_metars',return_value=global_metars):
            (Path(tmp)/'airport_coordinates.json').write_text(json.dumps(coords))
            (Path(tmp)/'world_airports.json').write_text(json.dumps({'SAAA':[45.01,5,'Nearby station']}))
            nearby,state=u.nearby_weather([{'icao':c} for c in coords],fresh,list(coords))
        self.assertEqual(state,'ok')
        self.assertEqual(set(fresh),{'TCCC','TDDD'})
        self.assertEqual(len(nearby),1)
        self.assertEqual(nearby[0]['icao'],'TAAA')
        self.assertEqual(nearby[0]['source_icao'],'SAAA')
        self.assertEqual(nearby[0]['source_name'],'Nearby station')
        self.assertTrue(nearby[0]['approximate'])
        self.assertLess(nearby[0]['distance_nm'],1)

    def test_official_rss(self):
        recent=u.NOW-dt.timedelta(hours=4)
        pub=__import__('email.utils',fromlist=['format_datetime']).format_datetime(recent)
        xml=f'<rss><channel><item><title>Sim Update 7.2</title><link>https://forums.flightsimulator.com/t/abc/123</link><pubDate>{pub}</pubDate><description>Official release</description></item></channel></rss>'
        with patch.object(u,'get',return_value=xml.encode()):
            result=u.collect_news([])
        self.assertEqual(len(result),1)
        self.assertTrue(result[0]['new'])

if __name__=='__main__': unittest.main()
