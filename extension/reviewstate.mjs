// Review: reading the fields, saving while typing and the list of open points.
import * as db from "./store.mjs";
import {normalizedResult,statusLabels} from "./logic.mjs";
import {count} from "./messages.mjs";
import {$,notice,showSaveState,state,statusClass} from "./ui.mjs";
import {fieldTarget,goTo} from "./errorbar.mjs";
import {etsyFields,readEtsyReview} from "./shop.mjs";
import {retryEligible,running,wasSent} from "./drafts.mjs";
export function reviewValues(){
  const r={...state.job?.result,title:$("title").value,description:$("description").value,tags:$("tags").value.split("\n").map(x=>x.trim()).filter(Boolean)};
  const details=Object.fromEntries(detailsFields.map(f=>[f,$(f).value.trim()]));details.sharedQuantity=$("sharedQuantity").checked;details.lengthOptions=$("reviewLengthLabel").hidden?"":$("reviewLengths").value.trim();
  return {r,details}
}
export const sourceFields={name:"editProductName",category:"editProductCategory",facts:"editProductFacts",materials:"editProductMaterials"};
export const sourceValues=()=>Object.fromEntries(Object.entries(sourceFields).map(([key,id])=>[key,$(id).value.trim()]));
// Materials go to Etsy as entered. The other three also shaped the generated text, so they need a new generation.
export function sourceChanged(product){const now=sourceValues();return ["name","category","facts"].some(k=>now[k]!==String(product[k]||"").trim())}
// Review edits are saved while typing. Save review and Create Etsy Draft also check them.
let unsaved=null,saveTimer=0,saving=Promise.resolve();
export function reviewChanged(){
  if(!state.job)return;
  showTodo();unsaved=state.job.id;showSaveState("Saving…");clearTimeout(saveTimer);saveTimer=setTimeout(flushReview,500);
}
export function flushReview(){
  clearTimeout(saveTimer);const j=state.job,mine=unsaved&&unsaved===j?.id;unsaved=null;
  if(!mine)return saving;
  const {r,details}=reviewValues(),source=sourceValues(),changed=sourceChanged(j.product),etsyDetails=readEtsyReview();
  j.details=details;j.etsyDetails=etsyDetails;j.product.materials=source.materials;if(j.result)j.result=normalizedResult(r);
  const {images,video}=j.product,result=j.result;
  saving=saving.then(()=>db.update(j.id,s=>{
    Object.assign(s,{details,etsyDetails,result});Object.assign(s.product,{materials:source.materials,images,video:video||null});
    if(changed)s.sourceDraft=source;else delete s.sourceDraft;
    // An edited listing is no longer the one that was tested or copied.
    if(!s.etsyJob&&["simulated","prepared"].includes(s.status))j.status=s.status="review";
  })).then(()=>{
    if(unsaved||state.job?.id!==j.id||$("review").hidden)return;
    showSaveState("Saved");showStatus(state.job);
  }).catch(e=>{showSaveState("Not saved");notice("Could not save your edits: "+e.message,true)});
  return saving;
}
window.addEventListener("pagehide",flushReview);document.addEventListener("visibilitychange",()=>{if(document.hidden)flushReview()});
export function showStatus(j){$("reviewStatus").textContent=running(j.etsyJob)?"Creating the draft":statusLabels[j.status]||j.status;$("reviewStatus").className="pill "+statusClass(j.status);$("reviewHint").textContent=hint(j)}
// What the seller does next with the Etsy draft. It changes as soon as the state of the draft changes.
function hint(j){
  if(retryEligible(j.etsyJob))return "Etsy did not create this draft. Correct the settings, then click Retry rejected draft.";
  if(j.etsyJob?.status==="uncertain")return "The draft is not finished. Click Resume draft to add what is missing.";
  if(j.etsyJob?.status==="created")return "This listing is in Etsy. You publish it there yourself.";
  if(j.etsyJob)return "The server is creating the draft. You can close the panel.";
  return j.status==="simulated"?"The local test is passed. Click Create Etsy Draft when the listing is ready.":"Read the text and check every section. Nothing is sent to your shop until you click Create Etsy Draft.";
}
// What only an Etsy draft needs. The local checks do not ask for these.
const needed={taxonomy_id:"Choose the Etsy category.",shipping_profile_id:"Choose the shipping profile.",readiness_state_id:"Choose the processing profile.",who_made:"Choose who made it.",when_made:"Choose when it was made."};
function reviewTodo(){
  const j=state.job;if(!j?.result)return [];
  const out=[...state.reviewIssues],d=readEtsyReview();
  if(!j.product.images.some(i=>i.kind==="original"))out.push({field:"photos",message:"Mark at least one real photo."});
  if(!(Number($("price").value)>0))out.push({field:"price",message:"Enter the price."});
  if(!(Number($("quantity").value)>0))out.push({field:"quantity",message:"Enter the quantity."});
  for(const [key,message] of Object.entries(needed))if(!d[key])out.push({field:etsyFields[key],message});
  if(!d.confirm)out.push({field:"liveReviewConfirm",message:"Tick the final confirmation."});
  return out;
}
const reviewCards={reviewDrop:()=>count(state.job.product.images.length,"photo"),contentCard:()=>"Ready",saleCard:()=>{const n=$("variants").value.split("\n").filter(x=>x.trim()).length;return n?count(n,"variation"):"Ready"},etsyCard:()=>"Ready"};
// Shows what is left per section and in the fixed bar. Returns the unfinished sections.
export function showTodo(){
  const j=state.job,todo=reviewTodo(),locked=wasSent(j),counts={},last=todo.length===1&&todo[0].field==="liveReviewConfirm";
  for(const i of todo){const id=fieldTarget(i.field,"review")?.closest(".card")?.id;if(id)counts[id]=(counts[id]||0)+1}
  for(const [id,ready] of Object.entries(reviewCards)){
    const pill=$(id).querySelector("summary .pill"),n=counts[id];pill.hidden=!state.job?.result;if(pill.hidden)continue;
    pill.textContent=n&&!locked?n+" to do":ready();pill.className="pill "+(n&&!locked?"warn":"good");
  }
  // The confirmation is the last step: it appears when nothing else is left. Only then the button looks ready.
  $("confirmLabel").hidden=locked||!j?.result||!last&&!$("liveReviewConfirm").checked;
  $("reviewTodo").hidden=locked||!todo.length||last;$("reviewTodo").textContent="Next: "+todo[0]?.message;
  for(const [id,label] of [["createEtsy","Create Etsy Draft"],["retryActual","Retry rejected draft"]]){
    const b=$(id),sending=!!j&&state.submitting===j.id;b.className=todo.length&&!sending?"secondary":"primary";
    b.textContent=sending?"Sending…":todo.length?count(todo.length,"thing")+" left":label;b.disabled=sending||!j?.result||id==="createEtsy"&&!!j.etsyJob;
  }
  return locked?{}:counts;
}
$("reviewTodo").onclick=()=>goTo(fieldTarget(reviewTodo()[0]?.field,"review"));
// Finished sections start closed. Generated text always starts open until a draft exists, because it must be read.
export function arrangeReview(j){const counts=showTodo();for(const id of Object.keys(reviewCards))$(id).open=!!counts[id]||id==="contentCard"&&!j.etsyJob}
// Names the first open point instead of sending an incomplete draft.
export function readyForDraft(){if(state.writing){notice("Wait for the new text, then create the draft.",true,false);return false}const [first]=reviewTodo();if(!first)return true;goTo(fieldTarget(first.field,"review"));notice(first.message,true,false);return false}
export const detailsFields=["price","quantity","production","shipping","dimensions","variants"];
