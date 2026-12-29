import os, copy, unicodedata, zlib, base64, hashlib, json, re, secrets, sqlite3, threading, time, urllib.parse as up, urllib.request as ur, urllib.error, http.client
from pathlib import Path
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from era_attributes import JEWELRY_CATEGORIES, ATTRIBUTE_NAMES, norm, logical_property, unclear_stones, attribute_choices, value_key, verify_attributes
from era_listing import lengths, inventory, inventory_path, verify_inventory, verify_listing, safety_gaps, normalize_materials, title_problem, valid_tag
from era_updates import STATES, check_text, changed_fields, clean, listing_row, same_text
ROOT=Path(__file__).resolve().parent
CLOUD=os.environ.get("ERA_CLOUD")=="1"
DATA=Path(os.environ.get("RAILWAY_VOLUME_MOUNT_PATH",str(ROOT/"data"))) if CLOUD else ROOT/"data"
if CLOUD and not os.environ.get("RAILWAY_VOLUME_MOUNT_PATH"):raise RuntimeError("Attach persistent Railway volume before starting")
DATA.mkdir(parents=True,exist_ok=True)
CONFIG=ROOT/"config.json"
if not CLOUD and not CONFIG.exists(): CONFIG.write_text((ROOT/"config.example.json").read_text(encoding="utf-8-sig"),encoding="utf-8")
def cfg():
    if CLOUD:return {k:os.environ.get(k.upper(),"") for k in ("etsy_keystring","etsy_shared_secret","etsy_shop_id","etsy_redirect_uri")}
    return json.loads(CONFIG.read_text(encoding="utf-8-sig"))
KEYFILE=DATA/"access.key"
if CLOUD:
    KEY=os.environ.get("ERA_ACCESS_KEY","")
    if len(KEY)<32 or not re.fullmatch(r"[A-Za-z0-9_-]+",KEY):raise RuntimeError("Set ERA_ACCESS_KEY to a random URL-safe secret (32+ characters)")
    if not str(cfg()["etsy_shop_id"]).isdigit():raise RuntimeError("Set ETSY_SHOP_ID to your own shop ID")
else:
    if not KEYFILE.exists(): KEYFILE.write_text(secrets.token_urlsafe(32))
    KEY=KEYFILE.read_text().strip()
DB=DATA/"drafts.sqlite"
@contextmanager
def db():
    c=sqlite3.connect(DB,timeout=15);c.row_factory=sqlite3.Row
    try:
        with c:yield c
    finally:c.close()
with db() as c:
    c.execute("CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,sku TEXT UNIQUE COLLATE NOCASE,status TEXT,request TEXT,listing_id TEXT,error TEXT,progress TEXT,created REAL)")
    c.execute("CREATE TABLE IF NOT EXISTS cloud_backups(id TEXT PRIMARY KEY, sku TEXT UNIQUE COLLATE NOCASE, payload TEXT, updated REAL)")
    c.execute("CREATE TABLE IF NOT EXISTS cloud_settings(id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT)")
    # Every description replaced in Etsy, with the original for restoring it. "original" is written before Etsy is called.
    c.execute("CREATE TABLE IF NOT EXISTS description_updates(id INTEGER PRIMARY KEY AUTOINCREMENT,shop_id TEXT,listing_id TEXT,title TEXT,original TEXT,text TEXT,status TEXT,error TEXT,created REAL)")
    c.execute("UPDATE description_updates SET status='uncertain',error='Server stopped during the update.' WHERE status='writing'")
    c.execute("UPDATE drafts SET status='uncertain',error='Server stopped before the draft was finished. Click Resume draft.',progress='Review manually' WHERE status='writing'")
    # A queued job that already has a listing was waiting to be resumed.
    if CLOUD:c.execute("UPDATE drafts SET status='uncertain',error='Server restarted before the draft was finished. Click Resume draft.',progress='Interrupted' WHERE status='queued' AND listing_id IS NOT NULL")
    if CLOUD:c.execute("UPDATE drafts SET status='blocked',error='Server restarted before write. Check Etsy and explicitly retry.',progress='Interrupted before write' WHERE status='queued'")
LOCK=threading.RLock();TOKEN={};OAUTH={}
# Cloud mode encrypts persisted OAuth state with a dedicated stable secret.
VAULT=None
BUCKET=None
if CLOUD:
    from cryptography.fernet import Fernet
    import boto3
    from botocore.config import Config as S3Config
    VAULT=Fernet(os.environ["ERA_TOKEN_KEY"].encode())
    for name in ("AWS_ENDPOINT_URL","AWS_S3_BUCKET_NAME","AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY"):
        if not os.environ.get(name):raise RuntimeError("Configure private bucket variable "+name)
    if not os.environ["AWS_ENDPOINT_URL"].startswith("https://"):raise RuntimeError("Bucket must use HTTPS")
    BUCKET=boto3.client("s3",endpoint_url=os.environ["AWS_ENDPOINT_URL"],region_name=os.environ.get("AWS_DEFAULT_REGION","auto"),config=S3Config(s3={"addressing_style":os.environ.get("AWS_S3_URL_STYLE","virtual")},connect_timeout=10,read_timeout=45,retries={"max_attempts":2}))
    if (DATA/"oauth.enc").exists():
        try:
            saved=json.loads(VAULT.decrypt((DATA/"oauth.enc").read_bytes()))
            TOKEN.update(saved.get("token",{}));OAUTH.update(saved.get("oauth",{}))
            # Never resume a queue on a different configured shop.
            if str(TOKEN.get("shop",{}).get("shop_id",""))!=cfg()["etsy_shop_id"]:TOKEN.clear()
        except Exception:raise RuntimeError("Cannot decrypt saved Etsy session; restore original ERA_TOKEN_KEY") from None
def persist_session():
    if not CLOUD:return
    with LOCK:
        temp=DATA/"oauth.tmp"
        temp.write_bytes(VAULT.encrypt(json.dumps({"token":TOKEN,"oauth":OAUTH}).encode()))
        os.replace(temp,DATA/"oauth.enc")
# Held while photos are stored and recorded, so a clean-up cannot remove a file that is about to be used.
MEDIA_LOCK=threading.RLock()
def media_save(payload):
    # Never accept object pointers supplied by a client: replace with verified bytes.
    if not CLOUD:return payload
    result=copy.deepcopy(payload)
    for media in [*result.get("images",[]),*([result["video"]] if result.get("video") else [])]:
        raw=raw_video(media) if media.get("mime")=="video/mp4" else raw_image(media)
        digest=hashlib.sha256(raw).hexdigest();key="era/media/"+digest
        BUCKET.put_object(Bucket=os.environ["AWS_S3_BUCKET_NAME"],Key=key,Body=raw,ContentType=media["mime"])
        media.pop("data",None);media["_media_sha256"]=digest
    return result
def media_load(payload):
    result=copy.deepcopy(payload)
    for media in [*result.get("images",[]),*([result["video"]] if result.get("video") else [])]:
        digest=media.pop("_media_sha256",None)
        if digest is None:continue
        if not CLOUD or not re.fullmatch(r"[a-f0-9]{64}",digest):raise ValueError("Invalid stored media reference")
        obj=BUCKET.get_object(Bucket=os.environ["AWS_S3_BUCKET_NAME"],Key="era/media/"+digest)["Body"]
        try:raw=obj.read(15*1024*1024+1)
        finally:obj.close()
        if hashlib.sha256(raw).hexdigest()!=digest:raise ValueError("Stored media checksum mismatch")
        media["data"]=base64.b64encode(raw).decode()
    return result
BASE="https://api.etsy.com/v3/application/"
def decode_response(raw,encoding,limit=65536):
    encoding=(encoding or "").lower()
    # Bounded decompression, including servers that sent gzip without declaring it.
    if encoding=="gzip" or raw.startswith(b"\x1f\x8b"):
        return zlib.decompressobj(16+zlib.MAX_WBITS).decompress(raw,limit)
    if encoding=="deflate":
        try:return zlib.decompressobj().decompress(raw,limit)
        except zlib.error:return zlib.decompressobj(-zlib.MAX_WBITS).decompress(raw,limit)
    return raw

