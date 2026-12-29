// Etsy drafts: creating, following, resuming and freeing.
import * as db from "./store.mjs";
import {encodeImages,livePayload} from "./etsy.mjs";
import {parseVariants} from "./logic.mjs";
import {altText} from "./photos.mjs";
import {parseLengths} from "./template.mjs";
import {recordError} from "./errors.mjs";
import {count,draftText,explain} from "./messages.mjs";
import {$,el,notice,showProblem,state,viewing} from "./ui.mjs";
import {goTo,showFailure} from "./errorbar.mjs";
import {flushReview,readyForDraft,reviewChanged,showStatus,showTodo} from "./reviewstate.mjs";
import {lockReview,openJob,saveReview} from "./review.mjs";
import {actualStatus,api,defaultsFor,etsyFields} from "./shop.mjs";
// A listing that was sent belongs to Etsy: nothing here reaches it any more. Only a rejected draft can be corrected and sent again.
export function wasSent(j){return !!j?.etsyJob&&!retryEligible(j.etsyJob)}
// Also locked from the click on Create Etsy Draft, so that what is shown is what is sent. A failure unlocks it again.
export function isLocked(j){return wasSent(j)||!!j&&state.submitting===j.id}
export const running=job=>["queued","writing"].includes(job?.status);
export function retryEligible(job){return !!job&&!job.listing_id&&(job.status==="blocked"||(job.status==="uncertain"&&job.progress==="Failed at: Creating Etsy draft"&&job.error?.includes("Etsy HTTP 400")))}
function updateRetryButton(j){lockReview(j);$("copyDiagnostics").hidden=!j.etsyJob;$("retryActual").hidden=!retryEligible(j.etsyJob);
  const unfinished=j.etsyJob?.status==="uncertain"&&!retryEligible(j.etsyJob);
  $("createEtsy").hidden=!!j.etsyJob;$("resumeDraft").hidden=!unfinished;$("freeSku").hidden=!(unfinished||j.etsyJob?.status==="created");showSent(j);showTodo();
}
const draftLink=id=>/^\d+$/.test(String(id))?"https://www.etsy.com/your/shops/me/listing-editor/edit/"+id:"";
// Where the listing is now: above the fields, and as steps in the bar while the server works.
function showSent(j){
  const job=j.etsyJob,link=draftLink(job?.listing_id),busy=running(job),step=/^Uploading photo (\d+)\/(\d+)/.exec(job?.progress||"");
  $("sentBox").hidden=!wasSent(j);$("sentUpdate").hidden=job?.status!=="created";$("sentOpen").hidden=!link;if(link)$("sentOpen").href=link;
  $("sentText").textContent=busy?"This listing is being sent to Etsy.":job?.status==="created"?"Sent to Etsy. Edit the draft there. Below is what was sent.":"This listing was sent to Etsy, but the draft is not finished. It cannot be changed here.";
  $("draftSteps").hidden=!busy;$("etsyProgress").hidden=!job||busy;if(!busy)return;
  $("draftStep").textContent=draftText(job);if(step){$("draftProgress").max=step[2];$("draftProgress").value=step[1]-1}else $("draftProgress").removeAttribute("value");
}
export function fillEtsyReview(j){
  let d=j.etsyDetails||defaultsFor(j.product.category);
  // Products saved before a setting existed start with the saved default, which must be confirmed.
  if(!j.etsyJob){
    const saved=defaultsFor(j.product.category),added=Object.fromEntries(["return_policy_id","shop_section_id","gpsr_manufacturer","gpsr_responsible","gpsr_safety_warnings"].filter(k=>d[k]===undefined).map(k=>[k,saved[k]]));
    d={...d,...added,confirm:d.confirm&&!Object.values(added).some(Boolean)};
  }
  for(const [key,id] of Object.entries(etsyFields))$(id).value=d[key]||"";$("liveReviewConfirm").checked=!!d.confirm;if(j.etsyJob)renderJob(j.etsyJob,$("etsyProgress"),true);updateRetryButton(j);if(j.etsyJob&&state.backendKey)refreshActual(j).catch(e=>notice(e.message,true))}
