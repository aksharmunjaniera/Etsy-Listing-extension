import {CATEGORIES,categoryInfo} from "./categories.mjs";
const headings=Object.values(CATEGORIES).map(c=>c.heading).join("|");
const inlineHeading=new RegExp("([.!?])\\s+(?:"+headings+")[ \\t]*:?","gi"),headingLine=new RegExp("^(?:"+headings+")\\s*:?$","i"),spacedHeading=new RegExp("\\n+("+headings+")\\n","g");
export const METALS=["14K Yellow Gold","14K Rose Gold","14K White Gold","18K Yellow Gold","18K Rose Gold","18K White Gold"];
export function materialRows(sku,p14,p18,qty){
  const base=String(sku).trim().replace(/-(?:14K|18K)-(?:YG|RG|WG)$/i,"");
  if(!/^[\w.-]{1,72}$/.test(base))throw Error("Enter a valid base SKU (max 72 characters).");
  if(![p14,p18].every(v=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<1e8))throw Error("Enter verified 14K and 18K prices.");
  if(!/^\d+$/.test(String(qty))||Number(qty)<1||Number(qty)>999)throw Error("Quantity must be 1-999; enter quantity (not the 18K price).");
  return METALS.map((m,i)=>base+"-"+m.slice(0,3)+"-"+["YG","RG","WG"][i%3]+" | "+m+" | "+Number(i<3?p14:p18)+" | "+qty).join("\n");
}
export function standardDescription(value,category){
 const heading=categoryInfo(category).heading;
 return String(value||"").replace(/\r\n/g,"\n").replace(inlineHeading,"$1\n\n"+heading).split("\n").map(line=>{
   const plain=line.replace(/^\s*#{1,6}\s*/,"").replace(/\*\*([^*]+)\*\*/g,"$1").trim();
   if(headingLine.test(plain))return heading;
   return plain.replace(/^(?:[-*]|\d+\.)\s+/,"• ");
 }).join("\n").replace(spacedHeading,"\n\n$1\n").replace(/\n{3,}/g,"\n\n").trim();
}
export function parseLengths(str){
 const options=String(str||"").split(",").map(x=>x.trim()).filter(Boolean);
 if(options.length>30||new Set(options.map(x=>x.toLowerCase())).size!==options.length||options.some(x=>x.length>45))throw Error("Enter up to 30 unique verified length options (45 characters each).");
 return options;
}
export function templateDetails(details,sku,p14,p18){
 const quantity=details.quantity||"10";
 return {...details,quantity,price:String(p14),dimensions:"Material",variants:materialRows(sku,p14,p18,quantity),sharedQuantity:true,materialTemplate:true};
}
export function identifiableMedia(images){
 return images.length>0&&images.every(i=>i.kind==="packaging"||/\bfaq\b|faqs|frequently.asked|(?:yellow|white|rose)[ _-]*gold|(?:^|[-_ ])(?:yg|wg|rg)(?:[-_ .]|$)/i.test(i.name));
}
export function mediaOrder(images){
 const rank=i=>{
 const n=i.name.toLowerCase();
 if(/\bfaq\b|faqs|frequently.asked/.test(n))return 8;
 if(i.kind==="packaging")return 7;
 const c=/yellow[ _-]*gold|(?:^|[-_ ])yg(?:[-_ .]|$)/i.test(n)?0:/white[ _-]*gold|(?:^|[-_ ])wg(?:[-_ .]|$)/i.test(n)?2:/rose[ _-]*gold|(?:^|[-_ ])rg(?:[-_ .]|$)/i.test(n)?4:10;
 if(c===10)return 6;
 return c+(i.kind==="generated"||/model|lifestyle|on.hand|on.wrist/i.test(n)?1:0);
 };
 return [...images].sort((a,b)=>rank(a)-rank(b)|| (a.kind==="original"?-1:0)-(b.kind==="original"?-1:0));
}

export function draftMediaOrder(images){
 const ordered=identifiableMedia(images)?mediaOrder(images):[...images];
 const n=ordered.findIndex(i=>i.kind==="original");
 if(n>0)ordered.unshift(...ordered.splice(n,1));
 return ordered;
}