def safe_detail(raw,ctype,encoding,allow_complete):
    try:decoded=decode_response(raw,encoding)
    except Exception:return "Response decompression failed"
    c=cfg()
    secrets_to_remove=[c.get("etsy_keystring"),c.get("etsy_shared_secret"),TOKEN.get("access_token"),TOKEN.get("refresh_token"),KEY]
    def scrub(value):
        if isinstance(value,dict):
            return {str(k)[:60]:("[redacted]" if re.search(r"token|authorization|secret|password|cookie|api.?key|verifier|session|oauth|email|phone|address|credential|client.?id",str(k),re.I) or str(k).lower()=="code" and not isinstance(v,(int,float)) else scrub(v)) for k,v in list(value.items())[:24]}
        if isinstance(value,list):return [scrub(v) for v in value[:24]]
        if isinstance(value,str):
            for secret in secrets_to_remove:
                if secret:value=value.replace(str(secret),"[redacted]")
            value=re.sub(r"https?://[^\s\"']+","[URL]",value)
            value=re.sub(r"[\x00-\x1f\x7f]"," ",value)
            return value[:300]
        return value
    try:
        obj=json.loads(decoded)
        if allow_complete:return json.dumps(scrub(obj),ensure_ascii=False,separators=(",",":"))[:350]
        if isinstance(obj,dict):
            return json.dumps(scrub({k:v for k,v in obj.items() if k in ("error","error_description","message","details","errors","error_code","error_message","error_msg")}),ensure_ascii=False)[:350]
        if isinstance(obj,str):return scrub(obj)
    except Exception:
        if "text/plain" in ctype.lower() and allow_complete:return scrub(decoded.decode("utf-8",errors="replace"))[:300]
        if "json" in ctype.lower():return "JSON parse failed; decoded bytes="+str(len(decoded))+"; prefix type="+("object" if decoded.lstrip().startswith(b"{") else "array" if decoded.lstrip().startswith(b"[") else "other")
    return "No validation detail returned"

class EtsyHTTPError(RuntimeError):
    status=0;retry_after=0
def temporary(e):
    """An outage or lost connection. The request may still have reached Etsy."""
    return isinstance(e,(OSError,http.client.HTTPException)) or bool(re.match(r"Etsy HTTP 50[0234]\b",str(e)))
def retry_wait(e,method,attempt):
    """Seconds until a safe repeat, or None. 429 was not processed; after an outage only GET, PUT and PATCH can be repeated without a duplicate."""
    if attempt>=2:return None
    if getattr(e,"status",0)==429:
        wait=max(e.retry_after,2**attempt);return wait if wait<=20 else None
    return 1.5*2**attempt if temporary(e) and method in ("GET","PUT","PATCH") else None
def request(url,method="GET",data=None,headers=None):
    for attempt in range(3):
        try:return request_once(url,method,data,headers)
        except Exception as e:
            wait=retry_wait(e,method,attempt)
            if wait is None:raise
        time.sleep(wait)
def request_once(url,method,data,headers):
    try:
        with ur.urlopen(ur.Request(url,data=data,headers={"Accept-Encoding":"identity",**(headers or {})},method=method),timeout=30 if method=="GET" else 75) as r:
            return json.loads(decode_response(r.read(),r.headers.get("Content-Encoding",""),32*1024*1024))
    except urllib.error.HTTPError as e:
        raw=e.read(8192);ctype=e.headers.get("Content-Type","unknown");encoding=e.headers.get("Content-Encoding","identity")
        is_create=method=="POST" and bool(re.fullmatch(r"/v3/application/shops/\d+/listings",up.urlparse(url).path))
        detail=safe_detail(raw,ctype,encoding,is_create or (method in ("POST","PUT") and "/listings/" in up.urlparse(url).path))
        trace=[]
        for k in ("x-request-id","x-etsy-request-id","x-amzn-requestid","x-amz-cf-id","cf-ray"):
            v=e.headers.get(k,"")
            if v and re.fullmatch(r"[A-Za-z0-9_=.:-]{1,160}",v):trace.append(k+"="+v)
        meta=f"Content-Type={ctype[:60]}; Content-Encoding={encoding[:25]}; response bytes={len(raw)}; "+(", ".join(trace)[:120] or "no request ID")
        error=EtsyHTTPError(f"Etsy HTTP {e.code}: {detail}; {meta}; Retry-After: {e.headers.get('Retry-After','n/a')}")
        error.status=e.code;after=str(e.headers.get("Retry-After",""));error.retry_after=int(after) if after.isdigit() else 0
        raise error from None

def form(url,method,payload,headers=None):return request(url,method,up.urlencode({k: ",".join(map(str,v)) if isinstance(v,(tuple,list)) else v for k,v in payload.items()}).encode(),{"Content-Type":"application/x-www-form-urlencoded; charset=utf-8","Accept":"application/json",**(headers or {})})
def js(url,method,payload,headers=None):return request(url,method,json.dumps(payload).encode(),{"Content-Type":"application/json",**(headers or {})})
def oauth_begin(redirect):
    c=cfg()
    if not c.get("etsy_keystring") or not c.get("etsy_shared_secret"):raise ValueError("Enter API keystring and shared secret in backend/config.json")
    if redirect!=c.get("etsy_redirect_uri") or not re.fullmatch(r"https://[a-p]{32}\.chromiumapp\.org/etsy",redirect):raise ValueError("Register the exact extension OAuth redirect URI in Etsy and backend/config.json")
    verifier=secrets.token_urlsafe(64);state=secrets.token_urlsafe(32)
    with LOCK:OAUTH.clear();OAUTH[state]=(verifier,redirect,time.time()+600);persist_session()
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return "https://www.etsy.com/oauth/connect?"+up.urlencode({"response_type":"code","client_id":c["etsy_keystring"],"redirect_uri":redirect,"scope":"listings_r listings_w shops_r","state":state,"code_challenge":challenge,"code_challenge_method":"S256"})
def oauth_finish(url):
    q=up.parse_qs(up.urlparse(url).query);state=q.get("state",[""])[0]
    with LOCK:entry=OAUTH.pop(state,None);persist_session()
    if not entry or entry[2]<time.time() or url.split("?")[0]!=entry[1]:raise ValueError("OAuth redirect or state invalid/expired")
    code=q.get("code",[""])[0]
    if not code:raise ValueError("Consent was not approved")
    t=form("https://api.etsy.com/v3/public/oauth/token","POST",{"grant_type":"authorization_code","client_id":cfg()["etsy_keystring"],"redirect_uri":entry[1],"code":code,"code_verifier":entry[0]})
    with LOCK:TOKEN.clear();TOKEN.update(t,expires_at=time.time()+int(t["expires_in"])-60)
    try: return connected_shop()
    except Exception:
        with LOCK:TOKEN.clear();persist_session()
        raise
def auth():
    c=cfg()
    with LOCK:
        if not TOKEN.get("access_token"):raise ValueError("Connect your Etsy shop via OAuth first.")
        if time.time()>TOKEN["expires_at"]:
            t=form("https://api.etsy.com/v3/public/oauth/token","POST",{"grant_type":"refresh_token","client_id":c["etsy_keystring"],"refresh_token":TOKEN["refresh_token"]})
            TOKEN.update(t,expires_at=time.time()+int(t["expires_in"])-60);persist_session()
        return {"x-api-key":c["etsy_keystring"]+":"+c["etsy_shared_secret"],"Authorization":"Bearer "+TOKEN["access_token"]}
def get(path):return request(BASE+path,headers=auth())
# Etsy's category data is the same for every shop and changes rarely. Empty answers are not kept.
CATEGORY_CACHE={}
def category_data(path):
    kept=CATEGORY_CACHE.get(path)
    if kept and time.monotonic()-kept[0]<3600:return kept[1]
    data=get(path)
    if isinstance(data.get("results"),list) and data["results"]:
        if len(CATEGORY_CACHE)>40:CATEGORY_CACHE.clear()
        CATEGORY_CACHE[path]=(time.monotonic(),data)
    return data
def connected_shop():
    h=auth();uid=h["Authorization"].split(" ",1)[1].split(".")[0]
    if not uid.isdigit():raise ValueError("Unable to verify Etsy account owner")
    shop=get("users/"+uid+"/shops")
    if not str(shop.get("shop_id","")).isdigit() or str(shop.get("user_id"))!=uid:raise ValueError("Could not verify the connected shop owner's identity")
    desired=str(cfg().get("etsy_shop_id","")).strip()
    if desired and desired!=str(shop["shop_id"]):raise ValueError("Connected shop does not match configured shop ID")
    with LOCK:TOKEN["shop"]={"shop_id":str(shop["shop_id"]),"shop_name":shop.get("shop_name",""),"currency_code":shop.get("currency_code","")}
    persist_session()
    return TOKEN["shop"]
