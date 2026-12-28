import os, copy, unicodedata, zlib, base64, hashlib, json, re, secrets, sqlite3, threading, time, urllib.parse as up, urllib.request as ur, urllib.error, http.client
from pathlib import Path
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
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
    """Seconds until a safe repeat, or None. 429 was not processed; after an outage only GET and PUT can be repeated without a duplicate."""
    if attempt>=2:return None
    if getattr(e,"status",0)==429:
        wait=max(e.retry_after,2**attempt);return wait if wait<=20 else None
    return 1.5*2**attempt if temporary(e) and method in ("GET","PUT") else None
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
    check_draft(lid);raw=raw_video(v);boundary=secrets.token_hex(20)
    b=("--"+boundary+'\r\nContent-Disposition: form-data; name="name"\r\n\r\nProduct video\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="video"; filename="product.mp4"\r\nContent-Type: video/mp4\r\n\r\n').encode()+raw+("\r\n--"+boundary+"--\r\n").encode()
    return request(BASE+"shops/"+shopid()+"/listings/"+lid+"/videos","POST",b,{**auth(),"Content-Type":"multipart/form-data; boundary="+boundary})
def raw_image(im):
    m=im.get("mime");raw=base64.b64decode(im["data"],validate=True)
    valid={"image/jpeg":raw[:3]==b"\xff\xd8\xff","image/png":raw[:8]==b"\x89PNG\r\n\x1a\n","image/webp":raw[:4]==b"RIFF" and raw[8:12]==b"WEBP"}
    if not valid.get(m) or not 1<=len(raw)<=8*1024*1024:raise ValueError("Invalid photo type or size")
    if im.get("kind") not in {"original","render","edited","generated","packaging"}:raise ValueError("Missing photo classification")
    return raw
REFERENCE_ID="4646882900"
def listing_properties(lid):
    # getListingProperties is shop-scoped. The unscoped collection URL returns 404.
    if not str(lid).isdigit():raise ValueError("Invalid listing ID for attributes")
    return get("shops/"+shopid()+"/listings/"+str(lid)+"/properties")
def reference_read(label,fn):
    try:return fn()
    except Exception as e:raise RuntimeError("Reference import - "+label+": "+str(e)) from None
def reference_settings():
    """Only read reference metadata; do not fetch any photo binary, price or description."""
    d=reference_read("listing metadata",lambda:get("listings/"+REFERENCE_ID))
    if str(d.get("shop_id"))!=shopid():raise ValueError("Reference listing is not owned by the connected shop")
    inv=reference_read("listing inventory",lambda:get(inventory_path(REFERENCE_ID)))
    readiness={str(o["readiness_state_id"]) for product in inv.get("products",[]) for o in product.get("offerings",[]) if o.get("readiness_state_id")}
    if len(readiness)>1:raise ValueError("Reference has multiple processing profiles; select manually instead")
    readiness_id=next(iter(readiness),d.get("readiness_state_id"))
    try:props=reference_read("shop listing attributes",lambda:listing_properties(REFERENCE_ID)).get("results",[])
    except RuntimeError as e:
        if "HTTP 404" not in str(e):raise
        props=[]
    # Only structured, non-occasion/recipient product attributes with actual value IDs.
    permitted={357,743,744,308,186,745,359,358}
    attributes=[{k:x.get(k) for k in ("property_id","property_name","value_ids","values","scale_id")} for x in props if logical_property(x) in permitted and x.get("value_ids") and x.get("values") and len(x["value_ids"])==len(x["values"])]
    return {"listing_id":REFERENCE_ID,"shop_id":shopid(),"taxonomy_id":d.get("taxonomy_id"),"shipping_profile_id":d.get("shipping_profile_id"),"readiness_state_id":readiness_id,"return_policy_id":d.get("return_policy_id"),"shop_section_id":d.get("shop_section_id"),"attributes":attributes}
