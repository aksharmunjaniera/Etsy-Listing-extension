// The fixed description format: introduction, product details in one order, shipping lines. Pure text work.
import {categoryInfo} from "./categories.mjs";
import {numbers,supports} from "./details.mjs";
import {standardDescription} from "./template.mjs";
export const SHIPPING_LINES="Made to order items ship in 10 to 20 days.\nIn stock items ship in 5 to 10 days.\nOur team member will assist you through the shipping process.";
// Shown to buyers where the seller gave no fact. Nothing is made up instead.
export const ASK="Please message us for details",NONE="Not applicable";
const FIELDS=["Product type","Design","Style","Role","Gemstone","Stone shape","Total diamond weight","Color/clarity","Setting","Material","Color","Length","Closure","Adjustability","Personalization","Included items","Care"];
const STONE=["Gemstone","Stone shape","Total diamond weight","Color/clarity","Setting"];
// The label of each field for a category. Only the measurement and closure fields differ; the order never does.
export const detailLabels=category=>FIELDS.map(f=>categoryInfo(category).labels?.[f]||f);
// Other names for the fields, as sellers and spec sheets write them.
const NAMES={"Product type":"type|item type",Design:"design|pattern",Style:"style",Role:"role|occasion|occasions",Gemstone:"gemstone|gemstones|stone|stones|stone type|diamond type|gem",
  "Stone shape":"stone shape|shape|cut|diamond shape|diamond cut|stone cut","Total diamond weight":"total diamond weight|total stone weight|total gemstone weight|total carat weight|total weight|diamond weight|stone weight|carat weight|tcw|ctw",
  "Color/clarity":"color/clarity|colour/clarity|color / clarity|clarity|quality|diamond quality|stone quality",Setting:"setting|setting type",Material:"material|materials|metal|metal type|metal purity|purity",Color:"color|colour|metal color|metal colour|gold color|gold colour",
  Length:"length|size",Closure:"closure|clasp|clasp type|lock",Adjustability:"adjustability|adjustable|resizable|resizing",Personalization:"personalization|personalisation|engraving","Included items":"included items|included|includes|pieces included|in the box",Care:"care|care instructions"};
