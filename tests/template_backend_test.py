import unittest,tempfile,shutil,pathlib,importlib.util,base64
from unittest.mock import patch
class TemplateTest(unittest.TestCase):
 def test_template_draft(self):
  src=pathlib.Path(__file__).resolve().parents[1]/"backend"
  with tempfile.TemporaryDirectory() as t:
   root=pathlib.Path(t)
   for name in ("server.py","config.example.json"):shutil.copy(src/name,root/name)
   spec=importlib.util.spec_from_file_location("server",root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
   attr={"property_id":308,"property_name":"Gemstone","value_ids":[9],"values":["Diamond"],"scale_id":None}
   ref={"listing_id":m.REFERENCE_ID,"shop_id":"10","taxonomy_id":1681,"shipping_profile_id":2,"readiness_state_id":"3","return_policy_id":4,"shop_section_id":5,"attributes":[attr]}
   p=dict(sku="TEST-7CT-14K-YG",category="Bracelets",title="Diamond Bracelet",description="Total carat weight: 7 ct",source_facts="Lab grown diamond",auto_attributes=True,tags=["tag "+str(i) for i in range(13)],materials="Gold, lab-grown diamond",price=100,quantity=10,taxonomy_id=1681,shipping_profile_id=2,readiness_state_id=3,who_made="i_did",when_made="2020_2026",confirm=True,images=[dict(kind="original",mime="image/png",data=base64.b64encode(b"\x89PNG\r\n\x1a\n").decode())],dimensions=["Material"],variants=[dict(sku="TEST-"+str(i),values=[k+" "+c+" Gold"],price=100 if k=="14K" else 200,quantity=10) for i,(k,c) in enumerate((k,c) for k in ("14K","18K") for c in ("Yellow","Rose","White"))],shared_quantity=True,material_template=True,length_options=["7 inch"],reference_settings=True,reference_shop="10",reference_snapshot=ref,reference_attributes=True,video={"mime":"video/mp4","data":base64.b64encode(b"\x00\x00\x00\x0cftypisom").decode()})
   inv=m.inventory(p);self.assertEqual(inv["quantity_on_property"],[]);self.assertEqual(len(inv["products"]),6)
   def response(path):
    if path=="seller-taxonomy/nodes":return {"results":[{"id":10,"name":"Jewelry","children":[{"id":1681,"name":"Bracelets","children":[]}]}]}
    if path.endswith("shipping-profiles"):return {"results":[{"shipping_profile_id":2}]}
    if path.endswith("readiness-state-definitions"):return {"results":[{"readiness_state_id":3,"readiness_state":"ready_to_ship"}]}
    if path=="seller-taxonomy/nodes/1681/properties?supports_attributes=true":return {"results":[
     {"property_id":999999308,"display_name":"Gemstone","possible_values":[{"value_id":9,"name":"Diamond"},{"value_id":11,"name":"Ruby"}]},
     {"property_id":999999357,"display_name":"Materials","possible_values":[{"value_id":i+20,"name":v} for i,v in enumerate(["Gold","Yellow gold","Rose gold","White gold"])]},
     {"property_id":999999744,"display_name":"Gold purity","possible_values":[{"value_id":30,"name":"14k"},{"value_id":31,"name":"18k"}]},
     {"property_id":999999745,"display_name":"Stone source","possible_values":[{"value_id":40,"name":"Lab grown"}]},
     {"property_id":99999955,"display_name":"Bracelet length","scales":[{"scale_id":100,"display_name":"Inches"}],"possible_values":[{"value_id":41,"name":"7","scale_id":100}]}
    ]}
    if path=="shops/10/listings/45/properties":return {"results":m.taxonomy_attributes(p)}
    if path.endswith("properties"):raise RuntimeError("Wrong attributes route: "+path)
    if path.endswith("personalization"):return {"personalization_questions":[{"question_text":"Bracelet Length","required":True,"options":[{"label":"7 inch"}]}]}
    if path.endswith("videos"):return {"results":[{"video_id":1,"video_state":"active"}]}
    if path.endswith("images"):return {"results":[{"rank":1}]}
    if "/inventory?" in path:return inv
    return {**p,"materials":m.normalize_materials(p["materials"]),"state":"draft","shop_id":10,"return_policy_id":4,"shop_section_id":5,"is_supply":False,"should_auto_renew":False}
   with patch.object(m,"shopid",return_value="10"),patch.object(m,"auth",return_value={}),patch.object(m,"reference_settings",return_value=ref),patch.object(m,"get",side_effect=response),patch.object(m,"form",return_value={"listing_id":45}) as form,patch.object(m,"request",return_value={}) as req,patch.object(m,"js",return_value={}) as js:
    with self.assertRaisesRegex(ValueError,"read-only"):m.check_draft(m.REFERENCE_ID)
    with self.assertRaisesRegex(ValueError,"changed"):m.apply_reference({**p,"reference_snapshot":{}})
    with patch.object(m,"reference_settings",side_effect=AssertionError("Nonmatching product must not read reference")):
     unrelated={**p,"category":"Rings","taxonomy_id":999,"reference_attributes":False}
     m.apply_reference(unrelated);self.assertNotIn("_attributes",unrelated);self.assertNotIn("_return_policy_id",unrelated)
     with self.assertRaisesRegex(ValueError,"exact matching"):m.apply_reference({**unrelated,"reference_attributes":True})
    choices=m.attribute_choices({**p,"source_facts":"Solid 14K white gold; lab-grown diamonds; box clasp; fixed length; minimalist"})
    self.assertEqual(choices[357],{"gold","yellow gold","white gold","rose gold"})
    self.assertEqual(choices[744],{"14k","18k"})
    self.assertEqual(choices[745],{"lab grown"})
    self.assertEqual(choices[359],{"box"})
    self.assertEqual(choices[186],{"no"})
    self.assertNotIn(342,choices)
    self.assertEqual(m.select_attributes({"source_facts":"emerald gemstone"},[attr]),[])
    self.assertEqual(m.attribute_choices({"source_facts":"not a diamond"}),{})
    m.validate(p)
    with self.assertRaisesRegex(ValueError,"all six"):m.validate({**p,"variants":p["variants"][:-1]})
    with self.assertRaisesRegex(ValueError,"1-999"):m.validate({**p,"quantity":2999})
    no_match={**p,"source_facts":"Lab grown diamond; not certified; box clasp"}
    self.assertEqual(m.attribute_choices(no_match)[359],{"box"})
    self.assertEqual(m.attribute_choices(no_match)[745],{"lab grown"})
    import copy
    faulty=copy.deepcopy(inv);faulty["products"][0]["property_values"]=[]
    with self.assertRaisesRegex(ValueError,"option mismatch"):m.verify_inventory(faulty,inv)
    faulty=copy.deepcopy(inv);faulty["products"][0]["offerings"][0]["price"]=1
    with self.assertRaisesRegex(ValueError,"price, quantity"):m.verify_inventory(faulty,inv)
    faulty=copy.deepcopy(inv);faulty["price_on_property"]=[]
    with self.assertRaisesRegex(ValueError,"configuration mismatch"):m.verify_inventory(faulty,inv)
    faulty=copy.deepcopy(inv);faulty["products"].pop()
    with self.assertRaisesRegex(ValueError,"count mismatch"):m.verify_inventory(faulty,inv)
    job=m.submit(p);m.process(job["id"])
    self.assertEqual(m.row(job["id"])["status"],"created",m.row(job["id"]))
    self.assertEqual(form.call_args_list[0].args[2]["return_policy_id"],4)
    self.assertEqual(form.call_args_list[0].args[2]["shop_section_id"],5)
    self.assertNotIn("state",form.call_args_list[0].args[2])
    self.assertTrue(any(c.args[0].endswith("/videos") for c in req.call_args_list))
    self.assertTrue(any("/personalization?" in c.args[0] for c in js.call_args_list))
    self.assertTrue(any("/properties/999999308" in c.args[0] for c in form.call_args_list))
    for c in form.call_args_list+req.call_args_list+js.call_args_list:self.assertNotIn(m.REFERENCE_ID,c.args[0])
    # Regression: Etsy omits all expected attributes; a confirmed draft ID must NOT get a verified status.
    def no_properties(path):
     if path=="seller-taxonomy/nodes/1681/properties?supports_attributes=true":return {"results":[]}
     return response(path)
    with patch.object(m,"get",side_effect=no_properties):
     gap=m.submit({**p,"sku":"TEST-GAP-7CT-14K-YG"});m.process(gap["id"])
     record=m.row(gap["id"]);self.assertEqual(record["status"],"created");self.assertEqual(record["progress"],"Draft saved; attribute review needed");self.assertEqual(str(record["listing_id"]),"45")
     self.assertIn("attribute review needed",record["progress"])
     self.assertTrue(m.diagnostics(gap["id"])["unmapped_attributes"])
     with self.assertRaises(ValueError):m.retry_rejected(gap["id"],{**p,"confirmed_no_draft":True})

 def test_reference_import_uses_shop_scoped_attributes(self):
  src=pathlib.Path(__file__).resolve().parents[1]/"backend"
  with tempfile.TemporaryDirectory() as t:
   root=pathlib.Path(t)
   for name in ("server.py","config.example.json"):shutil.copy(src/name,root/name)
   spec=importlib.util.spec_from_file_location("server",root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
   base="listings/"+m.REFERENCE_ID
   props="shops/10/"+base+"/properties"
   attr={"property_id":308,"property_name":"Gemstone","value_ids":[9],"values":["Diamond"],"scale_id":None}
   responses={base:{"shop_id":10,"taxonomy_id":1681,"shipping_profile_id":2,"return_policy_id":4},m.inventory_path(m.REFERENCE_ID):{"products":[{"offerings":[{"readiness_state_id":3}]}]},props:{"results":[attr]}}
   def get(path):
    if path not in responses:raise RuntimeError("Etsy HTTP 404: Resource not found")
    return responses[path]
   with patch.object(m,"shopid",return_value="10"),patch.object(m,"get",side_effect=get) as call:
    ref=m.reference_settings()
    self.assertEqual(ref["attributes"],[attr]);self.assertEqual(ref["readiness_state_id"],"3")
    self.assertEqual([c.args[0] for c in call.call_args_list],[base,m.inventory_path(m.REFERENCE_ID),props])
    del responses[props]
    self.assertEqual(m.reference_settings()["attributes"],[])
    del responses[base]
    with self.assertRaisesRegex(RuntimeError,"Reference import - listing metadata: Etsy HTTP 404"):m.reference_settings()
if __name__=="__main__":unittest.main()
