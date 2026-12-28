// The product details image: a spec sheet, tag or screenshot that is only read. It is never a product photo and never goes to Etsy.
import {categoryInfo,categoryNames} from "./categories.mjs";
import {COLOURS,OTHER_METALS,PURITIES,emptyChoices} from "./variants.mjs";
const clean=(x,max=200)=>typeof x==="string"||typeof x==="number"?String(x).replace(/\s+/g," ").trim().slice(0,max):"";
// In a product folder the details image is recognised by its name. "detail.jpg" is not enough, it may be a close-up.
export const isDetailsFile=name=>/^(?:product[ _-]?)?(?:details|specs?|specifications?|spec[ _-]?sheet)(?:[ _-]?\d+)?\.\w+$/i.test(name);
export async function fingerprint(blob){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(b=>b.toString(16).padStart(2,"0")).join("")}
// Stops the details image from entering the photos of the same product.
export async function refuseDetails(files,hash){
  if(hash)for(const f of files)if(await fingerprint(f)===hash)throw Error(f.name+" is the product details image. It is only for reading and cannot be a product photo.");
}
// "1,299.50", "1,25,000" and "1,20" as numbers.
const toNumber=t=>Number(/^\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/.test(t)?t.replaceAll(",",""):t.replace(",","."));
export const numbers=text=>(String(text).match(/\d+(?:[.,]\d+)*|[.,]\d+/g)||[]).map(toNumber);
// Claims that matter to a buyer, with the ways a sheet writes them.
const CLAIMS=[[/\b(?:lab|laboratory|cvd|hpht)\b/i,/\blab|lgd|cvd|hpht/i],[/\b(?:natural|mined|genuine|earth)\b/i,/\bnat\b|natural|mined|genuine|earth/i],[/\bsolid\b/i,/solid/i],[/\b(?:plated|filled|vermeil)\b/i,/plate|fill|vermeil/i],
  [/\bsterling\b/i,/sterling|925/i],[/\bplatinum\b/i,/platin|\bpt|\bplat\b/i],[/\bigi\b/i,/igi/i],[/\bgia\b/i,/gia/i],[/\bcertifi\w*/i,/cert|igi|gia|sgl/i],[/\byellow gold\b/i,/yellow|yg\b|\by\b/i],[/\bwhite gold\b/i,/white|wg\b|\bw\b/i],[/\brose gold\b/i,/rose|pink|rg\b|\br\b/i]];
