"""Matches the seller's verified facts to Etsy category attributes. Pure text work: no requests, no storage."""
import re
JEWELRY_CATEGORIES=("Rings","Earrings","Bracelets","Anklets","Bangles","Necklaces","Pendants","Chains","Sets")
# Which qualified measurements ("chain length") describe the listed item itself.
DIMENSION_WORDS={"Rings":{"band","ring"},"Earrings":{"drop","earring","hoop"},"Bracelets":{"bracelet"},"Anklets":{"anklet"},"Bangles":{"bangle","bracelet"},"Necklaces":{"necklace","chain"},"Pendants":{"pendant"},"Chains":{"chain"}}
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
        # The unqualified length of a pendant or a set could belong to several parts, so it must be named.
        matches=[(n,unit) for part,n,unit in found if (part in own or (part not in OTHER_PARTS and category not in ("Pendants","Sets")))]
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