def shopid():
    auth()
    if not TOKEN.get("shop"): return connected_shop()["shop_id"]
    return TOKEN["shop"]["shop_id"]
def raw_video(v):
    if not isinstance(v,dict) or v.get("mime")!="video/mp4":raise ValueError("Only optional MP4 video is supported")
    raw=base64.b64decode(v["data"],validate=True)
    if not 12<=len(raw)<=15*1024*1024 or raw[4:8]!=b"ftyp":raise ValueError("MP4 video must be valid and at most 15 MB")
    return raw
def video_write(lid,v):
    writable(lid);raw=raw_video(v);boundary=secrets.token_hex(20)
    b=("--"+boundary+'\r\nContent-Disposition: form-data; name="name"\r\n\r\nProduct video\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="video"; filename="product.mp4"\r\nContent-Type: video/mp4\r\n\r\n').encode()+raw+("\r\n--"+boundary+"--\r\n").encode()
    return request(BASE+"shops/"+shopid()+"/listings/"+lid+"/videos","POST",b,{**auth(),"Content-Type":"multipart/form-data; boundary="+boundary})
def raw_image(im):
    m=im.get("mime");raw=base64.b64decode(im["data"],validate=True)
    valid={"image/jpeg":raw[:3]==b"\xff\xd8\xff","image/png":raw[:8]==b"\x89PNG\r\n\x1a\n","image/webp":raw[:4]==b"RIFF" and raw[8:12]==b"WEBP"}
    if not valid.get(m) or not 1<=len(raw)<=8*1024*1024:raise ValueError("Invalid photo type or size")
    if im.get("kind") not in {"original","render","edited","generated","packaging"}:raise ValueError("Missing photo classification")
    if not isinstance(im.get("alt","") or "",str) or len(im.get("alt") or "")>500:raise ValueError("Photo alt text must be at most 500 characters")
    return raw
REFERENCE_ID="4646882900"
def listing_properties(lid):
    # getListingProperties is shop-scoped. The unscoped collection URL returns 404.
    if not str(lid).isdigit():raise ValueError("Invalid listing ID for attributes")
    return get("shops/"+shopid()+"/listings/"+str(lid)+"/properties")
SHOP_CHOICES=(("return_policy_id","policies/return","Return policy"),("shop_section_id","sections","Shop section"))
def apply_shop_choices(p):
    """Optional settings are used only when the connected shop really has them."""
    # Jobs stored by older panels carry these two inside an imported bracelet reference.
    old=p.get("reference_snapshot") if p.get("reference_settings") and p.get("category")=="Bracelets" else None
    for key,path,label in SHOP_CHOICES:
        value=p.get(key) or (old or {}).get(key)
        if not value:continue
        if any(str(r.get(key))==str(value) for r in get("shops/"+shopid()+"/"+path).get("results",[])):p["_"+key]=int(value)
        elif p.get(key):raise ValueError(label+" not found in connected shop. Choose it again under Etsy draft settings.")