def apply_reference(p):
    if p.get("reference_attributes") and not p.get("reference_settings"):raise ValueError("Import reference settings before applying its attributes")
    if not p.get("reference_settings"):return
    # Legacy UI attached the reference to every category. Never read or inherit
    # its attributes/settings for a nonmatching product.
    snapshot=p.get("reference_snapshot") or {}
    if p.get("category")!="Bracelets" or (snapshot.get("taxonomy_id") is not None and str(snapshot["taxonomy_id"])!=str(p["taxonomy_id"])):
        if p.get("reference_attributes"):raise ValueError("Reference attributes require the exact matching bracelet category")
        return
    if str(p.get("reference_shop"))!=shopid():raise ValueError("Reference settings belong to a different shop")
    ref=reference_settings()
    if p.get("reference_snapshot")!=ref:raise ValueError("Reference settings changed; re-import in Settings before creating a draft")
    # Copy only valid existing same-shop policy, not price, SKU, production classification or photos.
    if ref.get("return_policy_id"):p["_return_policy_id"]=ref["return_policy_id"]
    if str(ref["taxonomy_id"])!=str(p["taxonomy_id"]):raise ValueError("Reference taxonomy changed; re-import settings")
    if ref.get("shop_section_id"):p["_shop_section_id"]=ref["shop_section_id"]
    if p.get("reference_attributes"):
        if p.get("category")!="Bracelets" or str(ref["taxonomy_id"])!=str(p["taxonomy_id"]):raise ValueError("Reference attributes require the exact matching bracelet category")
        if not ref["attributes"]:return
        p["_attributes"]=select_attributes(p,ref["attributes"])
JEWELRY_CATEGORIES=("Rings","Earrings","Bracelets","Bangles","Necklaces","Pendants","Chains")
# Which qualified measurements ("chain length") describe the listed item itself.
DIMENSION_WORDS={"Rings":{"band","ring"},"Earrings":{"drop","earring","hoop"},"Bracelets":{"bracelet"},"Bangles":{"bangle","bracelet"},"Necklaces":{"necklace","chain"},"Pendants":{"pendant"},"Chains":{"chain"}}
OTHER_PARTS=set().union(*DIMENSION_WORDS.values())
ATTRIBUTE_NAMES={
    357:("materials","material"),743:("gold solidity","gold type"),744:("gold purity","gold karat","gold carat","gold fineness"),
    308:("gemstone","gemstone type","stone type"),186:("adjustable","adjustability"),745:("stone source","gemstone source","diamond source"),
    55:("bracelet length","necklace length","chain length","length"),68:("bracelet width","band width","chain width","width"),359:("closure","clasp","closure type"),358:("jewellery style","jewelry style"),3:("occasion",),342:("recipient","recipient type")
}
def norm(x):
    return " ".join(re.sub(r"[^a-z0-9]+"," ",str(x).casefold()).split())
def logical_property(prop):
    names={norm(prop.get(k,"")) for k in ("name","display_name","property_name")}
    for key,aliases in ATTRIBUTE_NAMES.items():
        if names.intersection(aliases):return key
    # An old known ID is acceptable only when the schema has no usable name.
    if not names-{"","none"} and prop.get("property_id") in ATTRIBUTE_NAMES:return prop["property_id"]
    return None
STONES={"sapphire":"sapphires?","ruby":"rub(?:y|ies)","emerald":"emeralds?","moissanite":"moissanites?","pearl":"pearls?","amethyst":"amethysts?","aquamarine":"aquamarines?","topaz":"topaz(?:es)?","opal":"opals?","garnet":"garnets?","diamond":"diamonds?"}
STONE_NAMES="(?:"+"|".join(STONES.values())+")"
# Words after a stone name that make it a cut, a shape or a colour ("emerald cut", "topaz blue").
CUT_WORDS=r"(?:[ -]*(?:cut|cuts|shape|shapes|shaped)\b(?!\s*:))"
NOT_A_STONE=r"(?:"+CUT_WORDS+r"|[ -]*(?:lab|natural|diamonds?|moissanites?|blue|white|green|red|pink|purple|yellow|colou?r(?:ed)?|tone|finish|pattern)\b)"
DESIGN_WORDS=r"(?:eternity|tennis|rings?|bands?|bracelets?|bangles?|necklaces?|pendants?|earrings?|studs?|hoops?|chains?|halo|solitaire)"
def fact_lines(*texts):
    """Facts by line, without negative or ambiguous clauses: one disclaimer must not suppress every other attribute."""
    negative=r"\b(?:not|fake|imitation|simulated|plated|filled|vermeil)\b|\b(?:no|without)\s+(?:\w+\s+)?(?:gem|stones?|gemstones?|"+STONE_NAMES+r")\b"
    out=[]
    for text in texts:
        for line in re.split(r"[;\n]|(?<=[.!?])\s+",text):
            kept=",".join(c for c in line.split(",") if not re.search(negative,c)).strip()
            if kept:out.append(kept)
    return out
