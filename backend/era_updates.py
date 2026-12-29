"""Shapes existing Etsy listings for the panel and compares them around a description update. No requests, no storage."""
import html, re
STATES={"active":"active","draft":"draft","inactive":"inactive","sold-out":"sold_out","expired":"expired"}
MAX_TEXT=12000
def clean(value):
    # Etsy may HTML-escape text on response.
    return html.unescape(str("" if value is None else value)).replace("\r\n","\n").strip()
def same_text(a,b):
    return " ".join(clean(a).split())==" ".join(clean(b).split())
def variations(raw):
    """Option names with the values a buyer can still choose, in Etsy's order."""
    found={}
    for product in (raw.get("inventory") or {}).get("products") or []:
        offers=[o for o in product.get("offerings") or [] if not o.get("is_deleted")]
        if product.get("is_deleted") or offers and not any(o.get("is_enabled",True) for o in offers):continue
        for prop in product.get("property_values") or []:
            entry=found.setdefault(clean(prop.get("property_name")),{"name":clean(prop.get("property_name")),"scale":clean(prop.get("scale_name")),"values":[]})
            for value in prop.get("values") or []:
                if clean(value) and clean(value) not in entry["values"]:entry["values"].append(clean(value))
    # A choice asked as a question, such as the bracelet length of drafts made here.
    for question in (raw.get("personalization") or {}).get("personalization_questions") or []:
        labels=[clean(o.get("label")) for o in question.get("options") or [] if clean(o.get("label"))]
        if labels:found.setdefault(clean(question.get("question_text")),{"name":clean(question.get("question_text")),"scale":"","values":labels})
    return list(found.values())
def listing_row(raw):
    """The part of a listing the panel needs. Prices, buyers' data and photos stay out."""
    products=[p for p in (raw.get("inventory") or {}).get("products") or [] if not p.get("is_deleted")]
    skus=list(dict.fromkeys(clean(s) for s in [*(raw.get("skus") or []),*(p.get("sku") for p in products)] if clean(s)))
    return {"id":str(raw["listing_id"]),"title":clean(raw.get("title")),"description":clean(raw.get("description")),"state":raw.get("state",""),"skus":skus,"materials":[clean(m) for m in raw.get("materials") or []],"taxonomy_id":str(raw.get("taxonomy_id") or ""),"variations":variations(raw),"url":raw.get("url") or "","updated":raw.get("updated_timestamp") or raw.get("last_modified_timestamp") or 0}
def check_text(text):
    if not isinstance(text,str) or not 1<=len(clean(text))<=MAX_TEXT:raise ValueError("The description must contain 1 to 12,000 characters")
    if re.search(r"\[(?:N|TBD|INSERT[^\]]*)\]",text,re.I):raise ValueError("Remove unresolved placeholders from the description")
    return text.replace("\r\n","\n").strip()
KEPT={"title":"title","tags":"tags","materials":"materials","state":"status","quantity":"quantity","price":"price","taxonomy_id":"category","shop_section_id":"shop section","shipping_profile_id":"shipping profile","return_policy_id":"return policy","who_made":"who made it","when_made":"when made","has_variations":"variations","should_auto_renew":"renewal"}
def changed_fields(before,after):
    """Names of the other fields that differ after the update. Only fields that both answers contain are compared."""
    return [label for k,label in KEPT.items() if k in before and k in after and (sorted(map(str,before[k] or []))!=sorted(map(str,after[k] or [])) if k in ("tags","materials") else before[k]!=after[k])]