// The points left for the seller are always listed. Review shows a failure and the link to the draft at the top of the page.
export function renderJob(job,target,review=false){target.hidden=false;target.replaceChildren(el("p",draftText(job)));if(job.error&&job.status==="created")target.append(el("p",job.error,"hint"));else if(job.error&&!review){const box=el("div",null,"message error");showProblem(box,job.error);target.append(box)}if(!review&&draftLink(job.listing_id)){let a=el("a","Open draft "+job.listing_id+" in Etsy");a.href=draftLink(job.listing_id);a.target="_blank";a.rel="noopener noreferrer";target.append(a)}}
export async function saveDraftState(j,result){
  const known={etsyJob:result};
  if(result.status==="created")Object.assign(known,{status:"etsy_created",error:""});
  else if(["queued","writing"].includes(result.status))Object.assign(known,{status:"review",error:""});
  else if(["uncertain","blocked"].includes(result.status))Object.assign(known,{status:"error",error:[result.progress,result.error].filter(Boolean).join(": ")});
  const changed=j.etsyJob?.status!==result.status;Object.assign(j,known);await db.update(j.id,s=>Object.assign(s,known));
  if(state.job?.id!==j.id)return;
  Object.assign(state.job,known);if($("review").hidden)return;
  renderJob(result,$("etsyProgress"),true);updateRetryButton(state.job);showStatus(state.job);
  showProblem($("reviewError"),state.job.error);
  if(state.job.error&&changed){$("notice").hidden=true;goTo($("reviewError"));recordError(state.job.error,"review",state.job.product.sku).catch(()=>{})}
}
async function refreshActual(j){const result=await api("/drafts/"+j.etsyJob.id);await saveDraftState(j,result);return result}
// Follows a job until it ends. A few failed status reads do not matter: the server keeps working.
async function watchDraft(j){
  for(let i=0,failed=0;i<180;i++){
    let r;try{r=await refreshActual(j);failed=0}catch(e){if(++failed>4){notice("The server keeps working on the draft, but the panel cannot see how far it is. Open Products in a few minutes. Reason: "+explain(e.message).text,true);return}}
    if(r&&!running(r)){
      if(r.status==="created")notice(j.product.sku+": "+(r.error?"the draft is in Etsy. Check the points listed under Etsy draft before you publish.":"the draft is in Etsy and complete. Check it there before you publish."));
      return;
    }
    await new Promise(done=>setTimeout(done,2000));
  }
  notice("The server is still working on the draft. Products shows when it is finished.");
}
async function submitActual(j,retry=false){
  if(j.etsyJob&&!retry)throw Error("This product already has an Etsy draft.");if(retry&&!retryEligible(j.etsyJob))throw Error("This draft cannot be sent again.");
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
    if(e.status===409&&job){await saveDraftState(j,job);throw Error("This SKU already has an Etsy draft. Its status is shown under Etsy draft.")}
    if(!running(job)&&job?.status!=="created")throw e;
  }
  j.error="";await saveDraftState(j,job);notice("The server is creating the draft with "+count(p.images.length,"photo")+". You can close the panel.");
  await watchDraft(j);
}
$("retryActual").onclick=async()=>{if(state.submitting||!readyForDraft())return;if(!confirm("Did you look at your drafts in Etsy, and is there no draft of this product? Only then send it again with the corrected settings."))return;state.submitting=state.job.id;showTodo();try{let j=await saveReview();lockReview(j);await submitActual(j,true)}catch(e){showFailure(e)}finally{state.submitting=false;if(state.job)updateRetryButton(state.job)}};
$("resumeDraft").onclick=async()=>{
  if(state.submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  const j=state.job;if(!j?.etsyJob)return;
  state.submitting=true;$("resumeDraft").disabled=true;
  try{await actualStatus();await saveDraftState(j,await api("/drafts/"+j.etsyJob.id+"/resume",{}));notice("Continuing on the same Etsy draft.");await watchDraft(j)}
  catch(e){notice(e.message,true)}finally{state.submitting=false;$("resumeDraft").disabled=false}
};
$("freeSku").onclick=async()=>{
  const j=state.job;if(!j?.etsyJob||!confirm("Did you delete the draft of "+j.product.sku+" in Etsy? The server checks this first. Then you can create a new draft here."))return;
  $("freeSku").disabled=true;
  try{
    await flushReview();await actualStatus();await api("/drafts/"+j.etsyJob.id+"/release",{});
    await db.update(j.id,s=>{delete s.etsyJob;Object.assign(s,{status:"review",error:""});if(s.etsyDetails)s.etsyDetails.confirm=false});
    if(viewing(j.id))await openJob(j.id);notice("You can create a new draft of "+j.product.sku+". Check the listing first.");
  }catch(e){notice(e.message,true)}finally{$("freeSku").disabled=false}
};
$("applyEtsyDefaults").onclick=()=>{if(!state.job)return;let d=defaultsFor(state.job.product.category);for(const [k,id] of Object.entries(etsyFields))if(d[k])$(id).value=d[k];$("liveReviewConfirm").checked=false;reviewChanged();notice("Your saved Etsy settings are filled in. Check them, then tick the confirmation again.")};

$("createEtsy").onclick=async()=>{if(state.job?.etsyJob)return;if(state.submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  if(!readyForDraft())return;
  state.submitting=state.job.id;showTodo();
  try{
    const job=await saveReview();lockReview(job);
    await submitActual(job);
  }catch(e){showFailure(e)}
  finally{
    state.submitting=false;if(state.job)updateRetryButton(state.job);
  }};