def stone_facts(lines,materials):
    """Stones stated as the stone, and names that were mentioned without saying so."""
    text="\n".join(lines);stated=set();unclear=set()
    # The words "diamond cut" describe a chain finish; "Diamond cut: oval" describes a diamond.
    has_diamond=bool(re.search(r"\bdiamonds?\b(?!"+CUT_WORDS+r"|[ -]*(?:pattern|textured?)\b)",text))
    if has_diamond:stated.add("diamond")
    # "Shape: round, emerald" lists cuts, up to the next label.
    text=re.sub(r"\b(?:cuts?|shapes?)\s*:(?:(?!\b\w+\s*:)[^\n.])*","",text)
    for stone,word in STONES.items():
        name=r"\b"+word+r"\b"
        if stone=="diamond" or not re.search(name,text):continue
        plain=name+r"(?!"+NOT_A_STONE+r")"
        label=r"\b(?:(?:gem)?stones?(?: type)?|gems?)\s*[:=][^.]*?"
        source=r"\b(?:natural|genuine|real|(?:lab|laboratory)[ -](?:grown|created))[ -]+"
        listed=any(re.fullmatch(r"\s*(?:natural |genuine |lab[ -](?:grown|created) )?"+word+r"(?: (?:gem)?stones?)?\s*",m) for m in materials.split(","))
        alone=any(re.fullmatch(r"\s*(?:natural |genuine )?"+word+r"\s*[.!]?",line) for line in lines)
        if stone=="moissanite" or listed or alone or re.search(label+plain,text) \
           or re.search(name+r"[ -]+(?:(?:center|centre|accent|side|main)[ -]+)?(?:gem)?stones?\b|"+name+r"[ -]+(?:gems?|accents?|beads?)\b",text) \
           or (stone!="topaz" and re.search(r"\b"+{"ruby":"rubies"}.get(stone,stone+"s")+r"\b(?!"+NOT_A_STONE+r")",text)) \
           or re.search(source+plain+(r"(?![ -]+"+DESIGN_WORDS+r"\b)" if has_diamond else ""),text):stated.add(stone)
        elif not re.search(name+CUT_WORDS,text) and re.search(plain,re.sub(r"mother[ -]of[ -]pearl","",text)):unclear.add(stone)
    return stated,unclear
def unclear_stones(p):
    materials=str(p.get("materials","")).lower();return sorted(stone_facts(fact_lines(str(p.get("source_facts","")).lower(),materials),materials)[1])
GOLD_COLOR="(?:yellow|white|rose)"
GOLD_LIST=GOLD_COLOR+r"(?:(?:\s*[,/&+]\s*(?:(?:or|and)\s+)?|\s+(?:or|and)\s+)"+GOLD_COLOR+r"\b)*"
def gold_colors(text):
    """Colours of the gold itself, including lists such as "white, yellow or rose gold"."""
    found=re.findall(r"\b"+GOLD_LIST+r"\s+gold\b",text)+re.findall(r"\b(?:gold|metal)(?:\s+colou?rs?|\s+options?)?\s*(?::|\bin\b|\()\s*("+GOLD_LIST+r")\b(?!\s*(?:diamonds?|shaped?|cut|motif|design|flower))",text)
    return {c for x in found for c in re.findall(GOLD_COLOR,x)}
