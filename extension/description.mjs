// The fixed description format: introduction, product details in one order, shipping line. Pure text work.
// The standards of the shop (gemstone, grades, metals, lengths, closure, care) come from here, not from the model.
import {categoryInfo} from "./categories.mjs";
import {numbers,supports} from "./details.mjs";
import {standardDescription} from "./template.mjs";
export const SHIPPING_LINES="Made to order and shipped from India in 5 to 10 business days with insured, tracked shipping.";
// The former standard was stored with the settings. It counts as "no own text".
const FORMER_SHIPPING="Made to order items ship in 10 to 20 days.\nIn stock items ship in 5 to 10 days.\nOur team member will assist you through the shipping process.";
export const shippingText=saved=>{const own=String(saved||"").replace(/\r\n/g,"\n").trim();return own&&own!==FORMER_SHIPPING?own:SHIPPING_LINES};
// Shown to buyers where the seller gave no fact. Nothing is made up instead.
export const ASK="Please message us for details",NONE="Not applicable";
const FIELDS=["Product type","Design","Style","Role","Gemstone","Stone shape","Total diamond weight","Color / clarity","Setting","Material","Color","Length","Closure","Adjustability","Personalization","Included items","Care instructions"];
const STONE=["Gemstone","Stone shape","Total diamond weight","Color / clarity","Setting"];
// The label of each field for a category. Only the measurement and closure fields differ; the order never does.
export const detailLabels=category=>FIELDS.map(f=>categoryInfo(category).labels?.[f]||f);
// Other names for the fields, as sellers and spec sheets write them.
const NAMES={"Product type":"type|item type",Design:"design|pattern",Style:"style",Role:"role|occasion|occasions",Gemstone:"gemstone|gemstones|stone|stones|stone type|diamond type|gem",
  "Stone shape":"stone shape|shape|cut|diamond shape|diamond cut|stone cut","Total diamond weight":"total diamond weight|total stone weight|total gemstone weight|total carat weight|total weight|diamond weight|stone weight|carat weight|tcw|ctw",
  "Color / clarity":"color/clarity|colour/clarity|color / clarity|clarity|quality|diamond quality|stone quality",Setting:"setting|setting type",Material:"material|materials|metal|metal type|metal purity|purity",Color:"color|colour|metal color|metal colour|gold color|gold colour",
  Length:"length|size",Closure:"closure|clasp|clasp type|lock",Adjustability:"adjustability|adjustable|resizable|resizing",Personalization:"personalization|personalisation|engraving","Included items":"included items|included|includes|pieces included|in the box","Care instructions":"care"};
