// AI generation of a whole listing or one part of it.
import * as db from "./store.mjs";
import {addUsage,generate,generatePart} from "./ai.mjs";
import {recordError} from "./errors.mjs";
import {applyAltTexts} from "./photos.mjs";
import {$,el,notice,showGeneration,state,viewing} from "./ui.mjs";
import {explain} from "./messages.mjs";
import {goTo} from "./errorbar.mjs";
import {refresh} from "./home.mjs";
import {flushReview,reviewValues,sourceChanged} from "./reviewstate.mjs";
import {lockReview,openJob,showNotes} from "./review.mjs";
import {retryEligible} from "./drafts.mjs";
// Generation runs in the background. "acted" tells whether the user moved on to something else meanwhile.
let acted=false;
for(const type of ["pointerdown","keydown"])window.addEventListener(type,()=>{acted=true},true);
$("generationOpen").onclick=()=>openJob($("generation").dataset.job);
export const aiSettings=details=>({mode:state.mode,key:state.key,model:state.model,photoDetail:state.photoDetail,consent:state.consent,details,shippingNote:state.saleDefaults.shippingLines});
// During a folder queue one product is generated at a time, so a single request is served next.
export async function generateNow(job){
  if(!state.queue)return run(job);
  await db.update(job.id,s=>{Object.assign(s,{status:"queued",error:"",first:Date.now()})});
  if(viewing(job.id))await openJob(job.id);notice(job.product.sku+" is next in the queue.");
}
// A quiet run belongs to the folder queue and never takes the seller away from another page. Returns the failure text.
export async function run(job,quiet=false){
  if(state.busy)throw Error("Another listing is being written. Try again when it is ready.");
  state.busy=true;acted=false;$("start").disabled=!quiet;
  const sku=job.product.sku,ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),90000);let failure="";
  try{
    // The panel may also be open in a tab. Only one of them takes a waiting product.
    let mine=true;await db.update(job.id,s=>{if(quiet&&s.status!=="queued"){mine=false;return}s.status="generating";s.error="";delete s.first});if(!mine)return "";
    showGeneration("Writing "+sku+"… You can keep working.");
    if(viewing(job.id))await openJob(job.id);else if(!$("home").hidden)refresh();
    window.dispatchEvent(new Event("era-queue"));
    const made=await generate(job.product,aiSettings(job.details),ctrl.signal);
    await db.update(job.id,s=>{if(s.etsyDetails)s.etsyDetails.confirm=false;applyAltTexts(s.product.images,job.product.images,made.altTexts);Object.assign(s,{result:made.result,descriptionNotes:made.notes||[],usage:made.usage,generationMode:state.mode,error:"",status:"review"})});
  }catch(e){
    failure=e.name==="AbortError"?"Gemini did not answer in time. Try again.":String(e.message).slice(0,400);
    await db.update(job.id,s=>{s.status="error";s.error=failure}).catch(()=>{});
  }finally{clearTimeout(timer);state.busy=false;$("start").disabled=false}
  showGeneration(failure?sku+" failed: "+explain(failure).text:sku+" is ready.",job.id);
  if(failure)await recordError(failure,"generation",sku).catch(()=>{});
  // A failure is shown once, at the top of the opened product.
  if(viewing(job.id)||!quiet&&!acted){await openJob(job.id);if(failure)goTo($("reviewError"));else notice("The listing is written. Read it and check every section.");return failure}
  if(!$("home").hidden)refresh();else if(state.job&&!$("review").hidden)$("retry").disabled=false;
  return failure;
}
// Replaces only the title, the description or the tags. The rest of the listing is not touched.
async function newPart(part,button){
  const j=state.job,shown=()=>part==="tags"?$("tags").value.split("\n").map(x=>x.trim()).filter(Boolean):$(part).value;
  if(state.writing)throw Error("Wait until the current text is written.");
  if(!j?.result)throw Error("Write the listing first.");
  if(state.submitting||j.etsyJob&&!retryEligible(j.etsyJob))throw Error("This listing was already sent to Etsy.");
  if(sourceChanged(j.product))throw Error("You changed the product details. Click Save details and write new text instead.");
  const show=value=>{$(part).value=[].concat(value).join("\n");$("liveReviewConfirm").checked=false;$(part).dispatchEvent(new Event("input",{bubbles:true}))};
  state.writing=true;if(state.job)lockReview(state.job);button.textContent="Writing…";
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
  try{
    const {r,details}=reviewValues(),made=await generatePart(part,j.product,r,aiSettings(details),ctrl.signal);
    // The seller may have opened something else meanwhile. Then the text goes straight to the saved product.
    await flushReview();const here=viewing(j.id);
    const saved=await db.update(j.id,s=>{
      if(made.usage)s.usage=addUsage(s.usage,made.usage);
      if(made.notes)s.descriptionNotes=made.notes;
      if(here||!s.result)return;
      s.result[part]=made.value;if(s.etsyDetails)s.etsyDetails.confirm=false;if(["simulated","prepared"].includes(s.status))s.status="review";
    });
    if(!saved)return;
    if(!here){showGeneration(j.product.sku+": the new "+part+(part==="tags"?" are":" is")+" ready.",j.id);return}
    const before=shown(),undo=el("button","Undo","secondary small undo");undo.type="button";undo.onclick=()=>{show(before);undo.remove()};
    state.job.usage=saved.usage;state.job.descriptionNotes=saved.descriptionNotes;showNotes(state.job);button.parentElement.querySelectorAll('.undo[data-part="'+part+'"]').forEach(n=>n.remove());undo.dataset.part=part;button.after(undo);
    show(made.value);
  }catch(e){throw e.name==="AbortError"?Error("Gemini did not answer in time. Try again."):e}
  finally{clearTimeout(timer);state.writing=false;button.textContent="New "+part;if(state.job)lockReview(state.job)}
}
document.querySelectorAll("[data-new]").forEach(b=>b.onclick=()=>newPart(b.dataset.new,b).catch(e=>notice(e.message,true)));