def attribute_choices(p):
    facts=str(p.get("source_facts","")).lower().replace("\u2013","-").replace("\u2011","-")
    materials=str(p.get("materials","")).lower()
    lines=fact_lines(facts,materials);evidence="\n".join(lines)
    dims=[str(x).lower() for x in p.get("dimensions",[])]
    options=" ".join(str(r["values"][dims.index("material")]) for r in p.get("variants",[]) if "material" in dims and len(r.get("values",[]))>dims.index("material")).lower()
    metal=options if options and re.search(r"\b(?:gold|silver|platinum)\b",options) else evidence
    choices={}
    def add(pid,*values):choices.setdefault(pid,set()).update(norm(v) for v in values)
    if re.search(r"\bgold\b",metal):
        add(357,"Gold")
        for color in gold_colors(metal):add(357,color+" gold")
        for purity in ("9k","10k","14k","18k","22k","24k"):
            if re.search(r"\b"+purity[:-1]+r"\s*(?:k|kt|karat)\b",metal):add(744,purity)
    if re.search(r"\bsterling\b|\bs?925\b[\s,()/-]*silver\b|\bsilver\b[\s,(/-]*s?925\b|\bs925\b",metal):add(357,"Silver","Sterling silver")
    elif any(re.fullmatch(r"\s*(?:solid )?silver\s*",x) for x in materials.split(",")):add(357,"Silver")
    if re.search(r"\bplatinum\b",metal):add(357,"Platinum")
    for stone in stone_facts(lines,materials)[0]:add(308,stone.title())
    for clasp in ("lobster","spring ring","toggle"):
        if re.search(r"\b"+clasp+r"\s+clasp\b",evidence):add(359,clasp.title())
    if re.search(r"\bsolid\s+(?:(?:\d+\s*k\s+)?(?:yellow|rose|white)\s+|\d+\s*k\s+)?gold\b",evidence):add(743,"Solid gold")
    if re.search(r"\blab[ -](?:grown|created)\s+diamonds?\b",evidence) and not re.search(r"\bnatural\s+diamonds?\b",evidence):add(745,"Lab grown")
    elif re.search(r"\bnatural\s+diamonds?\b",evidence) and not re.search(r"\blab[ -](?:grown|created)\s+diamonds?\b",evidence):add(745,"Natural")
    if re.search(r"\bbox\s+clasp\b",evidence):add(359,"Box")
    if re.search(r"\b(?:fixed length|non-adjustable|not adjustable|adjustable\s*:\s*no)\b",facts):add(186,"No")
    if re.search(r"\bminimalist\b",evidence):add(358,"Minimalist")
    for key,label in ((358,"style"),(3,"occasion"),(342,"recipient")):
        m=re.search(r"(?:^|[;\n,])\s*"+label+r"\s*:\s*([^;\n,]+)",facts)
        if m and len(m[1].strip())<=35 and not re.search(r"\b(?:not|no|unknown)\b",m[1]):add(key,m[1].strip())
    # Numeric dimensions are explicit only. Do not infer sizes from photos.
    for key,label in ((55,"length"),(68,"width")):
        category=p.get("category") or "Bracelets";own=DIMENSION_WORDS.get(category,set())
        found=re.findall(r"(?:\b([a-z]+)[ \t]+)?\b"+label+r"\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(inches|inch|in|cm|centimetres|centimeters|mm|millimetres|millimeters|\")",facts)
        # A pendant's unqualified length is ambiguous next to a chain, so it must be named.
        matches=[(n,unit) for part,n,unit in found if (part in own or (part not in OTHER_PARTS and category!="Pendants"))]
        if key==55 and len(p.get("length_options",[]))==1 and not matches:
            matches=re.findall(r"^(\d+(?:\.\d+)?)\s*(inches|inch|in|cm|mm|\")$",str(p["length_options"][0]).strip().lower())
        if len(matches)==1:
            n,unit=matches[0];u="inches" if unit in ("inch","in","inches",'"') else "cm" if unit in ("cm","centimetres","centimeters") else "mm"
            choices[key]={f"{float(n):g} {u}"}
    return choices