const plain=v=>typeof v==="string"?v.replace(/\*\*/g,"").replace(/\s+/g," ").trim():"";
const EMPTY=/^(?:n\/?a|none|unknown|tbd|not (?:specified|stated|provided|available|known|applicable|supplied)|unspecified|-+|\[.*\])\.?$|message us/i;
function fieldOf(label,category){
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
const FILLER=new Set("a an and are as at by for from in is it item items of on one or the this to with piece pieces".split(" "));
function judge(source){
  const lower=source.toLowerCase(),seen=supports(source),negated=/\b(?:no|not|non|without)\b/;
  const named=(list,value)=>mentioned(list,value).every(w=>mentioned(list,lower).includes(w));
  // Closure, personalization and the like cannot be seen or guessed: each word needs a counterpart in the facts.
  const worded=(value,more="")=>(!negated.test(value.toLowerCase())||negated.test(lower))&&(value.toLowerCase().match(/\p{L}+/gu)||[]).every(w=>FILLER.has(w)||negated.test(w)||(lower+" "+more).includes(w.slice(0,5)));
  const grades=value=>(value.match(/\b(?:IF|FL|VVS|VS|SI|I[123])/g)||[]).every(g=>source.includes(g))&&(value.match(/\b[D-M]\b/g)||[]).every(l=>RegExp("\\b[D-M]*"+l+"[D-M]*\\b").test(source));
  return (field,value,item)=>{
    if(field==="Color")return named(COLOURS,value)||!mentioned(COLOURS,lower).length&&numbers(value).length===0;
    if(!seen(value)||!named(GEMS,value)||!named(METALS,value))return false;
    if(field==="Color/clarity")return grades(value);
    if(field==="Total diamond weight"||field==="Length")return /\d/.test(value)||worded(value);
    return ["Closure","Adjustability","Personalization","Included items"].includes(field)?worded(value,item):true;
  };
}
// Options the buyer can choose, read from the variation rows.
export function offered(variants={dimensions:[],rows:[]}){
  const at=test=>{const i=variants.dimensions.findIndex(test);return i<0?[]:[...new Set(variants.rows.map(r=>r.values[i]))]};
  return {metals:at(d=>/^(?:material|metal)/i.test(d)),sizes:at(d=>/size|length|diameter|chain/i.test(d))};
}
// Returns the text, the labels without a verified value and notes for Review.
export function describe(raw,product,{shipping="",options={}}={}){
  raw=raw&&typeof raw==="object"?raw:{};
  const category=product.category,info=categoryInfo(category),{metals=[],sizes=[]}=options,item=info.item,notes=[];
  const source=expand([product.name,product.facts,product.materials,...metals,...sizes].filter(Boolean).join("\n")),proven=judge(source);
  // A model that ignored the structure wrote one text. Its parts are used the same way.
  const own=standardDescription(typeof raw.description==="string"?raw.description:"",category).split("\n"+info.heading);
  const written=collect(Array.isArray(raw.details)?raw.details.map(d=>[d?.label,d?.value]):pairsOf((own[1]||"").replace(/^• /gm,"")),category);
  const facts=collect(pairsOf(String(product.facts||"").replace(/^\s*[•*-]\s*/gm,"")),category);
  for(const f of Object.keys(facts)){facts[f]=answer(f,facts[f]);if(!facts[f])delete facts[f]}
  if(!facts.Material&&product.materials&&mentioned(METALS,product.materials).length)facts.Material=product.materials.split(",").map(x=>x.trim()).filter(x=>mentioned(METALS,x).length).join(", ");
  if(!/\d/.test(facts.Material||"")){const pure=[...new Set((source.match(/\b\d{1,2}\s?k(?:t|arat)?\s+(?:(?:yellow|white|rose)\s+)?gold\b/gi)||[]).map(x=>x.replace(/\s+/g," ")))];if(pure.length)facts.Material=pure.join(", ")}
  if(metals.length){
    facts.Material=[...new Set(metals.map(m=>m.replace(/\b(?:yellow|white|rose)\s+/i,"")))].join(", ");
    const colours=[...new Set(metals.flatMap(m=>/\b(?:yellow|white|rose) gold/i.exec(m)||[]))];if(colours.length)facts.Color=colours.join(", ");
  }
  if(sizes.length)facts[info.sizeField||"Length"]=sizes.join(", ");
  const stones=mentioned(GEMS,source).length>0||/\b(?:stones?|gems?|gemstones?|carats?|ctw?|cts)\b/i.test(source.replace(/\d+\s*(?:ct|carat)\s*(?:\w+\s*)?gold/gi," ")),bare=!stones&&!written.Gemstone;
  const values={},open=[];
  for(const f of FIELDS){
    const label=info.labels?.[f]||f,known=facts[f]||"";let v=written[f]||"";
    if(bare&&STONE.includes(f)){values[f]=NONE;continue}
    // "Box clasp with safety lock" keeps "Box clasp" when only that much is stated.
    if(v&&!proven(f,v,item)){const part=v.split(/\s+(?:with|and)\s+|,\s*/i)[0];if(part!==v&&proven(f,part,item)){notes.push(label+": \""+v+"\" is only partly in your facts and was shortened.");v=part}}
    if(v&&!proven(f,v,item)){if(!known)notes.push(label+": \""+v+"\" is not in your facts and was left out.");v=""}
    // Numbers, metals and colours of the facts must all be there.
    if(known&&(!v||!numbers(known).every(n=>numbers(v).includes(n))||["Material","Color"].includes(f)&&!mentioned([...METALS,...COLOURS],known).every(w=>v.toLowerCase().includes(w))))v=known;
    if(!v)v={"Product type":info.type||item,Design:plain(product.name),Adjustability:info.fixed?NONE:"","Included items":info.single?"One "+item:"",Care:"Store separately and clean gently with a soft, dry cloth"}[f]||"";
    if(!v)open.push(label);
    values[f]=v?v[0].toUpperCase()+v.slice(1):ASK;
  }
  const other=mentioned(GEMS,values.Gemstone).length&&!/diamond/i.test(values.Gemstone);
  const lines=FIELDS.map(f=>"• "+(f==="Total diamond weight"&&other?"Total gemstone weight":info.labels?.[f]||f)+": "+values[f]);
  let intro=plain(raw.intro)||plain(own[0]);
  if(intro&&(!supports(source)(intro)||!mentioned(GEMS,intro).every(g=>mentioned(GEMS,source).includes(g))))notes.push("The introduction states a number, stone, purity or origin that is not in your facts. Check it.");
  if(!intro)intro=[product.name,...String(product.facts||"").split("\n").filter(l=>!/^[^:]{2,40}:/.test(l))].map(x=>plain(x).replace(/\.$/,"")).filter(Boolean).join(". ")+".";
  if(bare)notes.push("Your facts name no stone, so the stone fields say \""+NONE+"\". Add the stone under Verified source facts if there is one.");
  if(open.length)notes.push("No verified value for "+open.join(", ")+". The description says \""+ASK+"\" there. Add the facts and write a new description, or type them in.");
  const note=String(shipping||"").replace(/\r\n/g,"\n").trim()||SHIPPING_LINES;
  return {text:intro+"\n\n"+info.heading+"\n"+lines.join("\n")+"\n\nShipping\n"+note,open,notes};
}
