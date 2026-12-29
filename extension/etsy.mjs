import {categoryLabel,sameFamily} from "./categories.mjs";
// "2020_2026" means 2020 or later. Etsy renames it every year; the backend sends Etsy's current name.
export const whenMadeOptions=[["","Select when made"],["made_to_order","Made to Order"],["2020_2026","2020 or later"],["2010_2019","2010–2019"]];
const words={Earrings:/\b(earrings?|hoops?)\b/,Anklets:/\b(anklets?|ankle (bracelets?|chains?))\b/,Bangles:/\bbangles?\b/,Bracelets:/\bbracelets?\b/,Rings:/\brings?\b/,Necklaces:/\bnecklaces?\b/,Pendants:/\bpendants?\b/,Chains:/\bchains?\b/};
// Every category a text names. "Spring ring clasp" and "jump ring" are parts, not products.
export function categoriesIn(text){
  const x=String(text||"").toLowerCase().replace(/\b(?:spring|jump|split|bolt)[ -]rings?\b|\bring[ -]clasps?\b/g," ");
  return Object.keys(words).filter(name=>words[name].test(x));
}
// The words cannot prove a mistake, so the seller may confirm the category. The answer holds for this category and these words only.
export function categoryConflict(product,result={}){
  const base=product.category;if(["Other","Sets"].includes(base))return null;
  const found=[["the product name",product.name],["the title",result.title],["the AI suggestion",result.categorySuggestion]].flatMap(([label,text])=>{const named=categoriesIn(text);return named.length&&!named.some(n=>sameFamily(n,base))?[[label,named]]:[]});
  if(!found.length)return null;
  const names=[...new Set(found.flatMap(x=>x[1]))].sort(),[checked,accepted=""]=String(product.categoryChecked||"").split(":");
  if(checked===base&&names.every(n=>accepted.split(",").includes(n)))return null;
  return {key:base+":"+names.join(","),message:"The product category is "+categoryLabel(base)+", but "+found.map(([label,named])=>label+" says "+named.map(categoryLabel).join(" and ")).join(", ")+"."};
}
export function sourceConflicts(product,result={}){
  const issues=[];
  const carat=text=>String(text||"").match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:ctw|ct)(?![a-z])/i)?.[1];
  const skuCt=carat(product.sku);
  let total=String(result.description||"").match(/(?:total (?:carat|diamond|gemstone) weight|total weight)\s*[:–-]?\s*(\d+(?:\.\d+)?)\s*(?:ctw|ct)\b/i)?.[1];
  total=total??String(result.description||"").match(/(\d+(?:\.\d+)?)\s*(?:ctw|ct)\s+in total\b/i)?.[1];
  if(total!==undefined&&skuCt!==undefined&&Number(total)!==Number(skuCt))issues.push("The total carat weight in the description differs from the one in the SKU. Check both.");
  if(/\[(?:N|TBD|INSERT[^\]]*)\]/i.test(result.description||""))issues.push("The description still contains a placeholder in square brackets. Replace or remove it.");
  const mismatches=(product.images||[]).filter(im=>{let n=carat(im.name);return skuCt!==undefined&&n!==undefined&&Number(n)!==Number(skuCt)});
  if(mismatches.length)issues.push("The SKU says "+skuCt+" ct, but the file name of "+mismatches.length+(mismatches.length===1?" photo names":" photos names")+" a different carat weight. Use photos of this product.");
  return issues
}
export function backendUrl(input){
  const url=new URL(String(input||"http://127.0.0.1:8765"));
  if(url.username||url.password||url.search||url.hash||url.pathname!=="/")throw Error("Enter only the server address, such as https://your-service.up.railway.app, with nothing after it.");
  if(url.origin!=="http://127.0.0.1:8765"&&!(url.protocol==="https:"&&!url.port&&/^[a-z0-9-]+\.up\.railway\.app$/.test(url.hostname)))throw Error("The server address must be your Railway address (https://….up.railway.app) or http://127.0.0.1:8765 for the server on this computer.");
  return url.origin
}
// Uploads and backups carry photos and may take minutes. Only reads are repeated: a repeated write could act twice.
export async function localApi(key,path,body,origin="http://127.0.0.1:8765",wait=ms=>new Promise(r=>setTimeout(r,ms))){
  if(!/^\/[a-z0-9/-]+$/i.test(path)||path.startsWith("//"))throw Error("Invalid backend route");
  const read=body===undefined,seconds=/^\/(drafts(\/\w+\/retry)?|cleanup|backups(\/.*)?)$/.test(path)?300:90;
  for(let attempt=0;;attempt++){
    const again=read&&attempt<1;let resp;
    try{resp=await fetch(backendUrl(origin)+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(seconds*1000),method:read?"GET":"POST",headers:{"X-Studio-Key":key,"Content-Type":"application/json"},...(read?{}:{body:JSON.stringify(body)})})}
    catch(e){
      if(e.name==="TimeoutError")throw Error("The server did not answer within "+seconds+" seconds.");
      if(again){await wait(1500);continue}
      throw Error("The server cannot be reached.");
    }
    if(again&&[502,503,504].includes(resp.status)){await wait(1500);continue}
    let result;try{result=await resp.json()}catch{throw Error("Server not ready (HTTP "+resp.status+"). Check the Railway deployment.")}
    if(!resp.ok)throw Object.assign(Error(result.error||"The server refused the request."),{status:resp.status});
    return result;
  }
}
export function livePayload(job,live){
  const d=job.details||{},p=job.product,r=job.result;
  if(!live.confirm||!p.images.some(i=>i.kind==="original"))throw Error("Tick the final confirmation and mark at least one genuine photo first.");
  const missing=["taxonomy_id","shipping_profile_id","readiness_state_id"].filter(k=>!/^\d+$/.test(String(live[k]))||Number(live[k])<1);
  if(missing.length)throw Error("Choose these Etsy settings first: "+missing.map(k=>({taxonomy_id:"Etsy category",shipping_profile_id:"shipping profile",readiness_state_id:"processing profile"})[k]).join(", ")+".");
  if(!["i_did","collective"].includes(live.who_made)||!whenMadeOptions.slice(1).some(x=>x[0]===live.when_made))throw Error("Choose who made it and when it was made.");
  if(!Number.isFinite(Number(d.price))||Number(d.price)<=0||!/^\d+$/.test(String(d.quantity))||Number(d.quantity)<1||Number(d.quantity)>999)throw Error("Enter the price and a quantity from 1 to 999.");
  const optional=Object.fromEntries(["return_policy_id","shop_section_id"].filter(k=>/^[1-9]\d*$/.test(String(live[k]??""))).map(k=>[k,live[k]]));
  for(const k of ["gpsr_manufacturer","gpsr_responsible"])if(/^(seller|[1-9]\d*)$/.test(live[k]||""))optional[k]=live[k];
  if(live.gpsr_safety_warnings?.trim())optional.gpsr_safety_warnings=live.gpsr_safety_warnings.trim();
  const category=categoryConflict(p,r),conflicts=[...(category?[category.message+" Correct it or confirm the category."]:[]),...sourceConflicts(p,r)];if(conflicts.length)throw Error(conflicts.join(" | "));
  return {sku:p.sku,category:p.category,title:r.title,description:r.description,tags:r.tags,materials:p.materials||"",price:d.price,quantity:d.quantity,taxonomy_id:live.taxonomy_id,shipping_profile_id:live.shipping_profile_id,readiness_state_id:live.readiness_state_id,who_made:live.who_made,when_made:live.when_made,...optional,confirm:true};
}
export async function encodeImages(images){
  return Promise.all(images.map(async im=>{
    let bytes=new Uint8Array(await im.blob.arrayBuffer()),binary="";
    for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {name:im.name,mime:im.mime,kind:im.kind,...(im.alt?{alt:im.alt}:{}),...(im.altBy?{altBy:im.altBy}:{}),data:btoa(binary)}
  }))
}
