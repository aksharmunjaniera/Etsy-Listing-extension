// Etsy drafts: creating, following, resuming and freeing.
import * as db from "./store.mjs";
import {encodeImages,livePayload} from "./etsy.mjs";
import {parseVariants} from "./logic.mjs";
import {altText} from "./photos.mjs";
import {parseLengths} from "./template.mjs";
import {$,el,notice,state,viewing} from "./ui.mjs";
import {flushReview,readyForDraft,reviewChanged,showStatus,showTodo} from "./reviewstate.mjs";
import {lockReview,openJob,saveReview} from "./review.mjs";
import {actualStatus,api,defaultsFor,etsyFields} from "./shop.mjs";
export function retryEligible(job){return !!job&&!job.listing_id&&(job.status==="blocked"||(job.status==="uncertain"&&job.progress==="Failed at: Creating Etsy draft"&&job.error?.includes("Etsy HTTP 400")))}
function updateRetryButton(j){lockReview(j);$("copyDiagnostics").hidden=!j.etsyJob;$("retryActual").hidden=!retryEligible(j.etsyJob);$("retryActual").disabled=!retryEligible(j.etsyJob);
  const unfinished=j.etsyJob?.status==="uncertain"&&!retryEligible(j.etsyJob);
  $("createEtsy").hidden=!!j.etsyJob;$("confirmLabel").hidden=!!j.etsyJob&&!retryEligible(j.etsyJob);$("resumeDraft").hidden=!unfinished;$("freeSku").hidden=!(unfinished||j.etsyJob?.status==="created");showTodo();
}
export function fillEtsyReview(j){
  let d=j.etsyDetails||defaultsFor(j.product.category);
  // Products saved before a setting existed start with the saved default, which must be confirmed.
  if(!j.etsyJob){
    const saved=defaultsFor(j.product.category),added=Object.fromEntries(["return_policy_id","shop_section_id","gpsr_manufacturer","gpsr_responsible","gpsr_safety_warnings"].filter(k=>d[k]===undefined).map(k=>[k,saved[k]]));
    d={...d,...added,confirm:d.confirm&&!Object.values(added).some(Boolean)};
  }
  for(const [key,id] of Object.entries(etsyFields))$(id).value=d[key]||"";$("liveReviewConfirm").checked=!!d.confirm;$("createEtsy").disabled=!j.result||!!j.etsyJob;updateRetryButton(j);$("etsyProgress").hidden=!j.etsyJob;if(j.etsyJob)renderJob(j.etsyJob,$("etsyProgress"));if(j.etsyJob&&state.backendKey)refreshActual(j).catch(e=>notice(e.message,true))}
