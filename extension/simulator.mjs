import {verifyDraft,localSimulationDetails} from "./logic.mjs";import {recordError} from "./errors.mjs";import {get,put} from "./store.mjs";
const $=id=>document.getElementById(id);
let job,expected,loaded=false,simulation;
function notify(t,err=false){$("notice").textContent=t;$("notice").className=err?"error":"";if(err)recordError(t,"simulator",job?.product?.sku).catch(()=>{})}
function readActual(){return {sku:$("sku").value,title:$("title").value,description:$("description").value,tags:$("tags").value.split("\n"),category:$("category").value,materials:$("materials").value,price:$("price").value,quantity:$("quantity").value,production:$("production").value,shipping:$("shipping").value,variants:$("variants").value}}
$("images").onchange=()=>{for(const img of $("photos").querySelectorAll("img"))URL.revokeObjectURL(img.src);$("photos").replaceChildren();for(const f of $("images").files){const row=document.createElement("div"),im=document.createElement("img"),t=document.createElement("div");row.className="photo";im.src=URL.createObjectURL(f);im.alt=f.name;t.textContent=f.name;row.append(im,t);$("photos").append(row)}};
$("form").onsubmit=async e=>{
 e.preventDefault();
 if(!loaded||!job)return;
 $("draft").disabled=true;
 try{
 const current=await get(job.id);
 if(!current||current.updated!==job.updated)throw Error("Product changed since test started. Reopen simulator.");
 const actual=readActual();if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("Populated form no longer matches reviewed data.");
 let files=[...$("images").files];if(files.length!==job.product.images.length)throw Error("Image count mismatch.");
 for(let i=0;i<files.length;i++){const p=job.product.images[i];if(files[i].name!==p.name||files[i].size!==p.blob.size||files[i].type!==p.mime)throw Error("Image mismatch.");let [a,b]=await Promise.all([crypto.subtle.digest("SHA-256",await files[i].arrayBuffer()),crypto.subtle.digest("SHA-256",await p.blob.arrayBuffer())]);if(String(new Uint8Array(a))!==String(new Uint8Array(b)))throw Error("Image checksum mismatch.")}
 verifyDraft(job.product,job.result,simulation.details);
 job.status="simulated";job.simulation={id:"LOCAL-"+job.id.slice(0,8),verifiedAt:Date.now(),images:files.length,status:"draft",realEtsy:false,demoFields:simulation.demoFields};await put(job);
 notify("PASS: Local draft saved. "+job.simulation.id+" · "+files.length+" verified photos. No Etsy listing was created.");$("form").querySelectorAll("input,textarea,button").forEach(x=>x.disabled=true);
 }catch(e){notify(e.message,true)}
};
async function main(){
 try{
  const id=new URLSearchParams(location.search).get("job");if(!/^[a-f0-9-]{36}$/i.test(id||""))throw Error("Missing valid local job.");
  job=await get(id);if(!job||job.status!=="review")throw Error("Open an approved listing review first.");
  simulation=localSimulationDetails(job.details);
  const inventory=verifyDraft(job.product,job.result,simulation.details);
  const p=job.product,r=job.result,d=simulation.details;
  if(simulation.demoFields.length){$("demoFields").hidden=false;$("demoFields").textContent="DEMO ONLY — test fixtures used for: "+simulation.demoFields.join(", ")+". They are not verified or exported as actual product details."}
  expected={sku:p.sku,title:r.title,description:r.description,tags:r.tags,category:p.category,materials:p.materials||"",price:String(d.price),quantity:String(d.quantity),production:d.production,shipping:d.shipping,variants:JSON.stringify(inventory)};
  // Only this extension-owned test form is ever populated.
  for(const [k,v] of Object.entries(expected)){$(k).value=Array.isArray(v)?v.join("\n"):v;$(k).dispatchEvent(new Event("input",{bubbles:true}))}
  const transfer=new DataTransfer();for(const im of p.images)transfer.items.add(new File([im.blob],im.name,{type:im.mime}));
  $("images").files=transfer.files;$("images").dispatchEvent(new Event("change",{bubbles:true}));
  loaded=true;$("draft").disabled=false;notify("Form populated automatically. Verifying fields and original image bytes before saving a local draft.");
  $("form").requestSubmit($("draft"));
 }catch(e){notify(e.message,true)}
}
main();