const plain=v=>typeof v==="string"?v.replace(/\*\*/g,"").replace(/\s+/g," ").trim():"";
const EMPTY=/^(?:n\/?a|none|unknown|tbd|not (?:specified|stated|provided|available|known|applicable|supplied)|unspecified|-+|\[.*\])\.?$|message us/i;
export function fieldOf(label,category){
  const x=plain(label).replace(/^[•*-]\s*/,"").toLowerCase(),own=categoryInfo(category),exact=(map,key)=>map?.[key]&&("|"+map[key].toLowerCase()+"|").includes("|"+x+"|");
  // The names of the category go first: "Width" is a field of a ring, "Backing" one of an earring.
  return FIELDS.find(f=>exact(own.labels,f)||exact(own.names,f))||FIELDS.find(f=>f.toLowerCase()===x||("|"+NAMES[f]+"|").includes("|"+x+"|"));
}
// "Label: value" pairs, the first one of each field wins.
function collect(pairs,category){
  const found={};
  for(const [label,value] of pairs){const field=fieldOf(label,category),v=plain(value).replace(/\.$/,"").slice(0,400);if(field&&v&&!EMPTY.test(v)&&!found[field])found[field]=v}
  return found;
}
const pairsOf=text=>String(text||"").split(/[\n;]/).map(l=>/^([^:]{2,40}):\s*(.+)$/.exec(l.trim())).filter(Boolean).map(m=>[m[1],m[2]]);
const answer=(field,v)=>{
  const no=/^no\b/i.test(v);if(!/^(?:yes|no)\.?$/i.test(v))return v;
  return {Adjustability:no?"Not adjustable":"Adjustable",Personalization:no?"Not available":"Available",Closure:no?"Not included":"Included"}[field]||"";
};
// Abbreviations of the trade, written out so that a value can be compared with them.
const expand=text=>text+[[/\blgd\b/i," lab grown diamond"],[/\bdia\b/i," diamond"],[/\bcz\b/i," cubic zirconia"],[/\d\s*(?:kt?\s*)?yg\b/i," yellow gold"],[/\d\s*(?:kt?\s*)?wg\b/i," white gold"],[/\d\s*(?:kt?\s*)?rg\b/i," rose gold"],[/\b925\b/," sterling silver"],[/\b(?:pt|plat)\s*\d*\b/i," platinum"]].filter(([x])=>x.test(text)).map(x=>x[1]).join("");
const GEMS=["diamond","emerald","ruby","sapphire","pearl","moissanite","zircon","topaz","amethyst","aquamarine","morganite","opal","garnet","citrine","peridot","tanzanite","tourmaline","onyx","turquoise","jade","quartz","alexandrite","spinel","moonstone","crystal","enamel"];
const METALS=["gold","silver","platinum","palladium","titanium","tungsten","steel","brass","copper"];
const COLOURS=["yellow","white","rose"];
const mentioned=(list,text)=>list.filter(w=>text.toLowerCase().includes(w==="ruby"&&/rubies/i.test(text)?"rubies":w));
// "Emerald cut" is a shape, not an emerald.
const gemsIn=text=>mentioned(GEMS,String(text).replace(/\bemerald[\s-]+(?:cut|shape)\w*/gi," "));
const FILLER=new Set("a an and are as at by for from in is it item items of on one or the this to with piece pieces".split(" "));
function judge(source){
  const lower=source.toLowerCase(),seen=supports(source),negated=/\b(?:no|not|non|without)\b/;
  const named=(list,value)=>mentioned(list,value).every(w=>mentioned(list,lower).includes(w)),known=gemsIn(source);
  // Closure, personalization and the like cannot be seen or guessed: each word needs a counterpart in the facts.
  const worded=(value,more="")=>(!negated.test(value.toLowerCase())||negated.test(lower))&&(value.toLowerCase().match(/\p{L}+/gu)||[]).every(w=>FILLER.has(w)||negated.test(w)||(lower+" "+more).includes(w.slice(0,5)));
  const grades=value=>(value.match(/\b(?:IF|FL|VVS|VS|SI|I[123])/g)||[]).every(g=>source.includes(g))&&(value.match(/\b[D-M]\b/g)||[]).every(l=>RegExp("\\b[D-M]*"+l+"[D-M]*\\b").test(source));
  return (field,value,item)=>{
    if(field==="Color")return named(COLOURS,value)||!mentioned(COLOURS,lower).length&&numbers(value).length===0;
    if(!seen(value)||field!=="Stone shape"&&!gemsIn(value).every(g=>known.includes(g))||!named(METALS,value))return false;
    if(field==="Color / clarity")return grades(value);
    if(field==="Total diamond weight"||field==="Length")return /\d/.test(value)||worded(value);
    return ["Closure","Adjustability","Personalization","Included items"].includes(field)?worded(value,item):true;
  };
}
// Options the buyer can choose. Purity and color as separate choices are put together: "14K" and "Yellow" are "14K Yellow Gold".
export function choicesOf(choices){
  const tone=/\b(?:yellow|white|rose)\b/i,pure=x=>puritiesIn(x).length>0,metal=/metal|material|gold|purity|colou?r|finish/i;
  const first=choices.find(c=>c.values.some(pure))||choices.find(c=>/^(?:material|metal)/i.test(c.name)),colour=choices.find(c=>c!==first&&metal.test(c.name)&&c.values.some(x=>tone.test(x)));
  const metals=!first?[]:colour?[...new Set(first.values.flatMap(m=>pure(m)&&!tone.test(m)?colour.values.filter(x=>tone.test(x)).map(x=>puritiesIn(m)[0]+" "+upper(tone.exec(x)[0].toLowerCase())+" Gold"):[m]))]:first.values;
  const size=choices.find(c=>c!==first&&c!==colour&&/size|length|diameter|chain/i.test(c.name)),scale=size?.scale||"";
  return {metals,sizes:!size?[]:size.values.map(x=>!/^\d+(?:[.,]\d+)?$/.test(x)||!scale?x:/^us/i.test(scale)?"US "+x:x+" "+(/^inch/i.test(scale)?"in":scale))};
}
export const offered=(variants={dimensions:[],rows:[]})=>choicesOf(variants.dimensions.map((name,i)=>({name,values:[...new Set(variants.rows.map(r=>r.values[i]))]})));
// Tells whether a text already has the standard format, whoever wrote it.
export function isStandard(text,category,shipping=""){
  const [,details,last,...more]=String(text||"").replace(/\r\n/g,"\n").trim().split("\n\n"),labels=detailLabels(category);
  if(!last||more.length&&!shippingText(shipping).includes("\n\n")||!last.startsWith("Shipping\n"))return false;
  const [heading,...lines]=details.split("\n");
  return heading===categoryInfo(category).heading&&lines.length===labels.length&&lines.every((l,i)=>l.replace("Total gemstone weight","Total diamond weight").startsWith("• "+labels[i]+": "));
}
const STANDARD={gem:"Lab grown diamond",grade:"E-F / VS-VVS",purities:["9K","14K","18K"],lengths:["6 in","6.5 in","7 in","7.5 in"],closure:"Box clasp with safety latch",
  care:"Remove before swimming, workouts or cleaning. Clean with warm soapy water and a soft brush, and store separately to avoid scratches.",gentle:"Store separately and clean gently with a soft, dry cloth."};
