"""Checks and shapes one listing for Etsy: text rules, variations and the comparison after saving. No requests, no storage."""
import re, unicodedata
from era_attributes import norm
def lengths(p):
    options=p.get("length_options",[])
    if not isinstance(options,list) or len(options)>30 or any(not isinstance(x,str) or not x.strip() or len(x)>45 for x in options) or len({x.lower() for x in options})!=len(options):raise ValueError("Invalid bracelet length options")
    if options and p.get("category")!="Bracelets":raise ValueError("Bracelet length options require a bracelet")
    return options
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
def safety_gaps(actual,p):
    """EU product safety fields that Etsy did not keep. The draft itself is fine, so these are only named."""
    import html
    clean=lambda v:html.unescape(str("" if v is None else v)).replace("\r\n","\n").strip()
    labels={"gpsr_manufacturer":"manufacturer","gpsr_responsible":"EU responsible person","gpsr_safety":"safety warnings"}
    return sorted({next(v for x,v in labels.items() if k.startswith(x)) for k,value in p.get("_safety",{}).items() if clean(actual.get(k))!=clean(value)})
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
