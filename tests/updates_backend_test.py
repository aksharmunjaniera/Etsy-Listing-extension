import unittest,tempfile,shutil,pathlib,importlib.util,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
from unittest.mock import patch
import era_updates as u
SRC=pathlib.Path(__file__).resolve().parents[1]/"backend"
def listing(**extra):return {"listing_id":45,"shop_id":10,"state":"active","title":"Bracelet","description":"Old text &amp; more","tags":["b","a"],"price":{"amount":100,"divisor":1},"quantity":3,**extra}
class ShapeTest(unittest.TestCase):
    def test_row(self):
        inventory={"products":[{"sku":"A","property_values":[{"property_name":"Material","values":["14K &amp; Gold"]}],"offerings":[{"is_enabled":True}]},{"sku":"B","property_values":[{"property_name":"Material","values":["Off"]}],"offerings":[{"is_enabled":False}]}]}
        row=u.listing_row(listing(inventory=inventory,skus=["A"],personalization={"personalization_questions":[{"question_text":"Length","options":[{"label":"7 inch"}]}]}))
        self.assertEqual((row["id"],row["description"],row["skus"]),("45","Old text & more",["A","B"]))
        self.assertEqual([(v["name"],v["values"]) for v in row["variations"]],[("Material",["14K & Gold"]),("Length",["7 inch"])])
        self.assertNotIn("price",row)
    def test_changes(self):
        self.assertEqual(u.changed_fields(listing(),listing(tags=["a","b"],description="x")),[])
        self.assertEqual(u.changed_fields(listing(),listing(title="Other",tags=["a"])),["title","tags"])
    def test_text(self):
        for bad in ("","  ",None,"x"*12001,"Weight [TBD]"):
            with self.assertRaises(ValueError):u.check_text(bad)
class UpdateTest(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);root=self.root=pathlib.Path(t.name)
        for name in ("server.py","config.example.json"):shutil.copy(SRC/name,root/name)
        m=self.m=self.load();self.etsy=listing();self.sent=[]
        def form(url,method="POST",data=None,headers=None):
            self.sent.append((url,method,dict(data)));self.etsy={**self.etsy,**data};return self.etsy
        self.form=form
        for name,value in (("shopid",lambda:"10"),("auth",lambda:{}),("get",lambda path:dict(self.etsy)),("form",form)):
            p=patch.object(m,name,value);p.start();self.addCleanup(p.stop)
    def load(self):
        spec=importlib.util.spec_from_file_location("server",self.root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
    def send(self,**extra):return self.m.update_description({"listing_id":"45","description":"New text","expected":"Old text & more","confirm":True,**extra})
    def test_only_the_description_is_sent_and_the_original_is_kept(self):
        r=self.send();self.assertEqual((r["status"],r["note"]),("updated",""))
        self.assertEqual(self.sent,[(self.m.BASE+"shops/10/listings/45","PATCH",{"description":"New text"})])
        self.assertEqual(self.m.update_row(r["id"])["original"],"Old text & more")
        self.assertNotIn("original",self.m.update_history()[0])
    def test_refusals_send_nothing(self):
        for change,extra,reason in (({},{"confirm":False},"Approve"),({},{"expected":"Something else"},"changed in Etsy"),({},{"listing_id":self.m.REFERENCE_ID},"read-only"),({},{"listing_id":"4/5"},"Invalid"),({"shop_id":11},{},"does not belong"),({"state":"removed"},{},"status"),({},{"description":" "},"characters")):
            self.etsy=listing(**change)
            with self.subTest(reason),self.assertRaisesRegex(ValueError,reason):self.send(**extra)
        self.assertEqual(self.sent,[])
    def test_unfinished_draft_is_left_alone(self):
        with self.m.db() as c:c.execute("INSERT INTO drafts VALUES('j','S','uncertain','{}','45','','',0)")
        with self.assertRaisesRegex(ValueError,"Resume draft"):self.send()
    def test_repeating_a_finished_update_sends_nothing(self):
        first=self.send();again=self.send();self.assertEqual((again["id"],again["status"],len(self.sent)),(first["id"],"updated",1))
    def test_lost_answer_is_settled_by_the_retry(self):
        def lost(*a,**k):self.form(*a,**k);raise ConnectionResetError("lost")
        with patch.object(self.m,"form",lost),self.assertRaises(ConnectionResetError):self.send()
        self.assertEqual(self.m.update_history()[0]["status"],"uncertain")
        self.assertEqual(self.send()["status"],"updated");self.assertEqual(self.m.update_history()[0]["status"],"updated");self.assertEqual(len(self.sent),1)
    def test_rejection_is_not_listed_as_an_update(self):
        e=self.m.EtsyHTTPError("Etsy HTTP 400: no");e.status=400
        with patch.object(self.m,"form",side_effect=e),self.assertRaisesRegex(Exception,"HTTP 400"):self.send()
        self.assertEqual(self.m.update_history(),[])
    def test_other_changes_are_reported_after_a_second_look(self):
        answer=lambda *a,**k:{**self.form(*a,**k),"price":100}
        with patch.object(self.m,"form",answer):self.assertEqual(self.send()["note"],"")
        def retitled(*a,**k):self.form(*a,**k);self.etsy["title"]="Other";return self.etsy
        with patch.object(self.m,"form",retitled):self.assertIn("title",self.send(description="Third",expected="New text")["note"])
    def test_restore(self):
        id=self.send()["id"];r=self.m.restore_description(id)
        self.assertEqual((r["status"],self.etsy["description"],self.sent[-1][2]),("restored","Old text & more",{"description":"Old text & more"}))
    def test_restore_keeps_a_newer_text(self):
        id=self.send()["id"];self.etsy["description"]="Changed by hand"
        with self.assertRaisesRegex(ValueError,"changed in Etsy"):self.m.restore_description(id)
        self.assertEqual(self.etsy["description"],"Changed by hand")
    def test_other_shop_cannot_read_or_restore(self):
        id=self.send()["id"]
        with patch.object(self.m,"shopid",lambda:"11"):
            self.assertEqual(self.m.update_history(),[])
            with self.assertRaisesRegex(ValueError,"not found"):self.m.restore_description(id)
    def test_interrupted_update_is_marked_after_a_restart(self):
        id=self.send()["id"];self.m.set_update(id,"writing");again=self.load()
        with patch.object(again,"shopid",lambda:"10"):self.assertEqual(again.update_history()[0]["status"],"uncertain")
    def test_pages(self):
        calls=[]
        def get(path):
            calls.append(path)
            if "Personalization" in path:e=self.m.EtsyHTTPError("Etsy HTTP 400: includes");e.status=400;raise e
            return {"count":150,"results":[listing(),listing(listing_id=int(self.m.REFERENCE_ID))]}
        with patch.object(self.m,"get",get):
            first=self.m.listing_page("sold-out","0");last=self.m.listing_page("active","100")
        self.assertEqual((first["next"],last["next"],[r["id"] for r in first["results"]]),(100,None,["45"]))
        self.assertIn("state=sold_out&limit=100&offset=0",calls[0]);self.assertTrue(calls[1].endswith("includes=Inventory"))
if __name__=="__main__":unittest.main()
