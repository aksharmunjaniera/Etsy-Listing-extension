import importlib.util, pathlib, shutil, tempfile, unittest
from unittest.mock import patch
class CategoryTest(unittest.TestCase):
    def load(self,temp):
        source=pathlib.Path(__file__).resolve().parents[1]/"backend";root=pathlib.Path(temp)
        for name in ("server.py","config.example.json"):shutil.copy(source/name,root/name)
        spec=importlib.util.spec_from_file_location("server_categories",root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    def test_dimensions_materials_and_preview(self):
        with tempfile.TemporaryDirectory() as temp:
            m=self.load(temp)
            facts="Chain length: 18 in; sterling silver; emerald cut lab grown diamond"
            self.assertEqual(m.attribute_choices({"category":"Chains","source_facts":facts})[55],{"18 inches"})
            pendant=m.attribute_choices({"category":"Pendants","source_facts":facts})
            self.assertNotIn(55,pendant)
            self.assertNotIn("emerald",pendant[308])
            self.assertIn("sterling silver",pendant[357])
            self.assertIn("ruby",m.attribute_choices({"category":"Rings","source_facts":"Ruby center stone"})[308])
            schema={"results":[{"property_id":1,"name":"Ring size","supports_variations":True,"supports_attributes":False,"scales":[{"display_name":"US"}]},{"property_id":2,"name":"Gemstone","supports_attributes":True,"possible_values":[{"value_id":5,"name":"Ruby"}]}]}
            with patch.object(m,"get",return_value=schema):
                out=m.attribute_preview({"taxonomy_id":"9","category":"Rings","source_facts":"Ruby"})
            self.assertEqual(out["matched"],[{"name":"Gemstone","values":["Ruby"]}])
            self.assertEqual(out["variation_properties"],[{"name":"Ring size","scales":["US"]}])
            with self.assertRaises(ValueError):m.attribute_preview({})
if __name__=="__main__":unittest.main()
