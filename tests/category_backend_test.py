import base64, email, importlib.util, pathlib, shutil, tempfile, unittest, sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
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
            self.assertEqual(m.attribute_choices({"category":"Anklets","source_facts":"Anklet length: 9 in"})[55],{"9 inches"})
            self.assertNotIn(55,m.attribute_choices({"category":"Sets","source_facts":"Length: 18 in; necklace length: 18 in"}))
            schema={"results":[{"property_id":1,"name":"Ring size","supports_variations":True,"supports_attributes":False,"scales":[{"display_name":"US"}]},{"property_id":2,"name":"Gemstone","supports_attributes":True,"possible_values":[{"value_id":5,"name":"Ruby"}]}]}
            with patch.object(m,"get",return_value=schema):
                out=m.attribute_preview({"taxonomy_id":"9","category":"Rings","source_facts":"Ruby"})
            self.assertEqual(out["matched"],[{"name":"Gemstone","values":["Ruby"]}])
            self.assertEqual(out["variation_properties"],[{"name":"Ring size","scales":["US"]}])
            with self.assertRaises(ValueError):m.attribute_preview({})
    def test_alt_text_is_sent_with_the_photo(self):
        with tempfile.TemporaryDirectory() as temp:
            m=self.load(temp);photo={"kind":"original","mime":"image/png","data":base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()}
            with patch.object(m,"check_draft"),patch.object(m,"shopid",return_value="1"),patch.object(m,"auth",return_value={}),patch.object(m,"request") as sent:
                m.image_write("5",{**photo,"alt":"Gold ring\r\n--x é"},2);m.image_write("5",photo,3)
            first,second=(c.args[2] for c in sent.call_args_list)
            mail=email.message_from_bytes(b"Content-Type: "+sent.call_args_list[0].args[3]["Content-Type"].encode()+b"\r\n\r\n"+first)
            parts={x.get_param("name",header="content-disposition"):x.get_payload(decode=True) for x in mail.get_payload()}
            self.assertEqual(parts,{"rank":b"2","alt_text":"Gold ring --x é".encode(),"image":b"\x89PNG\r\n\x1a\n"})
            self.assertNotIn(b"alt_text",second)
            for wrong in ("x"*501,5):self.assertRaises(ValueError,m.raw_image,{**photo,"alt":wrong})
if __name__=="__main__":unittest.main()