def value_key(key,value):
    v=norm(value)
    if key==744:
        m=re.fullmatch(r"(\d+)\s*(?:k|kt|karat|karats|carat|carats)",v)
        if m:return m[1]+"k"
    if key==745 and v in ("lab created","laboratory grown","laboratory created","lab grown"):return "lab grown"
    if key==359 and v=="box clasp":return "box"
    return v
def select_attributes(p,properties):
    wanted=attribute_choices(p);out=[]
    for prop in properties:
        key=logical_property(prop);names=wanted.get(key,set())
        if not names:continue
        pairs=[(vid,v) for vid,v in zip(prop.get("value_ids") or [],prop.get("values") or []) if value_key(key,v) in names]
        if pairs:out.append({**prop,"value_ids":[x[0] for x in pairs],"values":[x[1] for x in pairs]})
    return out
def category_properties(taxonomy_id):
    if not str(taxonomy_id).isdigit():raise ValueError("Choose an Etsy category first")
    raw=get("seller-taxonomy/nodes/"+str(taxonomy_id)+"/properties?supports_attributes=true").get("results",[])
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
def same_attribute(actual,expected):
    key=logical_property(expected)
    if expected.get("scale_id") is not None and str(actual.get("scale_id"))!=str(expected["scale_id"]):return False
    if key in (55,68):
        try:return [float(v) for v in actual.get("values") or []]==[float(v) for v in expected["values"]]
        except (ValueError,TypeError):return False
    ids=set(actual.get("value_ids") or [])
    names={value_key(key,x) for x in actual.get("values") or []}
    return ids==set(expected["value_ids"]) or names=={value_key(key,x) for x in expected["values"]}
def verify_attributes(actual,expected):
    for x in expected:
        matches=[a for a in actual if str(a.get("property_id"))==str(x["property_id"]) or (logical_property(x) is not None and logical_property(a)==logical_property(x))]
        if not any(same_attribute(a,x) for a in matches):raise ValueError("Attribute verification mismatch: "+str(x["property_name"]))
def lengths(p):
    options=p.get("length_options",[])
    if not isinstance(options,list) or len(options)>30 or any(not isinstance(x,str) or not x.strip() or len(x)>45 for x in options) or len({x.lower() for x in options})!=len(options):raise ValueError("Invalid bracelet length options")
    if options and p.get("category")!="Bracelets":raise ValueError("Bracelet length options require a bracelet")
    return options
def personalization_write(lid,p):
    check_draft(lid)
    payload={"personalization_questions":[{"question_type":"dropdown","question_text":"Bracelet Length","required":True,"options":[{"label":x} for x in lengths(p)]}]}
    return js(BASE+"shops/"+shopid()+"/listings/"+lid+"/personalization?supports_multiple_personalization_questions=true","POST",payload,auth())
def attributes_write(lid,properties):
    for prop in properties:
        check_draft(lid)
        payload={k:prop[k] for k in ("value_ids","values","scale_id") if prop.get(k)!=None}
        form(BASE+"shops/"+shopid()+"/listings/"+lid+"/properties/"+str(prop["property_id"]),"PUT",payload,auth())
