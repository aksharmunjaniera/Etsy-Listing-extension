export const REFERENCE_ID="4646882900";
export const METALS=["14K Yellow Gold","14K Rose Gold","14K White Gold","18K Yellow Gold","18K Rose Gold","18K White Gold"];
export function materialRows(sku,p14,p18,qty){
  const base=String(sku).trim().replace(/-(?:14K|18K)-(?:YG|RG|WG)$/i,"");
  if(!/^[\w.-]{1,72}$/.test(base))throw Error("Enter a valid base SKU (max 72 characters).");
  if(![p14,p18].every(v=>Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<1e8))throw Error("Enter verified 14K and 18K prices; reference prices are never copied.");
  if(!/^\d+$/.test(String(qty))||Number(qty)<1||Number(qty)>999)throw Error("Quantity must be 1-999; enter quantity (not the 18K price).");
  return METALS.map((m,i)=>base+"-"+m.slice(0,3)+"-"+["YG","RG","WG"][i%3]+" | "+m+" | "+Number(i<3?p14:p18)+" | "+qty).join("\n");
}
export function standardDescription(value,category){
 const headings={Bracelets:"Bracelet Details",Rings:"Ring Details",Earrings:"Earring Details",Necklaces:"Necklace Details",Pendants:"Pendant Details",Other:"Product Details"};
 const heading=headings[category]||headings.Other;
 return String(value||"").replace(/\r\n/g,"\n").replace(/([.!?])\s+(?:product|bracelet|ring|earring|necklace|pendant) details[ \t]*:?/gi,"$1\n\n"+heading).split("\n").map(line=>{
   const plain=line.replace(/^\s*#{1,6}\s*/,"").replace(/\*\*([^*]+)\*\*/g,"$1").trim();
   if(/^(?:product|bracelet|ring|earring|necklace|pendant) details\s*:?$/i.test(plain))return heading;
   return plain.replace(/^(?:[-*]|\d+\.)\s+/,"• ");
 }).join("\n").replace(/\n+((?:Bracelet|Ring|Earring|Necklace|Pendant|Product) Details)\n/g,"\n\n$1\n").replace(/\n{3,}/g,"\n\n").trim();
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

// Product creation and the six-material template do not depend on importing a reference.
export function referenceEligibility(category,taxonomy,ref){
 const bracelet=category==="Bracelets";
 const imported=ref?.listing_id===REFERENCE_ID&&/^\d+$/.test(String(ref?.taxonomy_id))&&Number(ref.taxonomy_id)>0;
 const matches=!!(bracelet&&imported&&String(taxonomy)===String(ref.taxonomy_id));
 const canCopy=matches&&Array.isArray(ref.attributes)&&ref.attributes.length>0;
 const message=!bracelet?"Reference attributes are for bracelets only. This product can continue without them.":!imported?"Optional: import the reference in Settings to copy its matching attributes.":!matches?"The selected Etsy taxonomy differs from the reference. Continue without reference attributes.":!canCopy?"No supported attributes were returned. Continue without them.":"Optional: confirm only if all imported attributes apply to this product.";
 return {bracelet,matches,canCopy,message};
}
export function referencePayload(category,taxonomy,ref,selected){
 const status=referenceEligibility(category,taxonomy,ref);
 if(selected&&!status.canCopy)throw Error(status.message);
 return status.matches?{reference_settings:true,reference_shop:ref.shop_id,reference_snapshot:ref,reference_attributes:!!selected}:{reference_attributes:false};
}

export function draftMediaOrder(images){
 const ordered=identifiableMedia(images)?mediaOrder(images):[...images];
 const n=ordered.findIndex(i=>i.kind==="original");
 if(n>0)ordered.unshift(...ordered.splice(n,1));
 return ordered;
}
