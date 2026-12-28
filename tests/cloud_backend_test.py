import base64, io, importlib.util, json, pathlib, shutil, tempfile, unittest
from unittest.mock import patch
class Bucket:
 def __init__(self):self.objects={}
 def put_object(self,**kw):self.objects[kw["Key"]]=kw["Body"]
 def get_object(self,**kw):return {"Body":io.BytesIO(self.objects[kw["Key"]])}
class CloudTests(unittest.TestCase):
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
    k=next(iter(m.BUCKET.objects));m.BUCKET.objects[k]=b"corrupt"
    with self.assertRaisesRegex(ValueError,"checksum"):m.media_load(stored)
