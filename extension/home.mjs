// Products: the product list and the state of running Etsy drafts.
import * as db from "./store.mjs";
import {statusLabels} from "./logic.mjs";
import {buildPreset} from "./presets.mjs";
import {count} from "./messages.mjs";
import {$,el,notice,state,statusClass} from "./ui.mjs";
import {refreshHistory} from "./errorbar.mjs";
import {page} from "./pages.mjs";
import {fillCreate,replaceForm,showUnfinished} from "./newlisting.mjs";
import {openJob} from "./review.mjs";
import {showQueue} from "./queue.mjs";
import {showSetup} from "./settings.mjs";
import {api} from "./shop.mjs";
import {saveDraftState} from "./drafts.mjs";
export async function refresh(){
  try{
    let rows=await db.summaries(),q=$("search").value.trim().toLowerCase();state.jobErrors=rows.filter(j=>j.status==="error"||j.status==="generating"&&Date.now()-j.updated>120000).map(j=>({...j,error:j.error||"Writing was interrupted. Open the product and click Write the listing again."}));await refreshHistory();
    $("stats").replaceChildren(...[["Products",rows.length],["To review",rows.filter(j=>j.status==="review").length],["Drafts in Etsy",rows.filter(j=>j.status==="etsy_created").length],["Need attention",rows.filter(j=>j.status==="error"||j.status==="generating"&&Date.now()-j.updated>120000).length]].map(([k,v])=>{let n=el("div",null,"stat");n.append(el("span",k),el("strong",v));return n}));
    showUnfinished();showSetup();showQueue();$("jobs").replaceChildren();
    for(const j of rows.filter(j=>(j.name+" "+j.sku).toLowerCase().includes(q))){
      const row=el("div",null,"job"),left=el("div",null,"job-left"),b=el("button",j.status==="review"?"Review":"Open","secondary small");
      left.append(el("strong",j.name),el("small",j.sku+" · "+count(j.photoCount,"photo")),el("span",statusLabels[j.status]||j.status,"pill "+statusClass(j.status)));
      b.onclick=()=>openJob(j.id);const copy=el("button","Duplicate","secondary small"),actions=el("div",null,"job-actions");copy.onclick=()=>duplicateJob(j.id);const del=el("button","Delete","secondary small");del.onclick=()=>deleteJob(j.id);actions.append(b,copy,del);row.append(left,actions);$("jobs").append(row)
    }
    if(!$("jobs").children.length)$("jobs").append(el("p",rows.length?"Nothing matches your search.":"No products yet. Click Create listing and add photos of your first one.","empty"));
  }catch(e){notice(e.message,true)}
}
// Drafts that were still running when the panel was closed. One request covers all of them.
let syncing=false;
export async function syncDrafts(){
  if(syncing||!state.backendKey)return;
  syncing=true;let running=false;
  try{
    const waiting=(await db.summaries()).filter(j=>["queued","writing"].includes(j.etsyJob?.status));
    if(waiting.length){
      const known=new Map((await api("/drafts")).map(r=>[r.id,r]));
      for(const j of waiting){const result=known.get(j.etsyJob.id);if(!result)continue;if(result.status===j.etsyJob.status)running=true;else{await saveDraftState(j,result);running||=["queued","writing"].includes(result.status)}}
      if(!$("home").hidden)await refresh();
    }
  }catch{/* The list keeps its last known state; the next visit tries again. */}
  finally{syncing=false}
  if(running)setTimeout(()=>{if(!$("home").hidden&&!document.hidden)syncDrafts()},5000);
}
$("refresh").onclick=()=>{refresh();syncDrafts()};$("search").oninput=refresh;
window.addEventListener("focus",()=>{if(!$("home").hidden){refresh();syncDrafts()}else if(state.job&&state.job.id&&!$("review").hidden)db.get(state.job.id).then(j=>{if(j?.status==="simulated"&&state.job.status!=="simulated")openJob(j.id)})});
export async function deleteJob(id){
  try{
    const job=await db.get(id);if(!job)throw Error("Product not found.");
    if(job.status==="generating"&&Date.now()-job.updated<120000||["queued","writing"].includes(job.etsyJob?.status))throw Error("This product is still being written or sent. Try again when that is finished.");
    if(!confirm("Delete "+job.product.sku+" from this browser, including its photos? This cannot be undone. A draft in Etsy, the draft history on your server and backups stay."))return;
    await db.remove(id);if(state.job?.id===id)state.job=null;
    page("home");notice(job.product.sku+" deleted from this browser.");
  }catch(e){notice(e.message,true)}
}
async function duplicateJob(id){
  try{
    const job=await db.get(id);if(!job)throw Error("Product not found.");
    startDuplicate(job.product,job.details,job.etsyDetails);
  }catch(e){notice(e.message,true)}
}
export function startDuplicate(product,details,etsyDetails){
  if(!replaceForm())return;page("new");
  fillCreate(buildPreset({product,details,etsyDetails}),product.sku);$("create").elements.sku.focus();
}
