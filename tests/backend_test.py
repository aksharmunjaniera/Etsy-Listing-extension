import gzip, base64, unittest, tempfile, shutil, sys, pathlib, importlib.util, io, urllib.error, urllib.parse
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
from unittest.mock import patch
class DraftTest(unittest.TestCase):
    def test_draft_only(self):
        source=pathlib.Path(__file__).resolve().parents[1]/"backend"
        with tempfile.TemporaryDirectory() as temp:
            root=pathlib.Path(temp)
            for name in ("server.py","config.example.json"):shutil.copy(source/name,root/name)
            spec=importlib.util.spec_from_file_location("server",root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
            with patch.object(m,"request",return_value={}) as call:
                m.form("https://example.invalid","POST",{"tags":["gold ring","diamond ring"],"materials":m.normalize_materials("Gold, lab-grown diamond")})
                parsed=urllib.parse.parse_qs(call.call_args.args[2].decode())
                self.assertEqual(parsed["tags"],["gold ring,diamond ring"])
                self.assertEqual(parsed["materials"],["Gold,lab grown diamond"])
            error=urllib.error.HTTPError("https://example.invalid",400,"Bad Request",{},io.BytesIO(b'{"error":"Invalid readiness_state_id"}'))
            with patch.object(m.ur,"urlopen",side_effect=error):
                with self.assertRaisesRegex(RuntimeError,"Invalid readiness_state_id"):m.request("https://example.invalid")
            response=gzip.compress(b'{"errorCode":"INVALID_REQUEST","reason":"Missing field","access_token":"private"}')
            err=urllib.error.HTTPError("https://api.etsy.com/v3/application/shops/10/listings",400,"Bad Request",{"Content-Type":"application/json","Content-Encoding":"gzip"},io.BytesIO(response))
            with patch.object(m.ur,"urlopen",side_effect=err):
                try:m.request("https://api.etsy.com/v3/application/shops/10/listings","POST")
                except RuntimeError as exc:
                    self.assertIn("INVALID_REQUEST",str(exc));self.assertIn("Missing field",str(exc));self.assertNotIn("private",str(exc));self.assertIn("Content-Encoding=gzip",str(exc))
                else:self.fail("Expected Etsy error")
            self.assertEqual(m.normalize_materials("Gold, lab-grown diamond"),["Gold","lab grown diamond"])
            self.assertEqual(m.normalize_materials(" 14K Gold, lab–grown diamond, émeraude "),["14K Gold","lab grown diamond","émeraude"])
            with self.assertRaisesRegex(ValueError,"Unsupported characters"):m.normalize_materials("Gold & diamond")
            p=dict(sku="ERA-1",category="Rings",title="Diamond Ring",description="Verified ring",tags=["tag "+str(i) for i in range(13)],materials="Gold, lab-grown diamond",price=100,quantity=1,taxonomy_id=11,shipping_profile_id=2,readiness_state_id=3,who_made="i_did",when_made="made_to_order",confirm=True,images=[dict(kind="original",mime="image/png",data=base64.b64encode(b"\x89PNG\r\n\x1a\n").decode())])
            def response(path):
                if path=="seller-taxonomy/nodes":return {"results":[{"id":1,"name":"Accessories","children":[{"id":2,"name":"Hair Accessories","children":[]}]},{"id":10,"name":"Jewelry","children":[{"id":11,"name":"Rings","children":[]}]}]}
                if path.endswith("shipping-profiles"):return {"results":[{"shipping_profile_id":2}]}
                if path.endswith("readiness-state-definitions"):return {"results":[{"readiness_state_id":3,"readiness_state":"made_to_order"},{"readiness_state_id":4,"readiness_state":"ready_to_ship"}]}
                if path.endswith("images"):return {"results":[{"rank":1}]}
                if "/inventory?" in path:return m.inventory(p)
                return {**p,"materials":m.normalize_materials(p["materials"]),"state":"draft","shop_id":10,"is_supply":False,"should_auto_renew":False}
            with patch.object(m,"shopid",return_value="10"),patch.object(m,"auth",return_value={}),patch.object(m,"form",return_value={"listing_id":45}) as call,patch.object(m,"get",side_effect=response),patch.object(m,"request",return_value={}),patch.object(m,"js",return_value={}) as inv:
                with self.assertRaises(ValueError):m.validate({**p,"confirm":False})
                with self.assertRaises(ValueError):m.validate({**p,"images":[]})
                with self.assertRaisesRegex(ValueError,"1-999"):m.validate({**p,"quantity":2999})
                with self.assertRaisesRegex(ValueError,"leaf category"):m.preflight({**p,"taxonomy_id":1})
                with self.assertRaisesRegex(ValueError,"ready_to_ship"):m.preflight({**p,"readiness_state_id":4})
                with self.assertRaisesRegex(ValueError,"leaf category"):m.submit({**p,"taxonomy_id":1})
                with m.db() as c:self.assertEqual(c.execute("SELECT COUNT(*) FROM drafts").fetchone()[0],0)
                row=m.submit(p)
                with patch.object(m,"preflight",side_effect=ValueError("Profile deleted")):m.process(row["id"])
                self.assertEqual(m.row(row["id"])["status"],"blocked")
                self.assertEqual(call.call_count,0)
                with self.assertRaises(ValueError):m.retry_rejected(row["id"],p)
                m.retry_rejected(row["id"],{**p,"confirmed_no_draft":True,"state":"active"})
                with self.assertRaises(ValueError):m.retry_rejected(row["id"],{**p,"confirmed_no_draft":True})
                
                with self.assertRaises(m.sqlite3.IntegrityError):m.submit(p)
                m.process(row["id"]);self.assertEqual(m.row(row["id"])["status"],"created");report=m.diagnostics(row["id"]);self.assertNotIn("description",report["fields"]);self.assertNotIn("data",report["images"][0]);self.assertEqual(report["fields"]["taxonomy_id"],11)
                self.assertEqual(call.call_args.args[2]["materials"],["Gold","lab grown diamond"]);self.assertEqual(p["materials"],"Gold, lab-grown diamond");self.assertNotIn("state",call.call_args.args[2]);self.assertTrue(call.call_args.args[0].endswith("/listings"))
                self.assertTrue(inv.call_args.args[0].endswith("/inventory?max_variations_supported=3"))
                with self.assertRaises(ValueError):m.retry_rejected(row["id"],{**p,"confirmed_no_draft":True})
                other=m.submit({**p,"sku":"ERA-2"})
                m.edit(other["id"],status="uncertain",progress="Failed at: Creating Etsy draft",error="Etsy HTTP 400")
                m.retry_rejected(other["id"],{**p,"sku":"ERA-2","confirmed_no_draft":True})
                self.assertEqual(m.row(other["id"])["status"],"queued")
if __name__=="__main__":unittest.main()
