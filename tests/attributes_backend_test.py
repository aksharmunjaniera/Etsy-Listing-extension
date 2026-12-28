import unittest,tempfile,shutil,pathlib,importlib.util,json,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
def load(folder):
    for name in ("server.py","config.example.json"):shutil.copy(ROOT/"backend"/name,pathlib.Path(folder)/name)
    spec=importlib.util.spec_from_file_location("server_attributes",pathlib.Path(folder)/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
# facts, materials, stones that are set, stones that the seller is asked about
STONES=[
 ("Emerald Eternity Bracelet; 58 emerald cut lab grown diamonds","Gold, lab-grown diamond",{"diamond"},[]),
 ("Emerald Eternity Bracelet with lab grown diamonds","",{"diamond"},["emerald"]),
 ("Lab grown emerald tennis bracelet, 10 ct diamonds","",{"diamond"},["emerald"]),
 ("Emerald lab grown diamond ring","",{"diamond"},[]),
 ("Stone shape: round, emerald, oval\nLab grown diamond","",{"diamond"},[]),
 ("Topaz blue lab diamond; opal shape","",{"diamond"},[]),
 ("Pearl white enamel pendant","Gold",set(),[]),
 ("Mother of pearl dial","",set(),[]),
 ("No diamonds; ruby center stone","",{"ruby"},[]),
 ("Diamond cut rope chain","Gold",set(),[]),
 ("Diamond cut: emerald","",{"diamond"},[]),
 ("Gemstone: Emerald","",{"emerald"},[]),
 ("Stones: natural emerald, diamond accents","",{"emerald","diamond"},[]),
 ("Emerald cut emeralds with diamonds","",{"emerald","diamond"},[]),
 ("Set with 12 rubies","",{"ruby"},[]),
 ("Oval ring","Gold, Sapphire",{"sapphire"},[]),
 ("Natural ruby ring","",{"ruby"},[]),
 ("Freshwater pearls","",{"pearl"},[]),
 ("Moissanite ring","",{"moissanite"},[]),
 ("Ruby","",{"ruby"},[]),
]
METALS=[
 ("White, yellow or rose gold","",{"gold","white gold","yellow gold","rose gold"}),
 ("Color: White / Yellow / Rose gold","",{"gold","white gold","yellow gold","rose gold"}),
 ("9K, 14K or 18K solid gold in white, yellow and rose","",{"gold","white gold","yellow gold","rose gold"}),
 ("Metal colour: Yellow, White\nSolid gold","",{"gold","white gold","yellow gold"}),
 ("White diamonds, yellow gold","",{"gold","yellow gold"}),
 ("Solid 14K gold with white diamonds","",{"gold"}),
 ("Hoops","Silver, 925",{"silver","sterling silver"}),
 ("925 sterling silver","",{"silver","sterling silver"}),
 ("Silver 925 ring","",{"silver","sterling silver"}),
 ("Ring","Silver",{"silver"}),
 ("Silver tone finish","",set()),
 ("Sterling silver ring, gold plated","",{"silver","sterling silver"}),
]
class AttributeTest(unittest.TestCase):
    def test_stones_metals_and_text_rules(self):
        with tempfile.TemporaryDirectory() as t:
            m=load(t)
            for facts,materials,stated,unclear in STONES:
                p={"category":"Rings","source_facts":facts,"materials":materials}
                with self.subTest(facts):self.assertEqual((m.attribute_choices(p).get(308,set()),m.unclear_stones(p)),(stated,unclear))
            for facts,materials,wanted in METALS:
                with self.subTest(facts+"|"+materials):self.assertEqual(m.attribute_choices({"category":"Rings","source_facts":facts,"materials":materials}).get(357,set()),wanted)
            self.assertEqual(m.attribute_choices({"source_facts":"9K, 14K or 18K solid gold"})[744],{"9k","14k","18k"})
            p={"source_facts":"Emerald ring, 14K gold"};m.taxonomy_attributes(p,[]);self.assertIn("Gemstone: Emerald"," ".join(p["_attribute_gaps"]))
            rules=json.loads((ROOT/"tests"/"listing-rules.json").read_text(encoding="utf-8"))
            for title,ok in rules["titles"]:
                with self.subTest(title):self.assertEqual(not m.title_problem(title),ok)
            for tag,ok in rules["tags"]:
                with self.subTest(tag):self.assertEqual(m.valid_tag(tag),ok)
            for materials,ok in rules["materials"]:
                with self.subTest(materials):
                    if ok:m.normalize_materials(materials)
                    else:self.assertRaises(ValueError,m.normalize_materials,materials)
    def test_when_made_follows_etsy(self):
        with tempfile.TemporaryDirectory() as t:
            m=load(t)
            spec={"paths":{"/v3/application/shops/{shop_id}/listings":{"post":{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"properties":{"when_made":{"enum":["made_to_order","2020_2027","2010_2019"]}}}}}}}}}}
            self.assertEqual(m.current_when_made("made_to_order"),"made_to_order")
            with patch.object(m,"request",side_effect=RuntimeError("offline")):self.assertEqual(m.current_when_made("2020_2026"),"2020_2026")
            with patch.object(m,"request",return_value=spec) as r:
                self.assertEqual(m.current_when_made("2020_2026"),"2020_2027");self.assertEqual(m.current_when_made("2020_2026"),"2020_2027");self.assertEqual(r.call_count,1)
if __name__=="__main__":unittest.main()