const series=(list,last)=>list.length>1?list.slice(0,-1).join(", ")+last+list.at(-1):list[0]||"";
const inch=text=>text.replace(/(\d)\s*(?:inch(?:es)?\b|in\b(?=\.?\s*(?:$|[,;/)]|(?:or|and|to)\b)))/gi,'$1"');
const upper=v=>v&&v[0].toUpperCase()+v.slice(1);
const PURITY=/\b(9|10|14|18|21|22|24)\s?(?:k(?:t|arat)?\b|(?:ct|carat)\.?\s*(?:(?:yellow|white|rose)\s*)?gold\b)/gi;
const puritiesIn=text=>[...new Set([...text.matchAll(PURITY)].map(m=>Number(m[1])))].sort((a,b)=>a-b).map(n=>n+"K");
const inStandard=grade=>{
  const x=grade.toUpperCase().replace(/\bCOLOU?R\b|\bCLARITY\b/g," "),clarity=x.match(/\b(?:IF|FL|VVS|VS|SI|I[123])/g)||[],colours=(x.replace(/\b(?:IF|FL|VVS|VS|SI)\b/g," ").match(/\b[D-Z]{1,3}\b/g)||[]).join("");
  return clarity.every(c=>c[0]==="V")&&[...colours].every(c=>"EF".includes(c));
};
// A number of stones, such as "58 round lab grown diamonds".
const COUNTED="(?<![\\d.,])(\\d{1,4})\\s+(?:(?:lab|grown|natural|round|oval|emerald|princess|cushion|pear|marquise|radiant|asscher|heart|baguette|brilliant|cut|shaped?|small|total|lgd)[\\s-]+)*";
// "5.00 CTW (58 diamonds)". A text that says more than one weight and one count stays as it is.
function weightText(text,count,unit){
  const own=RegExp(COUNTED+"(?:diamonds|stones|gemstones|pcs)\\b","i").exec(text),n=own?.[1]||count,rest=own?text.replace(own[0]," "):text,weight=/(\d+(?:\.\d+)?)\s*(?:cttw|ctw|cts?|tcw|carats?)\b/i.exec(rest);
  const about=/\bapprox|\babout\b|~/i.test(rest),other=rest.replace(weight?.[0]||"","").replace(/\b(?:approx\w*|about|total|weight|tw|in|of|lab|grown|diamonds?|gemstones?|stones?)\b|[~().,:;\s]/gi,"");
  return !weight||other?text+(count&&!own?" ("+count+" "+unit+")":""):(about?"Approx. ":"")+weight[1]+" CTW"+(n?" ("+n+" "+unit+")":"");
}
function countOf(pairs,source){
  const label=pairs.find(([l,v])=>/^(?:(?:number|no\.?|total number) of )?(?:diamonds?|stones?|gemstones?)(?: count| quantity| qty| pcs)?$|^total (?:diamonds|stones)$/i.test(l.trim())&&/^\d{1,4}(?:\s*(?:pcs|pieces|stones|diamonds))?\.?$/i.test(v.trim()));
  if(label)return /\d+/.exec(label[1])[0];
  const all=new Set([...source.matchAll(RegExp(COUNTED+"(?:diamonds|stones|gemstones)\\b","gi"))].map(m=>m[1]));
  return all.size===1?[...all][0]:"";
}
// Facts, variations and shop standards. Everything here is settled before the model writes a word.
function settle(product,{metals=[],sizes=[]}={}){
  const info=categoryInfo(product.category),item=info.item,notes=[],set={},own=pairsOf(String(product.facts||"").replace(/^\s*[•*-]\s*/gm,"")),facts=collect(own,product.category);
  const source=expand([product.name,product.facts,product.materials,...metals,...sizes].filter(Boolean).join("\n")),offers=[];
  // Stones
  let gems=[...new Set([...gemsIn(facts.Gemstone||""),...gemsIn(source)])];
  if(/emerald/i.test(facts["Stone shape"]||"")||facts.Gemstone&&gemsIn(expand(facts.Gemstone)).length&&!gemsIn(facts.Gemstone).includes("emerald"))gems=gems.filter(g=>g!=="emerald");
  const diamond=gems.includes("diamond"),only=diamond&&gems.length===1,odd=/\b(?:natural|mined|genuine|simulated|imitation|faux)\b[ -]+(?:(?!lab)[\w-]+ ){0,2}diamond|simulant|\borigin:\s*(?:natural|mined)/i.exec(source);
  const lab=/\bIGI\b/i.test(source)?"IGI":/\b(GIA|GCAL|SGL|HRD|AGS)\b/.exec(source)?.[1]||"IGI",certified=diamond&&!odd&&!/\b(?:no|without|not|un)[ -]?(?:\w+ )?certifi|certificate:\s*(?:no|none)\b/i.test(source)?lab:"";
  const stones=gems.length>0||/\b(?:stones?|gems?|gemstones?|carats?|ctw?|cts)\b/i.test(source.replace(/\d+\s*(?:ct|carat)\s*(?:\w+\s*)?gold/gi," "));
  if(only&&!odd)set.Gemstone=STANDARD.gem+(certified?", "+certified+" certified":"");
  else if(facts.Gemstone)set.Gemstone=diamond&&!odd&&!/\blab|lgd/i.test(facts.Gemstone)?facts.Gemstone.replace(/\bdiamond/i,"lab grown diamond"):facts.Gemstone;
  if(odd)notes.push("Your facts say \""+odd[0].trim()+"\". The shop standard \"lab grown diamond, IGI certified\" was not used. Correct the facts if that is wrong.");
  else if(certified&&certified!=="IGI")notes.push("Your facts name a "+certified+" certificate instead of IGI. The description follows your facts.");
  const grade=facts["Color / clarity"]||/(?:\b[D-M](?:\s*[-/]\s*[D-M])?\b\s*(?:colou?r)?[\s,/-]*)?\b(?:VVS|VS|SI|I[1-3])\d?\b(?:\s*[-/]\s*(?:VVS|VS|SI|I[1-3])\d?\b)*/.exec(source)?.[0].trim()||"",fancy=/\b(?:fancy(?: \w+)?|black|pink|blue|brown|champagne|cognac|green|yellow|salt and pepper) (?:lab[ -]grown )?diamond/i.test(source)||/\b(?:fancy|black|pink|blue|brown|champagne|cognac|green|yellow)\b/i.test(facts["Color / clarity"]||"");
  if(diamond&&!odd&&!fancy&&(!grade||inStandard(grade)))set["Color / clarity"]=STANDARD.grade+(only?"":" (diamonds)");
  else if(grade){set["Color / clarity"]=grade;if(diamond)notes.push("Color / clarity: your facts say \""+grade+"\", which is outside the shop standard "+STANDARD.grade+". The description follows your facts.")}
  const unit=only?"diamonds":"stones",count=countOf(own,source),totals=[...new Set([...source.matchAll(/(\d+(?:\.\d+)?)\s*(?:cttw|ctw|tcw)\b|(\d+(?:\.\d+)?)\s*(?:cts?|carats?)\s+(?:total|tw)\b/gi)].map(m=>m[1]||m[2]))];
  const weight=facts["Total diamond weight"]||(totals.length===1?totals[0]+" ctw":"");if(weight)set["Total diamond weight"]=weightText(weight,count,unit);
  // Metals. "Solid" is never said of plated, filled or hollow pieces.
  const bare=source.replace(/[^.\n;,]*\bon request\b/gi," "),plated=/\b(?:plated|filled|vermeil|hollow|overlay)\b/i.test(source),others=mentioned(METALS,bare).filter(m=>m!=="gold"),golden=!plated&&(metals.length?metals.some(m=>/\d\s*k/i.test(m)):!others.length||mentioned(METALS,bare).includes("gold"));
  const solid=list=>(plated?"":"Solid ")+series(list," & ")+" Gold",purities=puritiesIn(metals.length?metals.join("\n"):facts.Material||bare);
  if(metals.length)set.Material=[purities.length?solid(purities):"",...metals.filter(m=>!/\d\s*k/i.test(m))].filter(Boolean).join(", ");
  else if(plated||others.length){if(facts.Material)set.Material=facts.Material}
  else if(purities.length)set.Material=solid(purities);
  else{set.Material=solid(STANDARD.purities);offers.push("metals")}
  const text=metals.length?metals.join("\n"):bare,colours=["white","yellow","rose"].filter(c=>RegExp("\\b"+c+"\\b(?:[\\s,/&+]|and|or|yellow|white|rose)*gold\\b","i").test(text)||!metals.length&&RegExp("\\b"+c+"\\b","i").test(facts.Color||""));
  if(golden){
    const list=(colours.length?colours:["white","yellow","rose"]).map(c=>c+" gold"),tone=/\b(?:two|tri|three)[ -]?(?:tone|colou?r)/i.test(source);
    set.Color=upper(series(list,tone&&colours.length>1?" and ":" or "));if(!colours.length||colours.length>1&&!metals.length&&!tone)offers.push("gold colors");
  }else if(facts.Color)set.Color=facts.Color;
  // Measurement, closure and what goes with them
  const field=info.sizeField||"Length",measure=info.custom,given=field==="Length"&&sizes.length?sizes.join(", "):facts.Length||(product.category==="Bracelets"?STANDARD.lengths.join(", "):"");
  if(given)set.Length=inch(given)+(measure&&!/\bcustom/i.test(given)?" (custom on request)":"");
  const choice=field==="Length"&&(sizes.length>1||!sizes.length&&!!given&&(numbers(given).length>1||!facts.Length));if(choice&&!sizes.length)offers.push(measure==="size"?"sizes":"lengths");
  if(field!=="Length"&&sizes.length)set[field]=inch(sizes.join(", "));
  else if(product.category==="Bracelets"&&(!facts.Closure||/^(?:yes|included|box(?: (?:clasp|lock|closure))?(?: (?:with|and|&|\+) (?:an? )?safety (?:latch|lock|clasp|catch))?)$/i.test(facts.Closure))&&(facts.Closure||!/\b(?:cuff|stretch|bolo|slider|toggle|lobster|magnetic|hinged?|spring ring|tie|hook|clasp|lock)\b/i.test(source)||/\bbox (?:clasp|lock)\b/i.test(source)))set.Closure=STANDARD.closure;
  else if(facts.Closure){const v=answer("Closure",facts.Closure);if(v)set.Closure=inch(v)}
  const yesNo=v=>/^(?:yes|no)\b\.?$/i.exec(v||"")?.[0].toLowerCase()||"",adjust=yesNo(facts.Adjustability),word=measure==="size"?"Resizable":"Adjustable";
  const usual=measure?(choice?"Choose your "+measure+" at checkout, and we'll make a custom "+measure+" on request.":"We'll make a custom "+measure+" on request."):"";
  if(facts.Adjustability&&!adjust)set.Adjustability=facts.Adjustability;
  else if(usual)set.Adjustability=(adjust.startsWith("yes")?word+". ":adjust&&item==="ring"?"Not resizable. ":"")+usual;
  else if(adjust)set.Adjustability=answer("Adjustability",facts.Adjustability);
  else if(info.fixed)set.Adjustability=NONE;
  const extra=[measure?"custom "+measure:"",golden?"18K gold":""].filter(Boolean).join(" and ");
  if(facts.Personalization&&!yesNo(facts.Personalization)&&!/^available\.?$/i.test(facts.Personalization))set.Personalization=facts.Personalization;
  else if(extra)set.Personalization=(/\bengraving:\s*(?:yes|available)/i.test(source)?"Engraving available. ":"")+upper(extra)+" on request. Message us before ordering.";
  else if(facts.Personalization)set.Personalization=answer("Personalization",facts.Personalization);
  const box=[certified?certified+" certificate":"","gift box"].filter(Boolean).join(", ");
  if(facts["Included items"]&&!yesNo(facts["Included items"]))set["Included items"]=facts["Included items"];else if(!info.pieces)set["Included items"]=upper(item)+", "+box;
  set["Care instructions"]=facts["Care instructions"]||(gems.some(g=>["pearl","opal","turquoise","emerald"].includes(g))?STANDARD.gentle:STANDARD.care);
  if(set["Total diamond weight"]&&stones&&!/\(\d+ (?:diamonds|stones)\)|\d+ (?:\w+ )*(?:diamonds|stones)/i.test(set["Total diamond weight"]))notes.push("The number of "+unit+" is not in your facts. Add a line such as \"Number of stones: 58\" and write a new description.");
  if(offers.length)notes.push("The description offers several "+series(offers," and ")+", but this listing has no variations for them. Add the variations, or put the one that applies in your facts.");
  for(const f of Object.keys(set)){set[f]=upper(plain(set[f]));if(!set[f])delete set[f]}
  return {info,item,facts,source,set,notes,bare:!stones,box,diamond};
}
// What the model still has to write, and the settled values its introduction must agree with.
export function plan(product,options){
  const {set}=settle(product,options),names=detailLabels(product.category);
  return {labels:names.filter((_,i)=>!set[FIELDS[i]]),settled:Object.fromEntries(FIELDS.map((f,i)=>[names[i],set[f]]).filter(([,v])=>v&&v!==set["Care instructions"]))};
}
// Returns the text, the labels without a verified value and notes for Review.
export function describe(raw,product,{shipping="",options={}}={}){
  raw=raw&&typeof raw==="object"?raw:{};
  const category=product.category,{info,item,facts,source,set,notes,bare:plainPiece,box,diamond}=settle(product,options);
  const proof=source+"\n"+Object.values(set).join("\n"),proven=judge(proof);
  // A model that ignored the structure wrote one text. Its parts are used the same way.
  const own=standardDescription(typeof raw.description==="string"?raw.description:"",category).split("\n"+info.heading);
  const written=collect(Array.isArray(raw.details)?raw.details.map(d=>[d?.label,d?.value]):pairsOf((own[1]||"").replace(/^• /gm,"")),category);
  const bare=plainPiece&&!written.Gemstone,values={},open=[];
  for(const f of FIELDS){
    const label=info.labels?.[f]||f,known=facts[f]||"";
    if(set[f]){values[f]=set[f];continue}
    if(bare&&STONE.includes(f)){values[f]=NONE;continue}
    let v=written[f]||"";
    // "Box clasp with safety lock" keeps "Box clasp" when only that much is stated.
    if(v&&!proven(f,v,item)){const part=v.split(/\s+(?:with|and)\s+|,\s*/i)[0];if(part!==v&&proven(f,part,item)){notes.push(label+": \""+v+"\" is only partly in your facts and was shortened.");v=part}}
    if(v&&!proven(f,v,item)){if(!known)notes.push(label+": \""+v+"\" is not in your facts and was left out.");v=""}
    // The model may word a fact differently, but every number and word of it must still be there.
    if(known&&(!v||!numbers(known).every(n=>numbers(v).includes(n))||!(known.toLowerCase().match(/\p{L}+/gu)||[]).every(w=>FILLER.has(w)||v.toLowerCase().includes(w.slice(0,5)))))v=known;
    if(f==="Included items")v=(v||upper(item))+", "+box;
    if(f==="Total diamond weight"&&v)v=weightText(v,"",diamond?"diamonds":"stones");
    if(!v)v={"Product type":info.type||item,Design:plain(product.name)}[f]||"";
    if(!v)open.push(label);
    values[f]=v?upper(v):ASK;
  }
  const other=gemsIn(values.Gemstone).length&&!/diamond/i.test(values.Gemstone);
  const lines=FIELDS.map(f=>"• "+(f==="Total diamond weight"&&other?"Total gemstone weight":info.labels?.[f]||f)+": "+values[f]);
  let intro=plain(raw.intro)||plain(own[0]);
  if(intro&&(!supports(proof)(intro)||!gemsIn(intro).every(g=>gemsIn(proof).includes(g))))notes.push("The introduction states a number, stone, purity or origin that is not in your facts. Check it.");
  if(!intro)intro=[product.name,...String(product.facts||"").split("\n").filter(l=>!/^[^:]{2,40}:/.test(l))].map(x=>plain(x).replace(/\.$/,"")).filter(Boolean).join(". ")+".";
  if(bare)notes.push("Your facts name no stone, so the stone fields say \""+NONE+"\". Add the stone under Product details if there is one.");
  if(open.length)notes.push("Your details do not name "+open.join(", ")+". The description says \""+ASK+"\" there. Add them to the product details and write a new description, or type them in.");
  return {text:intro+"\n\n"+info.heading+"\n"+lines.join("\n")+"\n\nShipping\n"+shippingText(shipping),open,notes};
}