export function renderJob(job,target){target.hidden=false;target.replaceChildren(el("p",job.status+" - "+(job.progress||"")));if(job.error)target.append(el("p",job.error,job.status==="created"?"hint":"error"));if(/^\d+$/.test(String(job.listing_id))){let a=el("a","Open Etsy listing "+job.listing_id);a.href="https://www.etsy.com/your/shops/me/listing-editor/edit/"+job.listing_id;a.target="_blank";a.rel="noopener noreferrer";target.append(a)}}
export async function saveDraftState(j,result){
  const known={etsyJob:result};
  if(result.status==="created")Object.assign(known,{status:"etsy_created",error:""});
  else if(["queued","writing"].includes(result.status))Object.assign(known,{status:"review",error:""});
  else if(["uncertain","blocked"].includes(result.status))Object.assign(known,{status:"error",error:[result.progress,result.error].filter(Boolean).join(": ")});
  const changed=j.etsyJob?.status!==result.status;Object.assign(j,known);await db.update(j.id,s=>Object.assign(s,known));
  if(state.job?.id!==j.id)return;
  Object.assign(state.job,known);if($("review").hidden)return;
  renderJob(result,$("etsyProgress"));updateRetryButton(state.job);showStatus(state.job);$("createEtsy").disabled=true;
  $("reviewError").textContent=state.job.error||"";$("reviewError").hidden=!state.job.error;if(state.job.error&&changed)notice(state.job.error,true);
}
async function refreshActual(j){const result=await api("/drafts/"+j.etsyJob.id);await saveDraftState(j,result);return result}
// Follows a job until it ends. A few failed status reads do not matter: the backend keeps working.
async function watchDraft(j){
  for(let i=0,failed=0;i<180;i++){
    let r;try{r=await refreshActual(j);failed=0}catch(e){if(++failed>4){notice("The draft job continues in the backend, but its status cannot be read: "+e.message,true);return}}
    if(r&&!["queued","writing"].includes(r.status)){
      if(r.status==="created")notice(j.product.sku+": "+(r.error?"Draft saved. Check the listed points in Etsy, then complete compliance checks before publishing.":"API fields and inventory verified. Draft only; complete Etsy manual compliance checks before publishing."));
      return;
    }
    await new Promise(done=>setTimeout(done,2000));
  }
  notice("Draft job is still running. Overview shows when it finishes.");
}
async function submitActual(j,retry=false){
  if(j.etsyJob&&!retry)throw Error("Actual Etsy job already exists.");if(retry&&!retryEligible(j.etsyJob))throw Error("Retry is not allowed for this job.");
  await actualStatus();const p=livePayload(j,j.etsyDetails),v=parseVariants(j.details.variants,j.details.dimensions);
  Object.assign(p,{dimensions:v.dimensions,variants:v.rows,shared_quantity:!!j.details.sharedQuantity,length_options:j.product.category==="Bracelets"?parseLengths(j.details.lengthOptions):[],auto_attributes:j.product.category!=="Other",source_facts:j.product.facts});
  p.images=(await encodeImages(j.product.images)).map((im,i)=>({...im,alt:altText(j.product,j.product.images[i])}));if(j.product.video)p.video=(await encodeImages([j.product.video]))[0];
  notice("Checking the settings with Etsy and sending the photos…");
  let job;
  try{job=await api(retry?"/drafts/"+j.etsyJob.id+"/retry":"/drafts",retry?{...p,confirmed_no_draft:true}:p)}
  catch(e){
    // A clear refusal queued nothing. Without an answer the job may exist, so look it up instead of sending it again.
    if(e.status&&e.status!==409&&e.status<500)throw e;
    job=(await api("/drafts")).find(r=>r.sku.toLowerCase()===j.product.sku.toLowerCase());
    if(e.status===409&&job){await saveDraftState(j,job);throw Error("This SKU already has an Etsy draft job. Its status is shown under Etsy draft settings.")}
    if(!["queued","writing","created"].includes(job?.status))throw e;
  }
  j.error="";await saveDraftState(j,job);notice("Etsy draft job started. You can close the panel; the backend continues.");
  await watchDraft(j);
}
$("retryActual").onclick=async()=>{if(state.submitting||!readyForDraft())return;if(!confirm("I have checked Etsy Shop Manager and verified that no draft exists for this exact product. Retry the rejected draft with the corrected settings?"))return;state.submitting=true;$("retryActual").disabled=true;try{let j=await saveReview();await submitActual(j,true)}catch(e){notice(e.message,true)}finally{state.submitting=false;if(state.job)updateRetryButton(state.job)}};
$("resumeDraft").onclick=async()=>{
  if(state.submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  const j=state.job;if(!j?.etsyJob)return;
  state.submitting=true;$("resumeDraft").disabled=true;
  try{await actualStatus();await saveDraftState(j,await api("/drafts/"+j.etsyJob.id+"/resume",{}));notice("Continuing on the same Etsy draft.");await watchDraft(j)}
  catch(e){notice(e.message,true)}finally{state.submitting=false;$("resumeDraft").disabled=false}
};
$("freeSku").onclick=async()=>{
  const j=state.job;if(!j?.etsyJob||!confirm("Continue only if you deleted this draft in Etsy. The backend checks Etsy first. Free "+j.product.sku+" for a new draft?"))return;
  $("freeSku").disabled=true;
  try{
    await flushReview();await actualStatus();await api("/drafts/"+j.etsyJob.id+"/release",{});
    await db.update(j.id,s=>{delete s.etsyJob;Object.assign(s,{status:"review",error:""});if(s.etsyDetails)s.etsyDetails.confirm=false});
    if(viewing(j.id))await openJob(j.id);notice(j.product.sku+" is free again. Check the listing, then create a new draft.");
  }catch(e){notice(e.message,true)}finally{$("freeSku").disabled=false}
};
$("applyEtsyDefaults").onclick=()=>{if(!state.job)return;let d=defaultsFor(state.job.product.category);for(const [k,id] of Object.entries(etsyFields))if(d[k])$(id).value=d[k];$("liveReviewConfirm").checked=false;reviewChanged();notice("Etsy defaults applied. Verify each field and confirm before retrying.")};

$("createEtsy").onclick=async()=>{if(state.job?.etsyJob)return;if(state.submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  if(!readyForDraft())return;
  state.submitting=true;
  $("createEtsy").disabled=true;
  try{
    const job=await saveReview();
    await submitActual(job);
  }catch(e){notice(e.message,true)}
  finally{
    state.submitting=false;
    $("createEtsy").disabled=!state.job?.result||!!state.job.etsyJob;
  }};