EU=set("AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split())
def operators():
    """Manufacturers and EU responsible persons saved in the shop. Their address, email and phone stay in Etsy."""
    return [{k:r.get(k) for k in ("economic_operator_id","operator_name","country_iso")} for r in get("shops/"+shopid()+"/economic-operators").get("results",[])]
def apply_safety(p):
    """Optional EU product safety fields. "seller" is the shop itself, a number is a record saved in Etsy."""
    fields={};rows=None
    for key,name,label in (("gpsr_manufacturer","gpsr_manufacturer","Manufacturer"),("gpsr_responsible","gpsr_responsible_person","EU responsible person")):
        value=str(p.get(key) or "")
        if not value:continue
        if value=="seller":fields[name+"_type"]="seller";continue
        if rows is None:rows=operators()
        found=next((r for r in rows if str(r["economic_operator_id"])==value),None)
        if not found:raise ValueError(label+" not found in connected shop. Choose it again under Etsy settings.")
        if key=="gpsr_responsible" and found["country_iso"] not in EU:raise ValueError("The EU responsible person must have an address in the European Union: "+str(found["operator_name"]))
        fields.update({name+"_type":"economic_operator",name+"_id":int(value)})
    if str(p.get("gpsr_safety_warnings") or "").strip():fields["gpsr_safety_warnings"]=p["gpsr_safety_warnings"].strip()
    if fields:p["_safety"]=fields
def category_properties(taxonomy_id):
    if not str(taxonomy_id).isdigit():raise ValueError("Choose an Etsy category first")
    raw=category_data("seller-taxonomy/nodes/"+str(taxonomy_id)+"/properties?supports_attributes=true").get("results",[])
    if not isinstance(raw,list):raise ValueError("Unexpected Etsy category-property response")
    return raw
def attribute_preview(p):
    """Read-only: what a draft would set, and which variation properties the category offers."""
    q={k:p.get(k) or d for k,d in (("taxonomy_id",""),("category",""),("materials",""),("source_facts",""),("dimensions",[]),("variants",[]),("length_options",[]))}
    raw=category_properties(q["taxonomy_id"])
    matched=taxonomy_attributes(q,raw)
    return {"matched":[{"name":x["property_name"],"values":x["values"]} for x in matched],"gaps":q.get("_attribute_gaps",[]),"variation_properties":[{"name":x.get("display_name") or x.get("name"),"scales":[s.get("display_name") or s.get("name") for s in x.get("scales") or []][:6]} for x in raw if x.get("supports_variations")]}
def taxonomy_attributes(p,raw=None):
    wanted=attribute_choices(p)
    unclear=["gemstone: "+x+" is mentioned, but not stated as the stone. If it is the stone, write \"Gemstone: "+x.title()+"\" in the facts" for x in unclear_stones(p)]
    if not wanted:
        p["_attribute_gaps"]=["No verified structured attribute facts were supplied",*unclear]
        return []
    if raw is None:
        try:raw=category_properties(p["taxonomy_id"])
        except Exception as e:raise ValueError("Could not load Etsy category attributes before draft creation: "+str(e)) from None
    props=[]
    for q in raw:
        key=logical_property(q)
        if key not in wanted or q.get("supports_attributes") is False:continue
        if key in (55,68):
            wanted_number,unit=next(iter(wanted[key])).split(" ")
            scale_names={"inches":{"inches","inch","in"},"cm":{"centimetres","centimeters","cm"},"mm":{"millimetres","millimeters","mm"}}[unit]
            scales=[a for a in q.get("scales") or [] if {norm(a.get("name")),norm(a.get("display_name"))}&scale_names and a.get("scale_id") is not None]
            if len(scales)==1:
                sid=scales[0]["scale_id"]
                for v in q.get("possible_values") or []:
                    try:equal=float(v["name"])==float(wanted_number)
                    except (ValueError,TypeError,KeyError):continue
                    if equal and v.get("value_id") and str(v.get("scale_id"))==str(sid):
                        props.append({"property_id":q["property_id"],"property_name":q.get("display_name") or q.get("name"),"value_ids":[v["value_id"]],"values":[v["name"]],"scale_id":sid,"_numeric_match":next(iter(wanted[key]))})
                        break
            continue
        pairs={}
        for v in (q.get("possible_values") or [])+(q.get("selected_values") or []):
            if isinstance(v,dict) and v.get("value_id") and v.get("name"):pairs[value_key(key,v["name"])]=(v["value_id"],v["name"])
        matches=[pairs[v] for v in sorted(wanted[key]) if v in pairs]
        # Etsy may restrict a property to one value. Do not pick arbitrarily when several verified values are offered.
        maximum=q.get("max_values_allowed")
        if (q.get("is_multivalued") is False and len(matches)>1) or (isinstance(maximum,int) and maximum>0 and len(matches)>maximum):continue
        if matches:props.append({"property_id":q["property_id"],"property_name":q.get("display_name") or q.get("name"),"value_ids":[x[0] for x in matches],"values":[x[1] for x in matches],"scale_id":None})
    # Record unmapped verified values, never silently report a fully verified draft.
    covered={}
    for prop in props:
        key=logical_property(prop);covered.setdefault(key,set()).update([prop["_numeric_match"]] if "_numeric_match" in prop else [value_key(key,x) for x in prop["values"]])
    p["_attribute_gaps"]=[ATTRIBUTE_NAMES[k][0]+": "+", ".join(sorted(vals-covered.get(k,set()))) for k,vals in wanted.items() if vals-covered.get(k,set())]+unclear
    if not raw:p["_attribute_gaps"].append("Etsy returned no supported category attributes")
    return props
def personalization_write(lid,p):
    writable(lid)
    payload={"personalization_questions":[{"question_type":"dropdown","question_text":"Bracelet Length","required":True,"options":[{"label":x} for x in lengths(p)]}]}
    return js(BASE+"shops/"+shopid()+"/listings/"+lid+"/personalization?supports_multiple_personalization_questions=true","POST",payload,auth())
def attributes_write(lid,properties):
    for prop in properties:
        writable(lid)
        payload={k:prop[k] for k in ("value_ids","values","scale_id") if prop.get(k)!=None}
        form(BASE+"shops/"+shopid()+"/listings/"+lid+"/properties/"+str(prop["property_id"]),"PUT",payload,auth())
# The panel stores one value for "2020 or later". Etsy renames it every year, so the current name is read from Etsy's published API description.
RECENT_WHEN_MADE="2020_2026"
WHEN_MADE_CACHE={"value":"","read":0}
def current_when_made(value):
    if not re.fullmatch(r"2020_20\d\d",str(value)):return value
    if time.time()-WHEN_MADE_CACHE["read"]>86400:
        try:
            schema=request("https://www.etsy.com/openapi/generated/oas/3.0.0.json",headers={"User-Agent":"listing-studio"})["paths"]["/v3/application/shops/{shop_id}/listings"]["post"]["requestBody"]["content"]["application/x-www-form-urlencoded"]["schema"]
            WHEN_MADE_CACHE.update(value=next(x for x in schema["properties"]["when_made"]["enum"] if re.fullmatch(r"2020_20\d\d",x)),read=time.time())
        except Exception:pass
    return WHEN_MADE_CACHE["value"] or RECENT_WHEN_MADE
def validate(p):
    if not re.fullmatch(r"[\w.-]{1,80}",str(p.get("sku",""))):raise ValueError("Valid SKU required")
    if p.get("confirm") is not True or not any(i.get("kind")=="original" for i in p.get("images",[])):raise ValueError("For live Etsy drafts, confirm photo eligibility and include a genuine unedited product photo")
    if not 1<=len(p.get("title","").strip())<=140 or not 1<=len(p.get("description","").strip())<=12000:raise ValueError("Valid title and description required")
    if title_problem(p["title"]):raise ValueError(title_problem(p["title"]))
    normalize_materials(p.get("materials",""))
    if re.search(r"\[(?:N|TBD|INSERT[^\]]*)\]",p["description"],re.I):raise ValueError("Remove unresolved description placeholders")
    sku_ct=re.search(r"(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:ctw|ct)(?![a-z])",p["sku"],re.I)
    total=re.search(r"total (?:carat weight|diamond weight|weight)\s*[:–-]?\s*(\d+(?:\.\d+)?)\s*(?:ctw|ct)\b",p["description"],re.I)
    if not total:total=re.search(r"(\d+(?:\.\d+)?)\s*(?:ctw|ct)\s+in total\b",p["description"],re.I)
    if sku_ct and total and float(sku_ct[1])!=float(total[1]):raise ValueError("Description total carat weight conflicts with SKU")
    lengths(p)
    tags=p.get("tags",[])
    if len(tags)!=13 or not all(valid_tag(t) for t in tags) or len({t.lower().strip() for t in tags})!=13:raise ValueError("Exactly 13 distinct Etsy tags required (max 20 chars; no unsupported symbols or commas)")
    for k in ("taxonomy_id","shipping_profile_id","readiness_state_id","quantity"):
        if not str(p.get(k,"")).isdigit() or int(p[k])<1:raise ValueError("Positive "+k+" required")
    for k,_,label in SHOP_CHOICES:
        if p.get(k) and not str(p[k]).isdigit():raise ValueError(label+" must be a numeric ID")
    for k,label in (("gpsr_manufacturer","Manufacturer"),("gpsr_responsible","EU responsible person")):
        if p.get(k) and not re.fullmatch(r"seller|[1-9]\d*",str(p[k])):raise ValueError(label+" must be your shop or a record saved in Etsy")
    if not isinstance(p.get("gpsr_safety_warnings") or "",str) or len(p.get("gpsr_safety_warnings") or "")>5000:raise ValueError("Safety warnings must be at most 5,000 characters")
    if int(p["quantity"])>999:raise ValueError("Listing quantity must be 1-999; enter stock, not price")
    if not 0<float(p.get("price",0))<1e8:raise ValueError("Verified positive listing price required")
    if p.get("who_made") not in ("i_did","collective") or not p.get("when_made"):raise ValueError("Confirm production method. Listings requiring a production partner are not yet supported.")
    if not re.fullmatch(r"made_to_order|2020_20\d\d|2010_2019",str(p.get("when_made"))):raise ValueError("Choose a supported When Made option: Made to Order, 2020 or later, or 2010–2019.")
    images=p.get("images",[])
    if not 1<=len(images)<=20 or sum(len(raw_image(i)) for i in images)>30*1024*1024:raise ValueError("1–20 photos, maximum 30 MB total")
    if p.get("video"):raw_video(p["video"])
    inventory(p)
def preflight(p):
    """Read-only verification of chosen category and actual shop profiles."""
    shop=shopid()
    tree=category_data("seller-taxonomy/nodes")
    def find(rows,parents=()):
        for node in rows:
            path=parents+(str(node.get("name","")),)
            if str(node.get("id"))==str(p["taxonomy_id"]):return node,path
            match=find(node.get("children",[]),path)
            if match:return match
    match=find(tree.get("results",[]))
    issues=[]
    if not match:issues.append("Taxonomy ID not found in Etsy seller taxonomy")
    else:
        node,path=match
        if node.get("children"):issues.append("Choose a specific leaf category, not "+ " / ".join(path))
        if p.get("category") in JEWELRY_CATEGORIES and not any("jewelry" in x.lower() or "jewellery" in x.lower() for x in path):issues.append("Choose a Jewelry category for this product")
    shipping=get("shops/"+shop+"/shipping-profiles")
    if not any(str(r.get("shipping_profile_id"))==str(p["shipping_profile_id"]) for r in shipping.get("results",[])):issues.append("Shipping profile not found in connected shop")
    processing=get("shops/"+shop+"/readiness-state-definitions")
    profile=next((r for r in processing.get("results",[]) if str(r.get("readiness_state_id",r.get("readiness_state_definition_id")))==str(p["readiness_state_id"])),None)
    if not profile:issues.append("Processing profile not found in connected shop")
    elif p["when_made"]=="made_to_order" and profile.get("readiness_state")!="made_to_order":issues.append("When Made is made_to_order but the processing profile is "+str(profile.get("readiness_state"))+". Create/select an actual Made to Order profile if this product is made to order; otherwise correct When Made.")
    if issues:raise ValueError(" | ".join(issues))
    return {"category":" / ".join(match[1]),"processing":profile.get("readiness_state"),"shipping_profile_id":p["shipping_profile_id"]}
def check_draft(lid):
    if not str(lid).isdigit():raise ValueError("Invalid listing ID")
    if str(lid)==REFERENCE_ID:raise ValueError("Reference listing is permanently read-only")
    d=get("listings/"+str(lid))
    if d.get("state")!="draft" or str(d.get("shop_id"))!=shopid():raise ValueError("Write blocked: target is not a draft belonging to your shop")
    CHECKED.clear();CHECKED[str(lid)]=time.monotonic()
    return d
# Photos and attributes are written one right after another, so one check covers the writes of the next 20 seconds.
CHECKED={}
def writable(lid):
    if time.monotonic()-CHECKED.get(str(lid),-60)>20:check_draft(lid)
def create_body(p):
    # Deliberate field allowlist. There is no state, activation, updateListing or publishing operation.
    body={k:p[k] for k in ("quantity","price","who_made","when_made","taxonomy_id","shipping_profile_id","readiness_state_id","title","description","tags")}
    body.update(materials=normalize_materials(p.get("materials","")),type="physical",is_supply="false",should_auto_renew="false")
    if p.get("_return_policy_id"):body["return_policy_id"]=p["_return_policy_id"]
    if p.get("_shop_section_id"):body["shop_section_id"]=p["_shop_section_id"]
    return {**body,**p.get("_safety",{})}
def create(p):
    return form(BASE+"shops/"+shopid()+"/listings","POST",create_body(p),auth())
def image_write(lid,im,rank):
    writable(lid);raw=raw_image(im);boundary=secrets.token_hex(20);suffix={"image/jpeg":".jpg","image/png":".png","image/webp":".webp"}[im["mime"]]
    alt=" ".join(str(im.get("alt") or "").split())
    b=("--"+boundary+'\r\nContent-Disposition: form-data; name="rank"\r\n\r\n'+str(rank)+"\r\n--"+boundary+("\r\nContent-Disposition: form-data; name=\"alt_text\"\r\n\r\n"+alt+"\r\n--"+boundary if alt else "")+'\r\nContent-Disposition: form-data; name="image"; filename="product'+suffix+'"\r\nContent-Type: '+im["mime"]+"\r\n\r\n").encode()+raw+("\r\n--"+boundary+"--\r\n").encode()
    return request(BASE+"shops/"+shopid()+"/listings/"+str(lid)+"/images","POST",b,{**auth(),"Content-Type":"multipart/form-data; boundary="+boundary})
def row(id):
    with db() as c:r=c.execute("SELECT id,sku,status,listing_id,error,progress,created FROM drafts WHERE id=?",(id,)).fetchone()
    if not r:raise ValueError("Draft job not found")
    return dict(r)
def diagnostic_inventory(p):
    try:return inventory(p)
    except (ValueError,KeyError,TypeError) as e:return {"validation_error":str(e)}
def diagnostics(id):
    with db() as c:r=c.execute("SELECT sku,status,listing_id,error,progress,request FROM drafts WHERE id=?",(id,)).fetchone()
    if not r:raise ValueError("Draft job not found")
    p=json.loads(r["request"]);body=create_body(p)
    # No tokens or raw image material. Only listing data needed to diagnose Etsy validation.
    return {"sku":r["sku"],"status":r["status"],"listing_id":r["listing_id"],"stage":r["progress"],"error":r["error"],"method":"POST","path":"/v3/application/shops/{shop_id}/listings","encoding":"application/x-www-form-urlencoded; charset=utf-8","fields_note":"Fields reconstructed using the current serializer; a previous failed attempt may differ.","source_materials":p.get("materials",""),"fields":{k:v for k,v in body.items() if k not in ("description",)},"description_length":len(body["description"]),"inventory_plan":diagnostic_inventory(p),"length_options":p.get("length_options",[]),"expected_attribute_values":{ATTRIBUTE_NAMES[k][0]:sorted(v) for k,v in attribute_choices(p).items()},"matched_attribute_plan":p.get("_attributes",[]),"unmapped_attributes":p.get("_attribute_gaps",[]),"category":p.get("category"),"images":[{"kind":i.get("kind"),"mime":i.get("mime")} for i in p.get("images",[])]}
def edit(id,**fields):
    with db() as c:c.execute("UPDATE drafts SET "+",".join(k+"=?" for k in fields)+" WHERE id=?",(*fields.values(),id))
def prepare(p,step=lambda text:None):
    """Every read-only Etsy check. Returns the payload with shop-bound settings and attributes."""
    step("Validating Etsy category and shop profiles");preflight(p)
    # Do not allow client-provided internal payload keys to bypass these checks.
    p={k:v for k,v in p.items() if not k.startswith("_")}
    p["when_made"]=current_when_made(p["when_made"])
    apply_shop_choices(p);apply_safety(p)
    if p.get("auto_attributes") and p.get("category") in JEWELRY_CATEGORIES:
        step("Matching verified Etsy category attributes")
        p["_attributes"]=taxonomy_attributes(p)
    return p
def submit(p):
    validate(p)
    with db() as c:
        if c.execute("SELECT 1 FROM drafts WHERE sku=?",(p["sku"],)).fetchone():raise sqlite3.IntegrityError("Duplicate SKU")
    # Wrong settings are reported now, before a job exists.
    target=shopid();prepare(p);p={**p,"target_shop_id":target}
    id=secrets.token_hex(12)
    with MEDIA_LOCK,db() as c:c.execute("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?)",(id,p["sku"],"queued",json.dumps(media_save(p)),None,"","Queued",time.time()))
    return row(id)
def retry_rejected(id,p):
    # Only a specific previous create rejection with no returned listing ID, or a
    # job blocked before any external write. All other uncertain states stay locked.
    if p.pop("confirmed_no_draft",False) is not True:raise ValueError("Confirm manually that no corresponding Etsy draft exists")
    validate(p);target=shopid();prepare(p)
    with MEDIA_LOCK,db() as c:
        old=c.execute("SELECT status,sku,listing_id,progress,error,request FROM drafts WHERE id=?",(id,)).fetchone()
        if not old:raise ValueError("Draft job not found")
        eligible=old["status"]=="blocked" or (old["status"]=="uncertain" and old["progress"]=="Failed at: Creating Etsy draft" and "Etsy HTTP 400" in old["error"])
        if not eligible or old["listing_id"] or old["sku"].lower()!=p["sku"].lower() or str(json.loads(old["request"]).get("target_shop_id"))!=target:raise ValueError("Retry blocked: previous job must be a verified rejection without a listing ID, same SKU and same shop")
        # Conditional write prevents duplicate retry submissions.
        cur=c.execute("UPDATE drafts SET status='queued',request=?,error='',progress='Queued after explicit no-draft confirmation' WHERE id=? AND status=? AND listing_id IS NULL",(json.dumps(media_save({**p,"target_shop_id":target})),id,old["status"]))
        if cur.rowcount!=1:raise ValueError("Job state changed; refresh history")
    return row(id)
def find_draft(p,created):
    """The draft of a job whose create response was lost: same title, created after the job, not used by another job."""
    import html
    with db() as c:used={str(r[0]) for r in c.execute("SELECT listing_id FROM drafts WHERE listing_id IS NOT NULL")}|{REFERENCE_ID}
    rows=get("shops/"+shopid()+"/listings?state=draft&limit=100&sort_on=created&sort_order=desc").get("results",[])
    found=[str(r["listing_id"]) for r in rows if str(r["listing_id"]) not in used and html.unescape(str(r.get("title",""))).strip()==p["title"].strip() and int(r.get("created_timestamp") or r.get("creation_timestamp") or 0)>=created-120]
    if len(found)>1:raise ValueError("Several Etsy drafts have this title: "+", ".join(found)+". Delete the extra ones in Etsy first.")
    return found[0] if found else None
def job_request(id):
    with db() as c:r=c.execute("SELECT status,listing_id,request,created,progress FROM drafts WHERE id=?",(id,)).fetchone()
    if not r:raise ValueError("Draft job not found")
    p=json.loads(r["request"])
    if str(p.get("target_shop_id"))!=shopid():raise ValueError("This job belongs to a different Etsy shop")
    return dict(r),p
def resume(id):
    """Continue an unfinished draft on the same Etsy listing. Never creates a listing."""
    job,p=job_request(id)
    if job["status"]!="uncertain":raise ValueError("Only an unfinished draft can be resumed")
    lid=job["listing_id"] or find_draft(p,job["created"])
    if not lid:raise ValueError("Etsy has no draft with this title. Free the SKU, then create the draft again.")
    check_draft(lid)
    with db() as c:
        if c.execute("UPDATE drafts SET status='queued',listing_id=?,error='',progress='Queued to resume' WHERE id=? AND status='uncertain'",(lid,id)).rowcount!=1:raise ValueError("Job state changed; refresh history")
    return row(id)
def release(id):
    """Free the SKU of a job whose Etsy draft no longer exists. The job stays in the history."""
    job,p=job_request(id);lid=job["listing_id"]
    if job["status"] not in ("created","uncertain","blocked"):raise ValueError("Wait until the current draft job finishes")
    if lid:
        try:state=str(get("listings/"+str(lid)).get("state"))
        except RuntimeError as e:
            if getattr(e,"status",0)!=404:raise
            state="removed"
        if state!="removed":raise ValueError("Listing "+str(lid)+" still exists in Etsy (state: "+state+"). Delete it there first.")
    elif job["status"]=="uncertain":
        lid=find_draft(p,job["created"])
        if lid:raise ValueError("Etsy has a draft with this title: "+lid+". Click Resume draft, or delete it in Etsy first.")
    with db() as c:
        if c.execute("UPDATE drafts SET sku=sku||' (freed '||id||')',status='released',error='',progress='No Etsy draft; SKU freed' WHERE id=? AND status=?",(id,job["status"])).rowcount!=1:raise ValueError("Job state changed; refresh history")
    return row(id)
def upload_photo(lid,im,rank):
    for attempt in range(3):
        try:return image_write(lid,im,rank)
        except Exception as e:
            if attempt==2 or not temporary(e):raise
        # The photo may have arrived although the answer was lost.
        time.sleep(1.5*2**attempt)
        if rank in photo_ranks(lid):return
def photo_ranks(lid):
    return sorted(int(x.get("rank",0)) for x in get("listings/"+str(lid)+"/images").get("results",[]))
def finished_parts(lid,p,expected):
    """What an unfinished draft already has. Stops when someone changed it in Etsy, instead of overwriting that work."""
    try:verify_listing(check_draft(lid),p)
    except ValueError as e:raise ValueError("The draft was changed in Etsy, so it was left as it is. Finish it there. "+str(e)) from None
    ranks=photo_ranks(lid)
    if ranks!=list(range(1,len(ranks)+1)) or len(ranks)>len(p["images"]):raise ValueError("The photos were changed in Etsy, so the draft was left as it is. Finish it there.")
    video=bool(p.get("video")) and any(x.get("video_id") and x.get("video_state","active")!="deleted" for x in get("listings/"+str(lid)+"/videos").get("results",[]))
    current=get(inventory_path(lid));products=[x for x in current.get("products",[]) if not x.get("is_deleted")];stocked=False
    if len(products)>1 or any(x.get("sku") or x.get("property_values") for x in products):
        try:verify_inventory(current,expected);stocked=True
        except (ValueError,KeyError,TypeError) as e:raise ValueError("The variations were changed in Etsy, so the draft was left as it is. Finish it there. "+str(e)) from None
    return len(ranks),video,stocked
def process(id):
    with db() as c:r=c.execute("SELECT request,listing_id FROM drafts WHERE id=?",(id,)).fetchone()
    stored=json.loads(r["request"]);lid=r["listing_id"];resuming=started=bool(lid)
    try:
        p=media_load(stored);validate(p)
        if p.get("target_shop_id")!=shopid():raise ValueError("Connected shop changed; draft blocked")
        p=prepare(p,lambda text:edit(id,progress=text));expected_inventory=inventory(p);photos,video,stocked=0,False,False
        if resuming:
            edit(id,progress="Checking the existing draft");photos,video,stocked=finished_parts(lid,p,expected_inventory)
        else:
            edit(id,progress="Creating Etsy draft",request=json.dumps({**p,"images":stored["images"],**({"video":stored["video"]} if stored.get("video") else {})}));started=True
            d=create(p);lid=str(d["listing_id"]);edit(id,listing_id=lid)
            check_draft(lid)
        for rank,im in enumerate(p["images"],1):
            if rank>photos:edit(id,progress=f"Uploading photo {rank}/{len(p['images'])}");upload_photo(lid,im,rank)
        if p.get("video") and not video:
            edit(id,progress="Uploading product video");video_write(lid,p["video"])
        if not stocked:
            edit(id,progress="Setting SKU and inventory");check_draft(lid)
            js(BASE+inventory_path(lid),"PUT",expected_inventory,auth())
        if p.get("_attributes"):
            edit(id,progress="Applying verified product attributes");attributes_write(lid,p["_attributes"])
        if lengths(p):
            edit(id,progress="Setting bracelet length options");personalization_write(lid,p)
        edit(id,progress="Verifying draft")
        actual=check_draft(lid);images=get("listings/"+lid+"/images");inv=get(inventory_path(lid))
        verify_listing(actual,p);verify_inventory(inv,expected_inventory)
        image_rows=images.get("results",[])
        if len(image_rows)!=len(p["images"]) or sorted(int(x.get("rank",0)) for x in image_rows)!=list(range(1,len(p["images"])+1)):raise ValueError("Photo count or rank verification mismatch")
        if p.get("video"):
            videos=get("listings/"+lid+"/videos").get("results",[])
            if not any(x.get("video_id") and x.get("video_state","active")=="active" for x in videos):raise ValueError("Video verification mismatch")
        if p.get("_attributes"):
            verify_attributes(listing_properties(lid).get("results",[]),p["_attributes"])
        if lengths(p):
            questions=get("listings/"+lid+"/personalization").get("personalization_questions",[])
            if not any(q.get("question_text")=="Bracelet Length" and q.get("required") and [o.get("label") for o in q.get("options",[])]==lengths(p) for q in questions):raise ValueError("Bracelet length verification mismatch")
        gaps,safety=p.get("_attribute_gaps"),safety_gaps(actual,p)
        if gaps or safety:
            todo=["Check these attributes in Etsy: "+"; ".join(gaps)[:850]] if gaps else []
            if safety:todo.append("Check the EU product safety fields in Etsy: "+", ".join(safety))
            edit(id,status="created",progress="Draft saved; "+("attribute" if gaps else "product safety")+" review needed",error=". ".join(todo)+". Existing draft retained; do not retry creation.")
        else:edit(id,status="created",progress="Verified Etsy draft",error="")
    except Exception as e:
        phase=row(id)["progress"]
        edit(id,status="uncertain" if started else "blocked",progress="Failed at: "+phase,error=("Draft "+str(row(id)["listing_id"])+" exists in Etsy but is not finished. Click Resume draft. Cause: " if row(id)["listing_id"] else "Etsy may have created the draft. Cause: " if started else "")+str(e)[:900])
def worker():
    while True:
        with db() as c:r=c.execute("SELECT id FROM drafts WHERE status='queued' ORDER BY created LIMIT 1").fetchone()
        if r:
            # Jobs queued while backend restarted must not execute without fresh authorization.
            if not TOKEN.get("shop"):time.sleep(.5);continue
            id=r["id"];edit(id,status="writing");process(id)
        else:time.sleep(.3)
def cloud_backup_save(j):
    if not CLOUD:raise ValueError("Cloud backup requires the Railway backend")
    id=str(j.get("id",""));product=j.get("product",{});sku=str(product.get("sku",""))
    if not re.fullmatch(r"[a-f0-9-]{36}",id) or not re.fullmatch(r"[\w.-]{1,80}",sku):raise ValueError("Invalid backup identity")
    if not 1<=len(product.get("images",[]))<=20 or sum(len(raw_image(i)) for i in product["images"])>30*1024*1024:raise ValueError("Invalid backup photos")
    if product.get("video"):raw_video(product["video"])
    # This is an inert snapshot; no incoming backup can enqueue a draft.
    stored={k:j[k] for k in ("id","product","result","details","target","etsyDetails","etsyJob","created","updated","status","error","usage","generationMode","skuNorm") if k in j}
    with MEDIA_LOCK,db() as c:
        stored["product"]=media_save(product)
        old=c.execute("SELECT id FROM cloud_backups WHERE sku=?",(sku,)).fetchone()
        if old and old["id"]!=id:raise ValueError("Another backup already uses this SKU; nothing replaced")
        c.execute("INSERT INTO cloud_backups VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated",(id,sku,json.dumps(stored),time.time()))
    return {"saved":id}
def cloud_backup_load(id):
    with db() as c:r=c.execute("SELECT payload FROM cloud_backups WHERE id=?",(id,)).fetchone()
    if not r:raise ValueError("Cloud backup not found")
    j=json.loads(r[0]);j["product"]=media_load(j["product"]);return j
def migrate_job(r):
    if not CLOUD:raise ValueError("Migration target must be cloud")
    id=str(r.get("id",""));sku=str(r.get("sku",""));p=json.loads(r["request"]) if isinstance(r.get("request"),str) else r["request"]
    if not re.fullmatch(r"[a-f0-9]{24}",id) or not re.fullmatch(r"[\w.-]{1,80}",sku) or sku!=p.get("sku") or str(p.get("target_shop_id"))!=cfg()["etsy_shop_id"]:raise ValueError("Migration rejected: invalid identity or different Etsy shop")
    with db() as c:
        old=c.execute("SELECT id,sku FROM drafts WHERE id=? OR sku=?",(id,sku)).fetchone()
        if old:
            if old["id"]==id and old["sku"].lower()==sku.lower():return {"skipped":id}
            raise ValueError("Migration conflict: SKU or job already exists; no overwrite")
    status=r.get("status");lid=r.get("listing_id")
    if lid is not None and not str(lid).isdigit():raise ValueError("Invalid historical listing ID")
    if status not in ("created","blocked","uncertain","queued","writing"):raise ValueError("Invalid historical job status")
    progress=str(r.get("progress", ""));error=str(r.get("error", ""))
    if status in ("queued","writing"):
        status="uncertain";progress="Imported interrupted job";error="Review Etsy draft history manually; this migration never queues work."
    if p.get("cleaned"):
        # The older backend already removed these photos. Only the history moves.
        with db() as c:c.execute("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?)",(id,sku,status if status in ("created","blocked") else "uncertain",json.dumps(p),lid,error[:1200],progress[:200],float(r["created"])))
        return {"imported":id}
    # Bound media before writing to the private bucket; historical payload need not meet new Etsy rules.
    if len(p.get("images",[]))>20 or sum(len(raw_image(i)) for i in p.get("images",[]))>30*1024*1024:raise ValueError("Invalid historical media")
    if p.get("video"):raw_video(p["video"])
    with MEDIA_LOCK,db() as c:c.execute("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?)",(id,sku,status,json.dumps(media_save(p)),lid,error[:1200],progress[:200],float(r["created"])))
    return {"imported":id}
# Descriptions of existing listings. This is the only write outside of drafts, and it sends no field but the description.
PAGE=100
def listing_page(state,offset):
    path="shops/"+shopid()+"/listings?state="+STATES[state]+"&limit="+str(PAGE)+"&offset="+str(int(offset))+"&includes="
    try:data=get(path+"Inventory,Personalization")
    except EtsyHTTPError as e:
        if e.status!=400:raise
        data=get(path+"Inventory")
    rows=[r for r in data.get("results",[]) if str(r.get("listing_id"))!=REFERENCE_ID]
    return {"count":int(data.get("count") or 0),"next":int(offset)+PAGE if int(offset)+PAGE<int(data.get("count") or 0) and data.get("results") else None,"results":[listing_row(r) for r in rows]}
UPDATE_LOCK=threading.Lock()
def update_row(id):
    with db() as c:r=c.execute("SELECT id,listing_id,title,original,text,status,error,created FROM description_updates WHERE id=? AND shop_id=?",(id,shopid())).fetchone()
    if not r:raise ValueError("Description update not found")
    return dict(r)
def set_update(id,status,error=""):
    with db() as c:c.execute("UPDATE description_updates SET status=?,error=? WHERE id=?",(status,error[:500],id))
def update_history():
    with db() as c:return [dict(r) for r in c.execute("SELECT id,listing_id,title,status,error,created FROM description_updates WHERE shop_id=? AND status IN ('updated','restored','uncertain') ORDER BY id DESC LIMIT 500",(shopid(),))]
def own_listing(lid):
    if not re.fullmatch(r"[1-9]\d{0,18}",str(lid)):raise ValueError("Invalid listing ID")
    if str(lid)==REFERENCE_ID:raise ValueError("Reference listing is permanently read-only")
    with db() as c:
        if c.execute("SELECT 1 FROM drafts WHERE listing_id=? AND status IN ('queued','writing','uncertain')",(str(lid),)).fetchone():raise ValueError("This draft is not finished yet. Open the product and click Resume draft first.")
    d=get("listings/"+str(lid))
    if str(d.get("shop_id"))!=shopid():raise ValueError("Write blocked: the listing does not belong to your shop")
    if d.get("state") not in STATES.values():raise ValueError("Write blocked: the listing status is "+str(d.get("state")))
    return d
def write_description(id,before,text,done):
    """Sends the description alone and checks that Etsy kept it and changed nothing else."""
    lid=str(before["listing_id"])
    try:
        after=form(BASE+"shops/"+shopid()+"/listings/"+lid,"PATCH",{"description":text},auth())
        if not same_text(after.get("description"),text):after=get("listings/"+lid)
    except Exception as e:
        # After a lost answer the text may have arrived. Trying again settles it, because the text is compared first.
        set_update(id,"uncertain" if temporary(e) else "failed",str(e));raise
    if not same_text(after.get("description"),text):
        set_update(id,"uncertain","Etsy returned a different text");raise ValueError("Etsy did not keep the new description. Check the listing in Etsy.")
    other=changed_fields(before,after)
    # The answer to an update can be shaped differently, so a difference is only reported after reading the listing again.
    if other:
        try:other=changed_fields(before,get("listings/"+lid))
        except Exception:pass
    note="Also different in Etsy now: "+", ".join(other)+". The update sent only the description; check the listing." if other else ""
    set_update(id,done,note)
    return {"id":id,"listing_id":lid,"status":done,"note":note}
def update_description(p):
    if p.get("confirm") is not True:raise ValueError("Approve the description before it is sent to Etsy")
    text=check_text(p.get("description"));lid=str(p.get("listing_id"))
    with UPDATE_LOCK:
        now=own_listing(lid);original=clean(now.get("description"))
        if same_text(original,text):
            # An earlier try arrived although its answer was lost.
            with db() as c:r=c.execute("SELECT id,text FROM description_updates WHERE listing_id=? AND shop_id=? ORDER BY id DESC LIMIT 1",(lid,shopid())).fetchone()
            known=r["id"] if r and same_text(r["text"],text) else None
            if known:set_update(known,"updated")
            return {"id":known,"listing_id":lid,"status":"updated","note":""}
        if not same_text(original,p.get("expected")):raise ValueError("The description was changed in Etsy after it was loaded, so it was left as it is. Load the listings again.")
        with db() as c:id=c.execute("INSERT INTO description_updates(shop_id,listing_id,title,original,text,status,error,created) VALUES(?,?,?,?,?,'writing','',?)",(shopid(),lid,clean(now.get("title")),original,text,time.time())).lastrowid
        return write_description(id,now,text,"updated")
def restore_description(id):
    """Puts the stored original back, unless someone changed the text in Etsy meanwhile."""
    with UPDATE_LOCK:
        r=update_row(id);now=own_listing(r["listing_id"])
        if same_text(now.get("description"),r["original"]):
            set_update(id,"restored");return {"id":id,"listing_id":r["listing_id"],"status":"restored","note":"","description":r["original"]}
        if r["status"] not in ("updated","uncertain") or not same_text(now.get("description"),r["text"]):raise ValueError("The description was changed in Etsy after this update, so it was left as it is. Restore the newer update first, or copy the original.")
        try:return {**write_description(id,now,r["original"],"restored"),"description":r["original"]}
        except Exception as e:
            if not temporary(e):set_update(id,"updated")
            raise
CLEAN_DAYS=30
def clean_up(confirm=False):
    """Removes the photos of drafts finished more than 30 days ago. History, SKU protection, backups and Etsy are not touched.
    Without confirm it only counts."""
    now=time.time();jobs=0;size=0;files=0
    with MEDIA_LOCK:
        with db() as c:ids=[r[0] for r in c.execute("SELECT id FROM drafts WHERE status IN ('created','released') AND created<?",(now-CLEAN_DAYS*86400,))]
        used=set();old=set()
        for id in ids:
            with db() as c:p=json.loads(c.execute("SELECT request FROM drafts WHERE id=?",(id,)).fetchone()[0])
            if p.get("cleaned"):continue
            media=[*p.get("images",[]),*([p["video"]] if p.get("video") else [])];jobs+=1;old.add(id)
            size+=sum(len(m.get("data",""))*3//4 for m in media)
            if confirm:
                for m in media:m.pop("data",None);m.pop("_media_sha256",None)
                p["cleaned"]=True
                with db() as c:c.execute("UPDATE drafts SET request=? WHERE id=? AND status IN ('created','released')",(json.dumps(p),id))
        if CLOUD:
            with db() as c:
                for query in ("SELECT id,request FROM drafts","SELECT id,payload FROM cloud_backups"):
                    for r in c.execute(query):
                        if query.endswith("drafts") and r[0] in old:continue
                        used.update(re.findall(r'"_media_sha256": ?"([a-f0-9]{64})"',r[1]))
            bucket=os.environ["AWS_S3_BUCKET_NAME"];token=None;loose=[]
            while True:
                part=BUCKET.list_objects_v2(Bucket=bucket,Prefix="era/media/",**({"ContinuationToken":token} if token else {}))
                loose+=[(o["Key"],o["Size"]) for o in part.get("Contents",[]) if o["Key"].split("/")[-1] not in used and now-o["LastModified"].timestamp()>86400]
                token=part.get("NextContinuationToken")
                if not token:break
            files=len(loose);size=sum(x[1] for x in loose)
            if confirm:
                for key,_ in loose:BUCKET.delete_object(Bucket=bucket,Key=key)
    if confirm and jobs and not CLOUD:
        # SQLite gives the space back only after this.
        c=sqlite3.connect(DB,timeout=15,isolation_level=None)
        try:c.execute("VACUUM")
        except sqlite3.OperationalError:pass
        finally:c.close()
    return {"jobs":jobs,"files":files,"bytes":size,"done":confirm}
class H(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def origin(self):
        o=self.headers.get("Origin","")
        if CLOUD:
            allowed=up.urlparse(cfg().get("etsy_redirect_uri","")).hostname or ""
            return o if re.fullmatch(r"[a-p]{32}\.chromiumapp\.org",allowed) and o=="chrome-extension://"+allowed.split(".")[0] else ""
        return o if re.fullmatch(r"chrome-extension://[a-p]{32}",o) else ""
    def out(self,status,obj):
        b=json.dumps(obj,ensure_ascii=False).encode();self.send_response(status)
        if self.origin():self.send_header("Access-Control-Allow-Origin",self.origin())
        self.send_header("Content-Type","application/json");self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(b)));self.end_headers();self.wfile.write(b)
    def do_OPTIONS(self):
        self.send_response(204)
        if self.origin():self.send_header("Access-Control-Allow-Origin",self.origin())
        self.send_header("Access-Control-Allow-Headers","Content-Type, X-Studio-Key");self.send_header("Access-Control-Allow-Methods","GET,POST,OPTIONS");self.end_headers()
    def do_GET(self):self.route("GET")
    def do_POST(self):self.route("POST")
    def route(self,method):
        try:
            if method=="GET" and self.path=="/health":return self.out(200,{"ok":True})
            if self.headers.get("Origin") and not self.origin():return self.out(403,{"error":"Extension origin not allowed"})
            if not secrets.compare_digest(self.headers.get("X-Studio-Key",""),KEY):return self.out(401,{"error":"Invalid backend access key"})
            path=up.urlparse(self.path).path;n=int(self.headers.get("Content-Length","0"))
            if n<0 or n>64*1024*1024:return self.out(413,{"error":"Request too large"})
            p=json.loads(self.rfile.read(n)) if n else {}
            if method=="GET" and path=="/status":return self.out(200,{"connected":bool(TOKEN.get("shop")),"shop":TOKEN.get("shop"),"cloud":CLOUD,"storage":"private bucket + persistent SQLite" if CLOUD else "local SQLite","configured":bool(cfg().get("etsy_keystring") and cfg().get("etsy_shared_secret") and cfg().get("etsy_redirect_uri"))})
            if method=="POST" and path=="/oauth/begin":
                with db() as c:
                    if c.execute("SELECT 1 FROM drafts WHERE status='writing' LIMIT 1").fetchone():raise ValueError("Wait until current draft write finishes before reauthorizing.")
                return self.out(200,{"url":oauth_begin(p["redirect"])})
            if method=="POST" and path=="/oauth/finish":return self.out(200,{"shop":oauth_finish(p["url"])})
            if CLOUD and method=="POST" and path=="/migration/job":return self.out(200,migrate_job(p))
            if CLOUD and method=="POST" and path=="/backups":return self.out(200,cloud_backup_save(p))
            if CLOUD and method=="GET" and path=="/backups":
                with db() as c:rows=[dict(r) for r in c.execute("SELECT id,sku,updated FROM cloud_backups ORDER BY updated DESC")]
                return self.out(200,rows)
            if CLOUD and method=="GET" and re.fullmatch(r"/backups/[a-f0-9-]{36}",path):return self.out(200,cloud_backup_load(path.split("/")[-1]))
            if CLOUD and path=="/backup-settings":
                with db() as c:
                    if method=="POST":
                        settings={k:p[k] for k in ("mode","model","saleDefaults","etsyDefaults","productTemplates","usualSizes") if k in p}
                        if len(json.dumps(settings))>256*1024:raise ValueError("Settings backup too large")
                        c.execute("INSERT INTO cloud_settings VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",(json.dumps(settings),));return self.out(200,{"saved":True})
                    r=c.execute("SELECT payload FROM cloud_settings WHERE id=1").fetchone();return self.out(200,json.loads(r[0]) if r else {})
            if method=="GET" and path=="/taxonomy":return self.out(200,category_data("seller-taxonomy/nodes"))
            if method=="GET" and path=="/shipping":return self.out(200,get("shops/"+shopid()+"/shipping-profiles"))
            if method=="GET" and path=="/processing":return self.out(200,get("shops/"+shopid()+"/readiness-state-definitions"))
            if method=="GET" and path=="/return-policies":return self.out(200,get("shops/"+shopid()+"/policies/return"))
            if method=="GET" and path=="/economic-operators":return self.out(200,{"results":operators()})
            if method=="GET" and path=="/sections":return self.out(200,get("shops/"+shopid()+"/sections"))
            if method=="GET" and re.fullmatch(r"/listings/(%s)/\d{1,6}"%"|".join(STATES),path):return self.out(200,listing_page(*path.split("/")[2:]))
            if method=="POST" and path=="/listings/description":return self.out(200,update_description(p))
            if method=="GET" and path=="/listings/updates":return self.out(200,update_history())
            if method=="GET" and re.fullmatch(r"/listings/updates/\d{1,9}",path):return self.out(200,update_row(int(path.split("/")[-1])))
            if method=="POST" and re.fullmatch(r"/listings/updates/\d{1,9}/restore",path):return self.out(200,restore_description(int(path.split("/")[3])))
            if method=="POST" and path=="/cleanup":return self.out(200,clean_up(p.get("confirm") is True))
            if method=="POST" and path=="/attributes/preview":return self.out(200,attribute_preview(p))
            if method=="POST" and path=="/drafts":return self.out(201,submit(p))
            if method=="POST" and re.fullmatch(r"/drafts/[a-f0-9]{24}/retry",path):return self.out(200,retry_rejected(path.split("/")[2],p))
            if method=="POST" and re.fullmatch(r"/drafts/[a-f0-9]{24}/resume",path):return self.out(200,resume(path.split("/")[2]))
            if method=="POST" and re.fullmatch(r"/drafts/[a-f0-9]{24}/release",path):return self.out(200,release(path.split("/")[2]))
            if method=="GET" and re.fullmatch(r"/drafts/[a-f0-9]{24}/diagnostics",path):return self.out(200,diagnostics(path.split("/")[2]))
            if method=="GET" and re.fullmatch(r"/drafts/[a-f0-9]{24}",path):return self.out(200,row(path.split("/")[-1]))
            if method=="GET" and path=="/drafts":
                with db() as c: results=[dict(r) for r in c.execute("SELECT id,sku,status,listing_id,error,progress,created FROM drafts ORDER BY created DESC")]
                return self.out(200,results)
            return self.out(404,{"error":"Route unavailable"})
        except sqlite3.IntegrityError:self.out(409,{"error":"SKU already has a backend draft job. Check draft history; duplicate creation blocked."})
        except Exception as e:self.out(429 if getattr(e,"status",0)==429 else 400,{"error":str(e)[:500]})
if __name__=="__main__":
    threading.Thread(target=worker,daemon=True).start()
    if CLOUD:
        print("ERA cloud draft API ready; secrets never logged. No publishing operations exist.",flush=True)
        ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),H).serve_forever()
    else:
        print("ERA Etsy draft service: http://127.0.0.1:8765\nLocal access key (enter in extension Settings):",KEY,flush=True)
        ThreadingHTTPServer(("127.0.0.1",8765),H).serve_forever()