// Tells whether the text of the image supports a value. The model returns both, so a guessed number has no counterpart.
export function supports(text){
  const known=numbers(text);
  // "18K" needs a purity in the text. Another 18, such as "18 mm", does not prove it.
  const purity=value=>[...String(value).matchAll(/(\d{1,2})\s*(?:k|kt|karat)\b/gi)].every(([,n])=>RegExp("(?<![\\d.,])"+Number(n)+"\\s*(?:k|(?:ct|carat)\\.?\\s*(?:(?:yellow|white|rose)\\s*)?gold)","i").test(text));
  return value=>numbers(value).every(n=>known.some(k=>Math.abs(k-n)<1e-9))&&purity(value)&&CLAIMS.every(([claim,proof])=>!claim.test(value)||proof.test(text));
}
const NOT_SELLING=/cost|margin|profit|supplier|vendor|making|labou?r|purchase|wholesale/i;
const PRIVATE=/cost|margin|profit|supplier|vendor|making|labou?r|purchase|wholesale|customer|\bclient|phone|\bmobile|address|e-?mail|\brate\b|discount|invoice|\border\b/i;
function currencies(value){
  const v=clean(value,12).toUpperCase(),code=/^[A-Z]{3}$/.exec(v);
  return code?[v]:/^US ?\$/.test(v)?["USD"]:/₹|^RS\b|RUPEE/.test(v)?["INR"]:v.includes("€")?["EUR"]:v.includes("£")?["GBP"]:v.includes("$")?["USD","CAD","AUD","NZD","SGD","HKD"]:[];
}
const facts=[["metal","Metal"],["metalWeight","Metal weight"],["stone","Gemstone"],["stoneShape","Stone shape"],["stoneWeight",""],["stoneCount","Number of stones"],["quality","Color/clarity"],["setting","Setting"],["closure","Closure"],["certificate","Certificate"]];
// Turns the answer of the model into values for the form. Everything uncertain becomes a note instead of a value.
export function safeDetails(raw={},shopCurrency=""){
  raw=raw&&typeof raw==="object"?raw:{};const text=clean(raw.text,20000),seen=supports(text),notes=[],lines=[],form={};
  if(!text)throw Error("No text could be read in the product details image. Use a sharper or larger image.");
  const take=(label,value,max)=>{const v=clean(value,max);if(!v)return "";if(seen(v))return v;notes.push(label+": \""+v+"\" could not be confirmed in the image.");return ""};
  const sku=clean(raw.sku,80),fixed=sku.replace(/[\s/\\]+/g,"-"),plain=x=>x.toLowerCase().replace(/[^\p{L}\p{Nd}]/gu,"");
  if(sku){if(/^[\w.-]{1,80}$/.test(fixed)&&plain(fixed)&&plain(text).includes(plain(fixed)))form.sku=fixed;else notes.push("SKU: \""+sku+"\" could not be confirmed in the image.")}
  form.name=take("Name",raw.name,180);form.category=categoryNames.includes(raw.category)?raw.category:"";
  form.materials=clean(raw.materials,300).split(",").map(x=>x.trim().replace(/\p{Pd}/gu," ")).filter(x=>x&&seen(x)&&!/[^\p{L}\p{Nd}\s]/u.test(x)).slice(0,13).join(", ");
  for(const [key,label] of facts){const name=label||(/diamond/i.test(clean(raw.stone))?"Total diamond weight":"Total stone weight"),v=take(name,raw[key]);if(v)lines.push(name+": "+v)}
  for(const x of [...list(raw.measurements),...list(raw.other)]){const label=clean(x?.label,40).replace(/:$/,"");if(!label||PRIVATE.test(label))continue;const v=take(label,x?.value);if(v)lines.push(label+": "+v)}
  // Prices: only a selling price in the currency of the shop.
  const money=clean(raw.currency,12),possible=currencies(money),foreign=!!shopCurrency&&!!possible.length&&!possible.includes(shopCurrency);
  const priced=value=>{const n=numbers(value)[0];return numbers(value).length===1&&n>0&&n<1e8&&seen(clean(value))?String(n):""};
  const prices={},wanted=[...list(raw.metalPrices).map(x=>[metalName(x?.metal),x?.price]).filter(x=>x[0]&&clean(x[1]))];
  if(NOT_SELLING.test(clean(raw.priceLabel))&&(clean(raw.price)||wanted.length))notes.push("Price: the image labels it \""+clean(raw.priceLabel,40)+"\", so it was not used as the selling price.");
  else if(foreign&&(clean(raw.price)||wanted.length))notes.push("Price: the image shows "+money+", but your shop sells in "+shopCurrency+". Enter the price yourself.");
  else{
    for(const [metal,price] of wanted){const p=priced(price);if(p&&seen(metal))prices[metal]=p;else notes.push("Price for "+metal+" could not be confirmed in the image.")}
    if(clean(raw.price)){const p=priced(raw.price);if(p)form.price=p;else notes.push("Price: \""+clean(raw.price,40)+"\" could not be confirmed in the image.")}
  }
  if((form.price||Object.keys(prices).length)&&money&&!shopCurrency)notes.push("Price: the image shows "+money+". Check that your shop sells in this currency.");
  const quantity=clean(raw.quantity,10);if(/^\d{1,3}$/.test(quantity)&&Number(quantity)>0&&seen(quantity))form.quantity=quantity;
  // Several metals with their own price, or several sizes, are variations. One of each is a fact.
  const colours=COLOURS.filter(c=>list(raw.colours).some(x=>clean(x).toLowerCase()===c.toLowerCase())&&seen(c)),metals=Object.keys(prices);
  const known=categoryInfo(form.category).sizes,sizes=[...new Set(list(raw.sizes).map(x=>clean(x,45)).filter(x=>x&&seen(x)&&!/[/|]/.test(x)).map(x=>known.find(k=>k.toLowerCase()===x.toLowerCase())||x))].slice(0,40);
  const choices=emptyChoices();
  if(metals.length>1){
    Object.assign(choices,{purities:PURITIES.filter(p=>prices[p]),metals:OTHER_METALS.filter(m=>prices[m]),prices});
    if(choices.purities.length)choices.colours=colours;
    if(choices.purities.length&&!colours.length)notes.push("Gold colours: tick the colours you offer under Variations.");
  }else if(metals.length&&!form.price)form.price=prices[metals[0]];
  if(sizes.length>1)choices.sizes=sizes;else if(sizes.length)lines.push(categoryInfo(form.category).sizeName+": "+sizes[0]);
  if(!form.category)notes.unshift("Category: not recognised. Choose it yourself.");
  notes.push(...list(raw.unclear).map(x=>clean(x,160)).filter(x=>x&&!PRIVATE.test(x)).slice(0,8).map(x=>"Unclear: "+x));
  return {form:Object.fromEntries(Object.entries(form).filter(x=>x[1])),facts:lines.slice(0,40),choices:metals.length>1||sizes.length>1?choices:null,notes};
}
function list(x){return Array.isArray(x)?x:[]}
function metalName(value){const v=clean(value,40),k=/^(\d{1,2})\s*(?:k|kt|ct|karat)\b/i.exec(v);return k?PURITIES.find(p=>p===Number(k[1])+"K"):OTHER_METALS.find(m=>v.toLowerCase().includes(m.toLowerCase().split(" ").at(-1)))}
const labelOf=line=>/^\s*([^:]{2,40}):/.exec(line)?.[1].trim().toLowerCase();
// Adds lines to facts. A line with the same label is replaced, because template facts describe another product.
// With "keep" the existing line stays, because the seller typed it.
export function mergeFacts(base,lines,keep=false){
  const old=String(base||"").split("\n"),taken=new Set((keep?old:lines).map(labelOf).filter(Boolean)),open=l=>!labelOf(l)||!taken.has(labelOf(l));
  return (keep?[...old,...lines.filter(open)]:[...old.filter(open),...lines]).join("\n").trim();
}
export function removeFacts(base,lines){const gone=new Set(lines);return String(base||"").split("\n").filter(l=>!gone.has(l)).join("\n").trim()}
