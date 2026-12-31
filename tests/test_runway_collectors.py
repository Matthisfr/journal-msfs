import datetime as dt, json, pathlib, sys, unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
from update_runways import make_index
from refresh_sayintentions_runways import collect,extract_active,normalize_runway,extract_roles,priority_codes
class TestRunwayCollectors(unittest.TestCase):
    def test_geometry(self):
        rows=[{'airport_ident':'LFMN','le_ident':'04R','he_ident':'22L','length_ft':'9721','width_ft':'148','le_latitude_deg':'43.6467','le_longitude_deg':'7.20249','he_latitude_deg':'43.6656','he_longitude_deg':'7.22844','le_heading_degT':'45','he_heading_degT':'225','closed':'0'}]
        self.assertEqual(make_index(rows,{'LFMN'})['LFMN'][0]['length_m'],2963)
        self.assertEqual(make_index(rows,{'LFMN'})['LFMN'][0]['a_heading'],45)
        self.assertEqual(make_index(rows,{'EGLL'}),{})
    def test_active(self):
        self.assertEqual(extract_active('04R / 04L'),['04R','04L'])
        self.assertEqual(extract_active(['RWY 4R','37','unavailable']),['04R'])
        self.assertIsNone(normalize_runway('wind 04R'))
    def test_explicit_runway_roles(self):
        cases=[
            ('LANDING RUNWAY 04L, DEPARTING RUNWAY 04R.', ['04L'], ['04R']),
            ('Landing runway zero four left. Departing runway zero four right.', ['04L'], ['04R']),
            ('Runways 04L and 04R for arrivals and departures.', ['04L','04R'], ['04L','04R']),
            ('ARR: 04L; DEP: 04R', ['04L'], ['04R']),
            ('RNAV APCH RWY 22R. ARVG RWY 22R. DPTG RWY 22L. WIND 250 AT 18.', ['22R'], ['22L']),
            ('ARVG AND DPTG RWYS 04L, 04R.', ['04L','04R'], ['04L','04R']),
            ('RUNWAY 22R CLOSED. EXPECT LANDING RUNWAY 04L. Wind 040 at 6.', [], []),
            ('ILS approach runway 04L. Active runway 04R.', [], []),
        ]
        for atis,arr,dep in cases:
            with self.subTest(atis=atis):
                self.assertEqual(extract_roles(atis),{'arrival':arr,'departure':dep})
    def test_cache_contains_only_public_airport_configuration(self):
        def fake(codes,a,d):
            return [{'airport':'LFMN','active_runway':'04R','atis':'LANDING RUNWAY 04L. DEPARTING RUNWAY 04R.','api_key':'secret','pilot':'private test'},{'airport':'LFPG','active_runway':None,'atis':'api_key: dummy'}]
        result=collect(['LFMN','LFPG','LFMD'],'dummy','dummy',requester=fake,now=dt.datetime(2026,12,31,11,tzinfo=dt.timezone.utc),delay=0)
        self.assertEqual(result['LFMN']['active'],['04R'])
        self.assertEqual(result['LFMN']['arrival'],['04L'])
        self.assertEqual(result['LFMN']['departure'],['04R'])
        self.assertIn('LANDING RUNWAY',result['LFMN']['atis'])
        self.assertEqual(result['LFPG']['atis'],'')
        self.assertEqual(result['LFMD']['state'],'unavailable')
        self.assertNotIn('private test',json.dumps(result))
        self.assertNotIn('secret',json.dumps(result))
    def test_priority_airports_are_deduplicated_and_in_inventory(self):
        known={'LFMN','LFPG','LFML'}
        plan={'state':'ok','origin':{'icao':'lfpg'},'destination':{'icao':'LFMN'},'alternate':{'icao':'LFML'}}
        self.assertEqual(priority_codes(known,plan),['LFPG','LFMN','LFML'])
        self.assertEqual(priority_codes({'LFMN'},{'state':'ok','origin':{'icao':'XXXX'}}),['LFMN'])
        self.assertEqual(priority_codes(known,{'state':'unavailable','origin':{'icao':'LFPG'}}),['LFMN'])
        self.assertEqual(priority_codes({'LFPG'},None),[])
if __name__=='__main__':unittest.main()