def inventory(p):
    dims=p.get("dimensions",[]);rows=p.get("variants",[])
    if len(dims)>3 or len({str(d).lower() for d in dims})!=len(dims) or any(not str(d).strip() for d in dims):raise ValueError("Invalid variation dimensions")
    if bool(dims)!=bool(rows) or len(rows)>400:raise ValueError("Explicit variant combinations required (up to 400)")
    ids=[513,514,516][:len(dims)];products=[];skus=set();combos=set()
    for r in rows or [{"sku":p["sku"],"values":[],"price":p["price"],"quantity":p["quantity"]}]:
        v=r["values"];sku=str(r["sku"]);combo=tuple(str(x).lower() for x in v)
        if not re.fullmatch(r"[\w.-]{1,80}",sku) or sku.lower() in skus or combo in combos or len(v)!=len(dims) or any(not str(x).strip() for x in v) or not 0<float(r["price"])<1e8 or not str(r["quantity"]).isdigit():raise ValueError("Invalid or duplicate variant SKU, values, price or quantity")
        skus.add(sku.lower());combos.add(combo)
        products.append({"sku":sku,"property_values":[{"property_id":i,"property_name":n,"value_ids":[],"scale_id":None,"values":[x]} for i,n,x in zip(ids,dims,v)],"offerings":[{"price":float(r["price"]),"quantity":int(r["quantity"]),"is_enabled":True,"readiness_state_id":int(p["readiness_state_id"])}]})
    if any(not 0<=x["offerings"][0]["quantity"]<=999 for x in products):raise ValueError("Variant quantity must be 0-999")
    if p.get("material_template"):
        expected={f"{k} {c} Gold" for k in ("14K","18K") for c in ("Yellow","Rose","White")}
        if dims!=["Material"] or len(rows)!=6 or {v["values"][0] for v in rows}!=expected or not p.get("shared_quantity"):raise ValueError("ERA six-material template requires all six Material variants and shared quantity")
        # Explicit rows are created from actual seller-entered price and stock.
        for purity in ("14K","18K"):
            if len({float(r["price"]) for r in rows if r["values"][0].startswith(purity)})!=1:raise ValueError("Six-material template requires equal prices across each purity's three colours")
    if p.get("shared_quantity") and any(x["offerings"][0]["quantity"]!=int(p["quantity"]) for x in products):raise ValueError("All variant quantities must match shared listing quantity")
    return {"products":products,"price_on_property":ids,"quantity_on_property":[] if p.get("shared_quantity") else ids,"sku_on_property":ids,"readiness_state_on_property":[]}
def inventory_path(lid):
    return "listings/"+str(lid)+"/inventory?max_variations_supported=3"
def money_amount(value):
    return float(value["amount"])/float(value["divisor"]) if isinstance(value,dict) else float(value)
def property_map(product):
    result={}
    for prop in product.get("property_values") or []:
        name=norm(prop.get("property_name",""))
        if not name or name in result:raise ValueError("Unexpected duplicate/blank variation property")
        result[name]=tuple(" ".join(str(v).casefold().split()) for v in prop.get("values") or [])
    return result
def verify_inventory(actual,expected):
    products=[r for r in actual.get("products",[]) if not r.get("is_deleted")]
    if len(products)!=len(expected["products"]):raise ValueError("Variation count mismatch: expected "+str(len(expected["products"])),)
    actual_by_sku={str(r.get("sku")):r for r in products}
    if len(actual_by_sku)!=len(products) or set(actual_by_sku)!={str(r["sku"]) for r in expected["products"]}:raise ValueError("Variant SKU mismatch")
    mapping={}
    for e in expected["products"]:
        a=actual_by_sku[e["sku"]]
        if property_map(a)!=property_map(e):raise ValueError("Variation option mismatch: "+e["sku"])
        a_names={norm(v.get("property_name","")):v.get("property_id") for v in a.get("property_values") or []}
        for prop in e.get("property_values",[]):
            key=prop["property_id"];actual_id=a_names[norm(prop["property_name"])]
            if actual_id is None or (key in mapping and mapping[key]!=actual_id):raise ValueError("Variation property ID mismatch")
            mapping[key]=actual_id
        offerings=[o for o in a.get("offerings",[]) if not o.get("is_deleted")]
        if len(offerings)!=1:raise ValueError("Missing/extra offering: "+e["sku"])
        v=offerings[0];w=e["offerings"][0]
        if abs(money_amount(v["price"])-w["price"])>.005 or int(v["quantity"])!=w["quantity"] or v.get("is_enabled") is not True:raise ValueError("Variant price, quantity or visibility mismatch: "+e["sku"])
        if str(v.get("readiness_state_id"))!=str(w["readiness_state_id"]):raise ValueError("Variant processing profile mismatch: "+e["sku"])
    for key in ("price_on_property","quantity_on_property","sku_on_property","readiness_state_on_property"):
        if key not in actual or {str(v) for v in actual[key]}!={str(mapping.get(x,x)) for x in expected[key]}:raise ValueError("Variation configuration mismatch: "+key)
