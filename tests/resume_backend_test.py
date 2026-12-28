import base64,importlib.util,io,json,pathlib,re,shutil,tempfile,time,unittest,urllib.error,urllib.parse as up,sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[1]
def load(folder):
    for name in ("server.py","config.example.json"):shutil.copy(ROOT/"backend"/name,pathlib.Path(folder)/name)
    spec=importlib.util.spec_from_file_location("server_resume",pathlib.Path(folder)/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
class FakeEtsy:
    """Keeps listings in memory. fail maps a call number of "METHOD part" to an exception; "after" fails once the write is done."""
    def __init__(self,m):self.m=m;self.listings={};self.calls=[];self.fail={}
    def request(self,url,method="GET",data=None,headers=None):
        path=up.urlparse(url).path.replace("/v3/application/","");part=path.split("/")[-1];part="listing" if part.isdigit() else part
        key=method+" "+part;self.calls.append(key);planned=self.fail.pop((key,self.calls.count(key)),None)
        if planned and planned[0]=="before":raise planned[1]
        result=self.answer(path,method,data)
        if planned:raise planned[1]
        return result
    def answer(self,path,method,data):
        if path=="seller-taxonomy/nodes":return {"results":[{"id":10,"name":"Jewelry","children":[{"id":11,"name":"Rings","children":[]}]}]}
        if path.endswith("economic-operators"):return {"results":[{"economic_operator_id":7,"operator_name":"Workshop","country_iso":"IN","email":"private@x.invalid"},{"economic_operator_id":8,"operator_name":"EU office","country_iso":"DE"}]}
        if path.endswith("shipping-profiles"):return {"results":[{"shipping_profile_id":2}]}
        if path.endswith("readiness-state-definitions"):return {"results":[{"readiness_state_id":3,"readiness_state":"made_to_order"}]}
        if re.fullmatch(r"shops/10/listings",path):
            if method=="GET":return {"results":[x for x in self.listings.values() if x["state"]=="draft"]}
            b={k:v[0] for k,v in up.parse_qs(data.decode()).items()};lid=100+len(self.listings)
            self.listings[lid]={**b,"listing_id":lid,"shop_id":10,"state":"draft","created_timestamp":int(time.time()),"tags":b["tags"].split(","),"materials":b["materials"].split(","),"is_supply":False,"should_auto_renew":False,"photos":0,"inventory":{"products":[{"sku":"","property_values":[]}]},"videos":[]}
            return self.listings[lid]
        lid=int(re.search(r"listings/(\d+)",path)[1])
        if lid not in self.listings:e=self.m.EtsyHTTPError("Etsy HTTP 404: not found");e.status=404;raise e
        x=self.listings[lid]
        if path.endswith("/images"):
            if method=="POST":x["photos"]+=1
            return {"results":[{"rank":n+1} for n in range(x["photos"])]}
        if path.endswith("/videos"):
            if method=="POST":x["videos"].append({"video_id":1,"video_state":"active"})
            return {"results":x["videos"]}
        if path.endswith("/inventory"):
            if method=="PUT":x["inventory"]=json.loads(data)
            return x["inventory"]
        return x
def outage():return RuntimeError("Etsy HTTP 503: outage")
class ResumeTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);m=self.m=load(self.temp.name);self.etsy=FakeEtsy(m)
        for p in (patch.object(m,"shopid",return_value="10"),patch.object(m,"auth",return_value={}),patch.object(m,"request",self.etsy.request),patch.object(m.time,"sleep")):p.start();self.addCleanup(p.stop)
        photo=dict(kind="original",mime="image/png",data=base64.b64encode(b"\x89PNG\r\n\x1a\n").decode())
        self.p=dict(sku="R-1",category="Rings",title="Diamond Ring",description="Ring",tags=["tag "+str(i) for i in range(13)],materials="Gold",price=100,quantity=1,taxonomy_id=11,shipping_profile_id=2,readiness_state_id=3,who_made="i_did",when_made="made_to_order",confirm=True,images=[photo]*4,video={"mime":"video/mp4","data":base64.b64encode(b"\0\0\0\x18ftypisom0000").decode()},dimensions=["Size"],variants=[dict(sku="R-1-"+s,values=[s],price=100,quantity=1) for s in ("6","7")])
    def run_job(self,**fail):
        id=self.m.submit(self.p)["id"];self.m.process(id);return id,self.m.row(id)
    def resume(self,id):self.assertEqual(self.m.resume(id)["status"],"queued");self.m.process(id);return self.m.row(id)
    def test_resume_after_each_failure(self):
        # Every write is broken once: the draft must be finished on the same listing, without duplicates.
        steps=[("POST images",n) for n in (1,2,4)]+[("POST videos",1),("PUT inventory",1),("GET videos",1),("GET inventory",1)]
        for n,(call,count) in enumerate(steps):
            for when in ("before","after"):
                with self.subTest(call=call,count=count,when=when):
                    self.etsy.__init__(self.m);self.p["sku"]=f"R-{n}-{when}"
                    self.etsy.fail={(call,count):(when,ValueError("stopped"))}
                    id,row=self.run_job();self.assertEqual((row["status"],row["listing_id"]),("uncertain","100"));self.assertIn("Resume draft",row["error"])
                    row=self.resume(id);self.assertEqual((row["status"],row["error"]),("created",""))
                    x=self.etsy.listings[100];self.assertEqual((len(self.etsy.listings),x["photos"],len(x["videos"]),len(x["inventory"]["products"])),(1,4,1,2))
                    self.assertRaises(ValueError,self.m.resume,id)
    def test_photo_outage_is_repaired_without_duplicates(self):
        for when in ("before","after"):
            self.etsy.__init__(self.m);self.p["sku"]="P-"+when;self.etsy.fail={("POST images",2):(when,outage())}
            self.assertEqual(self.run_job()[1]["status"],"created");self.assertEqual(self.etsy.listings[100]["photos"],4)
    def test_manual_changes_in_etsy_are_kept(self):
        for name,change in {"title":lambda x:x.update(title="Mine"),"photos":lambda x:x.update(photos=9),"inventory":lambda x:x.update(inventory={"products":[{"sku":"MINE","property_values":[]}]}),"state":lambda x:x.update(state="active")}.items():
            with self.subTest(name):
                self.etsy.__init__(self.m);self.p["sku"]="M-"+name;self.etsy.fail={("POST images",2):("before",ValueError("stopped"))}
                id,_=self.run_job();change(self.etsy.listings[100]);writes=[c for c in self.etsy.calls if not c.startswith("GET")]
                if name=="state":self.assertRaises(ValueError,self.m.resume,id)
                else:self.assertEqual(self.resume(id)["status"],"uncertain")
                self.assertEqual([c for c in self.etsy.calls if not c.startswith("GET")],writes)
    def test_lost_create_answer(self):
        self.etsy.fail={("POST listings",1):("after",TimeoutError("timed out"))}
        id,row=self.run_job();self.assertEqual((row["status"],row["listing_id"]),("uncertain",None))
        with self.assertRaisesRegex(ValueError,"100"):self.m.release(id)
        self.assertEqual(self.resume(id)["status"],"created");self.assertEqual(len(self.etsy.listings),1)
    def test_release_only_when_gone(self):
        id,row=self.run_job();self.assertEqual(row["status"],"created")
        with self.assertRaisesRegex(ValueError,"still exists"):self.m.release(id)
        with self.assertRaises(self.m.sqlite3.IntegrityError):self.m.submit(self.p)
        self.etsy.fail={("GET listing",self.etsy.calls.count("GET listing")+1):("before",outage())}
        with self.assertRaisesRegex(RuntimeError,"503"):self.m.release(id)
        self.etsy.listings.clear();self.assertEqual(self.m.release(id)["status"],"released")
        self.assertEqual(self.run_job()[1]["status"],"created");self.assertRaises(ValueError,self.m.release,id)
    def test_new_year_does_not_break_verification(self):
        self.m.verify_listing({**{k:self.p[k] for k in ("title","description","taxonomy_id","shipping_profile_id","who_made","tags")},"materials":["Gold"],"when_made":"2020_2027","is_supply":False,"should_auto_renew":False},{**self.p,"when_made":"2020_2026"})
    def test_draft_checks_and_category_reads_are_not_repeated(self):
        self.run_job();calls=self.etsy.calls
        self.assertEqual((calls.count("GET nodes"),calls.count("GET listing")),(1,3))
        # A slow upload is checked again, and a draft that was published meanwhile takes no more photos.
        self.etsy.__init__(self.m);self.p["sku"]="R-2";clock=[0.0]
        real=self.etsy.request
        def slow(url,method="GET",data=None,headers=None):
            result=real(url,method,data,headers)
            if method=="POST" and url.endswith("/images"):clock[0]+=15;self.etsy.listings[100]["state"]="active" if self.etsy.listings[100]["photos"]==2 else "draft"
            return result
        with patch.object(self.m,"request",slow),patch.object(self.m.time,"monotonic",lambda:clock[0]):_,row=self.run_job()
        self.assertEqual((row["status"],self.etsy.listings[100]["photos"]),("uncertain",2));self.assertIn("Write blocked",row["error"])
    def test_eu_product_safety(self):
        self.assertEqual(self.m.operators()[0],{"economic_operator_id":7,"operator_name":"Workshop","country_iso":"IN"})
        self.p.update(gpsr_manufacturer="7",gpsr_responsible="8",gpsr_safety_warnings=" Small parts & chains ")
        _,row=self.run_job();x=self.etsy.listings[100]
        self.assertEqual((row["status"],row["error"]),("created",""))
        self.assertEqual([x.get("gpsr_"+k) for k in ("manufacturer_type","manufacturer_id","responsible_person_type","responsible_person_id","safety_warnings")],["economic_operator","7","economic_operator","8","Small parts & chains"])
        for change,text in (({"gpsr_responsible":"7"},"European Union"),({"gpsr_manufacturer":"9"},"not found"),({"gpsr_manufacturer":"me"},"must be your shop")):
            with self.subTest(text),self.assertRaisesRegex(ValueError,text):self.m.submit({**self.p,"sku":"X-1",**change})
        # Etsy drops a field: the draft is kept and the field is named.
        self.p.update(sku="R-9",gpsr_manufacturer="seller",gpsr_responsible="");real=self.etsy.answer
        def drop(path,method,data):
            x=real(path,method,data)
            if isinstance(x,dict):x.pop("gpsr_manufacturer_type",None)
            return x
        with patch.object(self.etsy,"answer",drop):_,row=self.run_job()
        self.assertEqual(row["status"],"created");self.assertIn("EU product safety fields in Etsy: manufacturer",row["error"])
    def test_clean_up_keeps_history_and_recent_photos(self):
        old,_=self.run_job();self.p["sku"]="R-NEW";new,_=self.run_job()
        with self.m.db() as c:c.execute("UPDATE drafts SET created=created-31*86400 WHERE id=?",(old,))
        def stored(id):
            with self.m.db() as c:return c.execute("SELECT request FROM drafts WHERE id=?",(id,)).fetchone()[0]
        before=stored(old);plan=self.m.clean_up();self.assertEqual((plan["jobs"],plan["done"],stored(old)),(1,False,before));self.assertGreater(plan["bytes"],0)
        self.assertEqual(self.m.clean_up(True)["jobs"],1)
        self.assertNotIn('"data"',stored(old));self.assertIn('"data"',stored(new));self.assertEqual(self.m.clean_up()["jobs"],0)
        self.assertEqual(self.m.row(old)["status"],"created");self.assertEqual(self.m.diagnostics(old)["sku"],"R-1")
        with self.assertRaises(self.m.sqlite3.IntegrityError):self.m.submit({**self.p,"sku":"R-1"})
class RetryTest(unittest.TestCase):
    def test_only_safe_requests_are_repeated(self):
        with tempfile.TemporaryDirectory() as t:
            m=load(t)
            def error(code,after=None):return urllib.error.HTTPError("https://x.invalid",code,"x",{"Retry-After":after} if after else {},io.BytesIO(b"{}"))
            for method,failure,tries in [("GET",lambda:error(503),3),("PUT",lambda:error(502),3),("POST",lambda:error(503),1),("POST",lambda:error(429),3),("GET",lambda:error(429,"900"),1),("GET",lambda:error(400),1),("GET",lambda:urllib.error.URLError("down"),3),("POST",lambda:TimeoutError("slow"),1)]:
                with self.subTest(method+str(failure())),patch.object(m.time,"sleep") as sleep,patch.object(m.ur,"urlopen",side_effect=lambda *a,**k:(_ for _ in ()).throw(failure())) as call:
                    self.assertRaises(Exception,m.request,"https://x.invalid",method);self.assertEqual((call.call_count,sleep.call_count),(tries,tries-1))
if __name__=="__main__":unittest.main()
