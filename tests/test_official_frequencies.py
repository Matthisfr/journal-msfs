import datetime as dt
import unittest
try:
    from scripts.fetch_official_frequencies import cycle, frequency, faa_roles, sia_parse, sia_url
except ModuleNotFoundError as e:
    if e.name == "lxml": raise unittest.SkipTest("lxml installed by radio-frequency workflow")
    raise

class TestOfficialFrequencies(unittest.TestCase):
    def test_cycle(self):
        self.assertEqual(cycle(dt.date(2027,1,1)),dt.date(2026,12,24))
        self.assertEqual(cycle(dt.date(2027,1,21)),dt.date(2027,1,21))
    def test_faa_roles(self):
        self.assertEqual(set(faa_roles('APCH/P DEP/P IC')),{'APP','DEP'})
        self.assertEqual(faa_roles('CD/P'),['DEL'])
        self.assertEqual(faa_roles('GND/S'),['GND'])
        self.assertEqual(faa_roles('LCL/P'),['TWR'])
        self.assertEqual(faa_roles('EMERG'),[])
        self.assertIsNone(frequency('243.0'))
    def test_sia(self):
        table=b"""<div id="LFMN-AD-2.18"><table>
        <tr><th>Service</th><th>Call-sign</th><th>FREQ</th><th>HOR</th><th>Remarks</th></tr>
        <tr><td rowspan="2">ATIS</td><td>NICE (FR) NICE (EN)</td><td><del>129.600 MHz</del>129.605 MHz</td><td>H24</td><td>Broadcast (FR)</td></tr>
        <tr><td>NICE (FR) NICE (EN)</td><td>136.580 MHz</td><td>H24</td><td>Broadcast (EN)</td></tr>
        <tr><td>TWR</td><td>NICE Delivery (EN)</td><td>121.780 MHz</td><td>H24</td><td></td></tr>
        <tr><td>APP</td><td>NICE Approach</td><td>130.830 MHz</td><td>H24</td><td>FREQ Departure</td></tr>
        </table></div>"""
        self.assertEqual(sia_parse('LFMN',table),[['ATIS','129.605','FR'],['ATIS','136.580','EN'],['DEL','121.780'],['DEP','130.830']])
        self.assertIn('eAIP_24_DEC_2026',sia_url('LFMN',dt.date(2026,12,24)))
if __name__=='__main__': unittest.main()