def verify_listing(actual,p):
    # Required create fields must survive a fresh read. Etsy may HTML-escape text on response.
    import html
    for k in ("title","description"):
        if html.unescape(str(actual.get(k,""))).replace("\r\n","\n").strip()!=str(p[k]).replace("\r\n","\n").strip():raise ValueError("Listing verification mismatch: "+k)
    for k in ("taxonomy_id","shipping_profile_id","who_made","when_made"):
        if re.sub(r"^2020_20\d\d$","2020_now",str(actual.get(k)))!=re.sub(r"^2020_20\d\d$","2020_now",str(p[k])):raise ValueError("Listing verification mismatch: "+k)
    for k,expected in (("tags",p["tags"]),("materials",normalize_materials(p.get("materials","")))):
        if {str(v).strip().casefold() for v in actual.get(k,[])}!={str(v).strip().casefold() for v in expected}:raise ValueError("Listing verification mismatch: "+k)
    if actual.get("listing_type",actual.get("type","physical"))!="physical":raise ValueError("Unexpected listing type")
    if actual.get("is_supply") is not False or actual.get("should_auto_renew") is not False:raise ValueError("Listing supply/renewal settings mismatch")
    if p.get("shared_quantity") or not p.get("variants"):
        if str(actual.get("quantity"))!=str(p["quantity"]):raise ValueError("Listing quantity mismatch")
    for internal,public in (("_return_policy_id","return_policy_id"),("_shop_section_id","shop_section_id")):
        if p.get(internal) and str(actual.get(public))!=str(p[internal]):raise ValueError("Listing verification mismatch: "+public)
def normalize_materials(raw):
    """Etsy materials allow Unicode letters, decimal digits and spaces.
    Normalize only dash punctuation and whitespace; reject other symbols so material facts are not silently changed.
    The comma is the list delimiter, not part of a material name.
    """
    if not isinstance(raw,str):raise ValueError("Materials must be a comma-separated text list")
    out=[]
    for entry in raw.split(","):
        value=unicodedata.normalize("NFC",entry).strip()
        if not value:continue
        value="".join(" " if unicodedata.category(c)=="Pd" or c.isspace() else c for c in value)
        value=" ".join(value.split())
        if not value or any(c!=" " and not (unicodedata.category(c).startswith("L") or unicodedata.category(c)=="Nd") for c in value):
            invalid=" ".join(sorted({f"U+{ord(c):04X}" for c in value if c!=" " and not (unicodedata.category(c).startswith("L") or unicodedata.category(c)=="Nd")}))
            raise ValueError("Invalid Etsy material '"+entry.strip()[:80]+"'. Use letters, numbers and spaces; separate materials by commas. Unsupported characters: "+(invalid or "empty material"))
        out.append(value)
    return out
# Etsy's published character rules. tests/listing-rules.json checks that the panel (extension/logic.mjs) applies the same ones.
def title_problem(title):
    if any(not (unicodedata.category(c)[0] in "LP" or unicodedata.category(c) in ("Nd","Sm","Zs") or c in "™©®") for c in title):return "The title contains a character Etsy does not allow"
    repeated=[c for c in "%:&+" if title.count(c)>1]
    return "Etsy allows "+" ".join(repeated)+" only once in a title" if repeated else ""
def valid_tag(tag):
    return isinstance(tag,str) and 1<=len(tag.strip())<=20 and all(unicodedata.category(c)[0]=="L" or unicodedata.category(c) in ("Nd","Zs") or c in "-'™©®" for c in tag)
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
    tree=get("seller-taxonomy/nodes")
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
    return d
def create_body(p):
    # Deliberate field allowlist. There is no state, activation, updateListing or publishing operation.
    body={k:p[k] for k in ("quantity","price","who_made","when_made","taxonomy_id","shipping_profile_id","readiness_state_id","title","description","tags")}
    body.update(materials=normalize_materials(p.get("materials","")),type="physical",is_supply="false",should_auto_renew="false")
    if p.get("_return_policy_id"):body["return_policy_id"]=p["_return_policy_id"]
    if p.get("_shop_section_id"):body["shop_section_id"]=p["_shop_section_id"]
    return body
