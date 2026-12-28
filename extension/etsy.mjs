import {sameFamily} from "./categories.mjs";
// "2020_2026" means 2020 or later. Etsy renames it every year; the backend sends Etsy's current name.
export const whenMadeOptions=[["","Select when made"],["made_to_order","Made to Order"],["2020_2026","2020 or later"],["2010_2019","2010–2019"]];
function categoryOf(text){const x=String(text||"").toLowerCase();if(/\b(earrings?|hoops?)\b/.test(x))return "Earrings";if(/\bbangles?\b/.test(x))return "Bangles";if(/\bbracelets?\b/.test(x))return "Bracelets";if(/\brings?\b/.test(x))return "Rings";if(/\bnecklaces?\b/.test(x))return "Necklaces";if(/\bpendants?\b/.test(x))return "Pendants";if(/\bchains?\b/.test(x))return "Chains";return ""}
export function sourceConflicts(product,result={}){
  const issues=[],base=product.category,source=categoryOf(product.name),suggested=categoryOf(result.categorySuggestion),title=categoryOf(result.title);
  for(const [field,value] of [["Product name",source],["AI category suggestion",suggested],["Listing title",title]])if(value&&base!=="Other"&&!sameFamily(value,base))issues.push(field+" indicates "+value+" but selected product category is "+base+". Correct the source and regenerate.");
  const carat=text=>String(text||"").match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:ctw|ct)(?![a-z])/i)?.[1];
  const skuCt=carat(product.sku);
  let total=String(result.description||"").match(/(?:total (?:carat weight|diamond weight)|total weight)\s*[:–-]?\s*(\d+(?:\.\d+)?)\s*(?:ctw|ct)\b/i)?.[1];
  total=total??String(result.description||"").match(/(\d+(?:\.\d+)?)\s*(?:ctw|ct)\s+in total\b/i)?.[1];
  if(total!==undefined&&skuCt!==undefined&&Number(total)!==Number(skuCt))issues.push("Description total carat weight conflicts with SKU. Verify source details.");
  if(/\[(?:N|TBD|INSERT[^\]]*)\]/i.test(result.description||""))issues.push("Remove unresolved placeholders from the description.");
  const mismatches=(product.images||[]).filter(im=>{let n=carat(im.name);return skuCt!==undefined&&n!==undefined&&Number(n)!==Number(skuCt)});
  if(mismatches.length)issues.push("SKU indicates "+skuCt+" ct, but "+mismatches.length+" photo filename(s) indicate a different carat weight. Replace with verified matching product photos.");
  return issues
}
export function backendUrl(input){
  const url=new URL(String(input||"http://127.0.0.1:8765"));
  if(url.username||url.password||url.search||url.hash||url.pathname!=="/")throw Error("Enter only the backend origin, without path or credentials.");
  if(url.origin!=="http://127.0.0.1:8765"&&!(url.protocol==="https:"&&!url.port&&/^[a-z0-9-]+\.up\.railway\.app$/.test(url.hostname)))throw Error("Use the Railway HTTPS domain or local 127.0.0.1:8765.");
  return url.origin
}
// Uploads and backups carry photos and may take minutes. Only reads are repeated: a repeated write could act twice.
export async function localApi(key,path,body,origin="http://127.0.0.1:8765",wait=ms=>new Promise(r=>setTimeout(r,ms))){
  if(!/^\/[a-z0-9/-]+$/i.test(path)||path.startsWith("//"))throw Error("Invalid backend route");
  const read=body===undefined,seconds=/^\/(drafts(\/\w+\/retry)?|backups(\/.*)?)$/.test(path)?300:90;
  for(let attempt=0;;attempt++){
    const again=read&&attempt<1;let resp;
    try{resp=await fetch(backendUrl(origin)+path,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(seconds*1000),method:read?"GET":"POST",headers:{"X-Studio-Key":key,"Content-Type":"application/json"},...(read?{}:{body:JSON.stringify(body)})})}
    catch(e){
      if(e.name==="TimeoutError")throw Error("The backend did not answer within "+seconds+" seconds.");
      if(again){await wait(1500);continue}
      throw Error("The backend cannot be reached. Check the connection and that the backend is running.");
    }
    if(again&&[502,503,504].includes(resp.status)){await wait(1500);continue}
    let result;try{result=await resp.json()}catch{throw Error("Backend not ready (HTTP "+resp.status+"). Check Railway deployment and retry connection, not draft creation.")}
    if(!resp.ok)throw Object.assign(Error(result.error||"Backend request failed"),{status:resp.status});
    return result;
  }
}
export function livePayload(job,live){
  const d=job.details||{},p=job.product,r=job.result;
  if(!live.confirm||!p.images.some(i=>i.kind==="original"))throw Error("Actual Etsy drafts require explicit confirmation and a genuine unedited product photo.");
  const missing=["taxonomy_id","shipping_profile_id","readiness_state_id"].filter(k=>!/^\d+$/.test(String(live[k]))||Number(live[k])<1);
  if(missing.length)throw Error("Missing Etsy settings: "+missing.join(", "));
  if(!["i_did","collective"].includes(live.who_made)||!whenMadeOptions.slice(1).some(x=>x[0]===live.when_made))throw Error("Complete who-made and when-made fields.");
  if(!Number.isFinite(Number(d.price))||Number(d.price)<=0||!/^\d+$/.test(String(d.quantity))||Number(d.quantity)<1||Number(d.quantity)>999)throw Error("Enter verified price and quantity (1-999); demo values cannot be used.");
  const optional=Object.fromEntries(["return_policy_id","shop_section_id"].filter(k=>/^[1-9]\d*$/.test(String(live[k]??""))).map(k=>[k,live[k]]));
  const conflicts=sourceConflicts(p,r);if(conflicts.length)throw Error(conflicts.join(" | "));
  return {sku:p.sku,category:p.category,title:r.title,description:r.description,tags:r.tags,materials:p.materials||"",price:d.price,quantity:d.quantity,taxonomy_id:live.taxonomy_id,shipping_profile_id:live.shipping_profile_id,readiness_state_id:live.readiness_state_id,who_made:live.who_made,when_made:live.when_made,...optional,confirm:true};
}
export async function encodeImages(images){
  return Promise.all(images.map(async im=>{
    let bytes=new Uint8Array(await im.blob.arrayBuffer()),binary="";
    for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {name:im.name,mime:im.mime,kind:im.kind,data:btoa(binary)}
  }))
}
