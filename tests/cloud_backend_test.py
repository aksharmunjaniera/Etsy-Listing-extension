import base64, datetime, io, importlib.util, json, pathlib, shutil, tempfile, unittest, sys
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"backend"))
from unittest.mock import patch
class Bucket:
 def __init__(self):self.objects={};self.old=set()
 def put_object(self,**kw):self.objects[kw["Key"]]=kw["Body"];self.old.discard(kw["Key"])
 def delete_object(self,**kw):del self.objects[kw["Key"]]
 def list_objects_v2(self,**kw):
  keys=sorted(self.objects);n=int(kw.get("ContinuationToken",0));now=datetime.datetime.now(datetime.timezone.utc)
  return {"Contents":[{"Key":k,"Size":len(self.objects[k]),"LastModified":now-datetime.timedelta(days=9 if k in self.old else 0)} for k in keys[n:n+1]],**({"NextContinuationToken":str(n+1)} if n+1<len(keys) else {})}
 def get_object(self,**kw):return {"Body":io.BytesIO(self.objects[kw["Key"]])}
class CloudTests(unittest.TestCase):
 def test_image_contains_every_backend_module(self):
  root=pathlib.Path(__file__).resolve().parents[1];copied=(root/"Dockerfile").read_text(encoding="utf-8")
  for module in ("server",*(p.stem for p in (root/"backend").glob("era_*.py"))):self.assertIn("backend/"+module+".py",copied)
 def test_media_roundtrip_history_and_backup(self):
  src=pathlib.Path(__file__).resolve().parents[1]/"backend"
  with tempfile.TemporaryDirectory() as t:
   root=pathlib.Path(t)
   for n in ("server.py","config.example.json"):shutil.copy(src/n,root/n)
   spec=importlib.util.spec_from_file_location("cloud_test_server",root/"server.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
   raw=b"\x89PNG\r\n\x1a\n";photo={"kind":"original","mime":"image/png","data":base64.b64encode(raw).decode()}
   payload={"sku":"ERA-TEST","images":[photo],"target_shop_id":"10"}
   backup={"id":"12345678-1234-1234-1234-123456789abc","product":payload}
   with patch.object(m,"CLOUD",True),patch.object(m,"BUCKET",Bucket()),patch.object(m,"cfg",return_value={"etsy_shop_id":"10"}),patch.dict(m.os.environ,{"AWS_S3_BUCKET_NAME":"mock"}):
    stored=m.media_save(payload);self.assertNotIn("data",stored["images"][0]);self.assertEqual(m.media_load(stored),payload)
    m.cloud_backup_save(backup);self.assertEqual(m.cloud_backup_load(backup["id"])["product"],payload)
    history={"id":"a"*24,"sku":"ERA-TEST","request":json.dumps(payload),"status":"writing","listing_id":None,"created":1}
    self.assertIn("imported",m.migrate_job(history));self.assertEqual(m.row("a"*24)["status"],"uncertain")
    self.assertIn("skipped",m.migrate_job(history))
    with self.assertRaisesRegex(ValueError,"different Etsy shop"):m.migrate_job({**history,"request":json.dumps({**payload,"target_shop_id":"999"})})
    with m.db() as c:self.assertNotIn(photo["data"],c.execute("SELECT request FROM drafts").fetchone()[0])
    # Clean-up: only files that no draft and no backup uses, and that are older than a day.
    png=lambda n:{"kind":"original","mime":"image/png","data":base64.b64encode(raw+bytes([n])).decode()}
    done={"sku":"ERA-DONE","images":[png(1)],"target_shop_id":"10"};m.migrate_job({"id":"b"*24,"sku":"ERA-DONE","request":done,"status":"created","listing_id":"5","created":1})
    m.media_save({"images":[png(2)]});used=set(m.media_save(payload)["images"][0].values());m.BUCKET.old=set(m.BUCKET.objects);m.media_save({"images":[png(3)]})
    self.assertEqual((m.clean_up()["files"],len(m.BUCKET.objects)),(2,4));m.clean_up(True)
    self.assertEqual(len(m.BUCKET.objects),2);self.assertTrue(any(k.split("/")[-1] in used for k in m.BUCKET.objects))
    self.assertEqual(m.cloud_backup_load(backup["id"])["product"],payload);self.assertEqual(m.row("b"*24)["status"],"created")
    # A job cleaned by the local backend can still be moved to the cloud.
    self.assertIn("imported",m.migrate_job({"id":"c"*24,"sku":"ERA-OLD","request":{"sku":"ERA-OLD","images":[{"kind":"original","mime":"image/png"}],"cleaned":True,"target_shop_id":"10"},"status":"created","listing_id":"6","created":1}))
    k="era/media/"+stored["images"][0]["_media_sha256"];m.BUCKET.objects[k]=b"corrupt"
    with self.assertRaisesRegex(ValueError,"checksum"):m.media_load(stored)