def create(p):
    return form(BASE+"shops/"+shopid()+"/listings","POST",create_body(p),auth())
def image_write(lid,im,rank):
    check_draft(lid);raw=raw_image(im);boundary=secrets.token_hex(20);suffix={"image/jpeg":".jpg","image/png":".png","image/webp":".webp"}[im["mime"]]
    b=("--"+boundary+'\r\nContent-Disposition: form-data; name="rank"\r\n\r\n'+str(rank)+"\r\n--"+boundary+'\r\nContent-Disposition: form-data; name="image"; filename="product'+suffix+'"\r\nContent-Type: '+im["mime"]+"\r\n\r\n").encode()+raw+("\r\n--"+boundary+"--\r\n").encode()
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
    # Do not allow client-provided internal payload keys to bypass shop-bound reference reads.
    p={k:v for k,v in p.items() if not k.startswith("_")}
    p["when_made"]=current_when_made(p["when_made"])
    apply_reference(p)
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
    with db() as c:c.execute("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?)",(id,p["sku"],"queued",json.dumps(media_save(p)),None,"","Queued",time.time()))
    return row(id)
def retry_rejected(id,p):
    # Only a specific previous create rejection with no returned listing ID, or a
    # job blocked before any external write. All other uncertain states stay locked.
    if p.pop("confirmed_no_draft",False) is not True:raise ValueError("Confirm manually that no corresponding Etsy draft exists")
    validate(p);target=shopid();prepare(p)
    with db() as c:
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
        if p.get("_attribute_gaps"):
            edit(id,status="created",progress="Draft saved; attribute review needed",error="Check these attributes in Etsy: "+"; ".join(p["_attribute_gaps"])[:850]+". Existing draft retained; do not retry creation.")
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
    stored["product"]=media_save(product)
    with db() as c:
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
    # Bound media before writing to the private bucket; historical payload need not meet new Etsy rules.
    if len(p.get("images",[]))>20 or sum(len(raw_image(i)) for i in p.get("images",[]))>30*1024*1024:raise ValueError("Invalid historical media")
    if p.get("video"):raw_video(p["video"])
    stored=media_save(p)
    with db() as c:c.execute("INSERT INTO drafts VALUES(?,?,?,?,?,?,?,?)",(id,sku,status,json.dumps(stored),lid,error[:1200],progress[:200],float(r["created"])))
    return {"imported":id}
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
                        settings={k:p[k] for k in ("mode","model","saleDefaults","etsyDefaults","productTemplates") if k in p}
                        if len(json.dumps(settings))>256*1024:raise ValueError("Settings backup too large")
                        c.execute("INSERT INTO cloud_settings VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",(json.dumps(settings),));return self.out(200,{"saved":True})
                    r=c.execute("SELECT payload FROM cloud_settings WHERE id=1").fetchone();return self.out(200,json.loads(r[0]) if r else {})
            if method=="GET" and path=="/reference":return self.out(200,reference_settings())
            if method=="GET" and path=="/taxonomy":return self.out(200,get("seller-taxonomy/nodes"))
            if method=="GET" and path=="/shipping":return self.out(200,get("shops/"+shopid()+"/shipping-profiles"))
            if method=="GET" and path=="/processing":return self.out(200,get("shops/"+shopid()+"/readiness-state-definitions"))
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
        except Exception as e:self.out(400,{"error":str(e)[:500]})
if __name__=="__main__":
    threading.Thread(target=worker,daemon=True).start()
    if CLOUD:
        print("ERA cloud draft API ready; secrets never logged. No publishing operations exist.",flush=True)
        ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","8080"))),H).serve_forever()
    else:
        print("ERA Etsy draft service: http://127.0.0.1:8765\nLocal access key (enter in extension Settings):",KEY,flush=True)
        ThreadingHTTPServer(("127.0.0.1",8765),H).serve_forever()
