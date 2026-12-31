import datetime as dt, json, pathlib, sys, unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts'))
from update_runways import make_index
from refresh_sayintentions_runways import collect,extract_active,normalize_runway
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
    def test_cache_contains_only_public_airport_configuration(self):
        def fake(codes,a,d):
            return [{'airport':'LFMN','active_runway':'04R','atis':'private test','api_key':'secret','pilot':'test'},{'airport':'LFPG','active_runway':None}]
        result=collect(['LFMN','LFPG','LFMD'],'dummy','dummy',requester=fake,now=dt.datetime(2026,12,31,11,tzinfo=dt.timezone.utc),delay=0)
        self.assertEqual(result['LFMN']['active'],['04R'])
        self.assertEqual(result['LFMD']['state'],'unavailable')
        self.assertNotIn('private test',json.dumps(result))
        self.assertNotIn('secret',json.dumps(result))
if __name__=='__main__':unittest.main()
