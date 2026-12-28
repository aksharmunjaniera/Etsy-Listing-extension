// Review: opening, locking and correcting a product.
import * as db from "./store.mjs";
import {createBuilder} from "./builder.mjs";
import {categoryLabel,categoryNames} from "./categories.mjs";
import {categoryConflict} from "./etsy.mjs";
import {autofillSaleDetails,cleanResult,localSimulationDetails,materialsProblem,parseVariants,validateProduct,verifyDraft} from "./logic.mjs";
import {altText} from "./photos.mjs";
import {buildPreset,currentDetails} from "./presets.mjs";
import {tagEditor} from "./tags.mjs";
import {parseLengths} from "./template.mjs";
import {readVariants} from "./variants.mjs";
import {$,el,notice,showGeneration,showSaveState,state} from "./ui.mjs";
import {updateErrorBar} from "./errorbar.mjs";
import {page} from "./pages.mjs";
import {deleteJob,startDuplicate} from "./home.mjs";
import {photoList} from "./media.mjs";
import {generateNow} from "./generate.mjs";
import {rememberSizes,storeTemplate,usualFor} from "./newlisting.mjs";
import {arrangeReview,detailsFields,flushReview,reviewChanged,reviewValues,showStatus,sourceChanged,sourceFields,sourceValues} from "./reviewstate.mjs";
import {actualStatus,api,defaultsFor,readEtsyReview} from "./shop.mjs";
import {fillEtsyReview,retryEligible} from "./drafts.mjs";
for(const name of categoryNames)$("editProductCategory").append(new Option(categoryLabel(name),name));
$("acceptCategory").onclick=async()=>{try{
  const j=state.job,key=categoryConflict(j.product,reviewValues().r)?.key;if(!key)return;
  j.product.categoryChecked=key;await db.update(j.id,s=>{s.product.categoryChecked=key});updateErrorBar();
}catch(e){notice(e.message,true)}};
const tagChips=tagEditor({list:$("tagChips"),input:$("tagInput"),counter:$("tagSize"),add:$("tagAdd"),source:$("tags")});
export function showNotes(job){
  const r=job.result||{};
  $("suggestions").textContent=[r.attributes?"Suggested attributes: "+r.attributes:"",r.observations,...(r.warnings||[]),...(job.descriptionNotes||[]),...(job.detailNotes?.length?["From the product details image:",...job.detailNotes]:[]),job.usage?.totalTokenCount?"AI: "+job.usage.totalTokenCount.toLocaleString("en-US")+" tokens":""].filter(Boolean).join("\n");
  $("suggestions").hidden=!$("suggestions").textContent;
}
function counts(){tagChips.draw();$("titleCount").textContent=$("title").value.length+"/140";$("tagCount").textContent=$("tags").value.split("\n").filter(x=>x.trim()).length+"/13"}
$("title").oninput=counts;$("tags").oninput=counts;
export function onFormInput(){if($("notice").classList.contains("error"))$("notice").hidden=true;updateErrorBar()}
$("reviewForm").addEventListener("input",onFormInput);
$("reviewForm").addEventListener("input",e=>{if(!e.target.closest("#builder")&&e.target.id!=="reviewTemplateName")reviewChanged()});
export async function openJob(id){
 try{
  await flushReview();let job=await db.get(id);if(!job)throw Error("Product not found.");
  job.details=currentDetails(job.details,job.product.sku);state.job=job;page("review");if(!state.busy&&$("generation").dataset.job===id)showGeneration("");
  $("reviewForm").inert=job.status==="generating"&&Date.now()-job.updated<120000;$("reviewName").textContent=job.product.name;$("reviewSku").textContent=job.product.sku+" · "+(job.generationMode||"Not generated");
  showStatus(job);
  $("sourceFacts").textContent=job.product.facts;for(const [key,id] of Object.entries(sourceFields))$(id).value={...job.product,...job.sourceDraft}[key]||"";
  $("reviewError").textContent=job.error||"";$("reviewError").hidden=!job.error;
  let r=job.result||{};$("title").value=r.title||"";$("description").value=r.description||"";$("tags").value=(r.tags||[]).join("\n");
  showNotes(job);$("categoryNotice").hidden=true;tagChips.clear();document.querySelectorAll(".undo").forEach(n=>n.remove());
  for(const f of detailsFields)$(f).value=job.details?.[f]||"";
  $("sharedQuantity").checked=!!job.details.sharedQuantity;
  // The length list is offered only where an earlier version saved one; new products use sizes.
  $("reviewLengths").value=job.details.lengthOptions||"";$("reviewLengthLabel").hidden=job.product.category!=="Bracelets"||!job.details.lengthOptions;
  lockReview(job,true);$("reviewVideoName").textContent=job.product.video?.name||"No video";counts();fillEtsyReview(job);updateErrorBar();resetBuilder(job);arrangeReview(job);
  const ready=!!job.result&&!["generating","queued"].includes(job.status);
  for(let f of ["save","simulate","copyAll","export"])$(f).disabled=!ready;
  $("retry").hidden=!!job.etsyJob||ready&&job.status!=="error";$("retry").disabled=state.busy&&!state.queue||job.status==="generating"&&Date.now()-job.updated<120000;
  if(job.etsyJob) $("reviewHint").textContent="Actual Etsy job: check the status below. Publishing is not available.";
  else if(job.status==="simulated")$("reviewHint").textContent="Local test complete. Review your listing and click Create Etsy Draft when ready.";
  else $("reviewHint").textContent="Read the text and check every section. Only Create Etsy Draft sends a new draft to your shop.";
  await showNext();
 }catch(e){notice(e.message,true)}
}
// Leads through the products that still need a review, oldest first.
async function showNext(){
  const current=state.job,rows=(await db.summaries()).filter(j=>j.status==="review"&&!j.etsyJob&&j.id!==current?.id).sort((a,b)=>a.created-b.created),next=rows.find(j=>j.created>=(current?.created||0))||rows[0];
  if(state.job!==current)return;
  $("nextReview").hidden=!next;$("nextReview").textContent="Next to review ("+rows.length+") →";$("nextReview").onclick=()=>openJob(next.id);
}
window.addEventListener("era-queue",()=>{if(state.job&&!$("review").hidden)showNext().catch(()=>{})});
export async function saveReview(){
 if(!state.job?.result)throw Error("Generate listing content first.");
 await flushReview();
 const j=state.job,{r,details}=reviewValues();if(sourceChanged(j.product))throw Error("Product details changed. Click Save corrected source and regenerate first.");j.product.materials=sourceValues().materials;if(materialsProblem(j.product.materials))throw Error(materialsProblem(j.product.materials));j.result=cleanResult(r);j.details=details;
 j.etsyDetails=readEtsyReview();if(!j.etsyJob)j.status="review";j.error="";
 const {product,result,etsyDetails,status}=j;await db.update(j.id,s=>{Object.assign(s,{product,result,details,etsyDetails,status,error:""});delete s.sourceDraft});showSaveState("Saved");showStatus(j);return j
}
$("reviewForm").onsubmit=async e=>{e.preventDefault();try{await saveReview();notice("Review checked and saved.")}catch(e){notice(e.message,true)}};
async function launchSimulation(j){verifyDraft(j.product,j.result,localSimulationDetails(j.details).details);await chrome.tabs.create({url:chrome.runtime.getURL("simulator.html")+"?job="+encodeURIComponent(j.id)})}
$("simulate").onclick=async()=>{try{let {r,details}=reviewValues();verifyDraft(state.job.product,r,localSimulationDetails(details).details);let j=await saveReview();await launchSimulation(j);notice("Local simulator opened in a new tab.")}catch(e){notice(e.message,true)}};
const REPLACE_TEXT="Replace the title, description and tags with newly generated text? Your edits to them will be lost. Sale details and Etsy settings stay.";
$("retry").onclick=async()=>{try{if(state.busy&&!state.queue)throw Error("Wait until the current generation finishes.");await flushReview();const j=await db.get(state.job.id);if(j.status==="generating"&&Date.now()-j.updated<120000)throw Error("Generation may still be running. Wait before retrying.");if(j.etsyJob)throw Error("This SKU already has an actual Etsy job. Check its history.");if(j.result&&!confirm(REPLACE_TEXT))return;await generateNow(j)}catch(e){notice(e.message,true)}};
function copyText(j){let d=j.details||{},r=j.result;return [r.title,r.description,"Tags: "+r.tags.join(", "),"SKU: "+j.product.sku,"Category: "+j.product.category,"Materials: "+j.product.materials,"Price: "+d.price,"Quantity: "+d.quantity,"Production: "+d.production,"Shipping: "+d.shipping,"Variation dimensions: "+d.dimensions,"Variants:\n"+d.variants].join("\n\n")}
async function copy(text){await navigator.clipboard.writeText(text);notice("Copied for manual transfer.")}
document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=async()=>{try{await copy($(b.dataset.copy).value)}catch(e){notice("Clipboard unavailable; select and copy manually.",true)}});
$("copyAll").onclick=async()=>{try{let j=await saveReview();await copy(copyText(j));if(!j.etsyJob)await db.update(j.id,s=>{j.status=s.status="prepared"});showStatus(j)}catch(e){notice(e.message,true)}};
$("export").onclick=async()=>{try{let j=await saveReview(),exported={product:{...j.product,images:j.product.images.map(im=>({name:im.name,mime:im.mime,kind:im.kind,alt:altText(j.product,im)}))},listing:j.result,details:j.details,output:"manual-transfer only"};let url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download=j.product.sku+"-listing.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);notice("Listing JSON downloaded (photos not included).")}catch(e){notice(e.message,true)}};
$("applyDefaults").onclick=()=>{let {details}=reviewValues(),filled=autofillSaleDetails(state.saleDefaults,details);for(const field of detailsFields)$(field).value=filled[field]||"";reviewChanged();updateErrorBar();notice("Saved defaults applied only to blank fields.")};
$("deleteProduct").onclick=()=>{if(state.job)deleteJob(state.job.id)};
function reviewSource(){
  if(!state.job)throw Error("Open a product first.");
  const details=reviewValues().details;
  return {product:state.job.product,details,etsyDetails:readEtsyReview()};
}
$("saveReviewTemplate").onclick=async()=>{try{await storeTemplate($("reviewTemplateName").value,buildPreset(reviewSource()))}catch(e){notice(e.message,true)}};
$("duplicateProduct").onclick=()=>{try{const s=reviewSource();startDuplicate(s.product,s.details,s.etsyDetails)}catch(e){notice(e.message,true)}};
// Review shows saved rows as ticked options where possible. Building writes the rows again.
const reviewBuilder=createBuilder($("reviewBuilder"),{usualSizes:usualFor});
function resetBuilder(job){
  const {dimensions,variants,sharedQuantity}=job.details,read=readVariants(dimensions,variants,sharedQuantity);
  reviewBuilder.load(job.product.category,read?.choices);$("builder").open=false;$("reviewRows").open=!!variants&&!read;$("attributePreview").hidden=true;
}
$("buildVariants").onclick=()=>{try{
  if(!state.job||state.job.etsyJob&&!retryEligible(state.job.etsyJob))throw Error("Existing Etsy job cannot be changed.");
  const {product}=state.job,built=reviewBuilder.build({sku:product.sku,basePrice:$("price").value,quantity:$("quantity").value}),{sizes}=reviewBuilder.value();
  if($("variants").value.trim()&&!confirm("Replace the current variation rows?"))return;
  $("dimensions").value=built.dimensions;$("variants").value=built.variants;$("price").value=built.price;$("sharedQuantity").checked=built.shared;
  if(sizes.length){$("reviewLengths").value="";$("reviewLengthLabel").hidden=true}
  rememberSizes(product.category,sizes);$("liveReviewConfirm").checked=false;reviewChanged();updateErrorBar();notice(built.count+" variations built. Check the rows under Advanced, then save.");
}catch(e){notice(e.message,true)}};
$("previewAttributes").onclick=async()=>{try{
  if(!state.job)return;await actualStatus();
  const {details}=reviewValues(),taxonomy_id=$("liveTaxonomy").value;if(!taxonomy_id)throw Error("Choose the Etsy category first.");
  let plan={dimensions:[],rows:[]};try{plan=parseVariants(details.variants,details.dimensions)}catch{}
  const p=state.job.product,x=await api("/attributes/preview",{taxonomy_id,category:p.category,materials:p.materials||"",source_facts:p.facts,dimensions:plan.dimensions,variants:plan.rows,length_options:p.category==="Bracelets"?parseLengths(details.lengthOptions):[]});
  const lines=[...x.matched.map(a=>"Will set "+a.name+": "+a.values.join(", ")),...x.gaps.map(g=>"Add in Etsy: "+g),"Etsy size and variation properties here: "+(x.variation_properties.map(v=>v.name+(v.scales.length?" ("+v.scales.join(", ")+")":"")).join("; ")||"none")];
  $("attributePreview").hidden=false;$("attributePreview").replaceChildren(...lines.map(line=>el("p",line)));
}catch(e){notice(e.message,true)}};

// A submitted draft can no longer take changes from here, except a rejected one that may be retried.
export function lockReview(j,redraw=false){
  const locked=!!j.etsyJob&&!retryEligible(j.etsyJob),photos=$("reviewPhotos");
  for(const id of [...Object.values(sourceFields),"correctSource","reviewAddPhotos","reviewVideo","removeVideo"])$(id).disabled=locked;
  document.querySelectorAll("[data-new]").forEach(b=>{b.disabled=locked||!j.result||state.writing});
  if(redraw||photos.dataset.locked!==String(locked)){photos.dataset.locked=locked;photoList(j.product.images,photos,!locked)}
}
$("correctSource").onclick=async()=>{try{
  if(state.busy&&!state.queue)throw Error("Wait until the current generation finishes.");
  const j=state.job;if(!j||j.etsyJob&&!retryEligible(j.etsyJob))throw Error("Cannot correct this externally written listing.");
  const source=sourceValues(),product={...j.product,...source};validateProduct(product);
  if(j.result&&!confirm(REPLACE_TEXT))return;
  await flushReview();
  const details=reviewValues().details,etsyDetails={...readEtsyReview(),confirm:false};
  if(product.category!=="Bracelets")details.lengthOptions="";
  // The Etsy category and the shop section belong to the product category; the other settings do not.
  if(product.category!==j.product.category){const {taxonomy_id,shop_section_id}=defaultsFor(product.category);Object.assign(etsyDetails,{taxonomy_id,shop_section_id})}
  const saved=await db.update(j.id,s=>{Object.assign(s.product,source);Object.assign(s,{details,etsyDetails});delete s.sourceDraft});
  if(!saved)throw Error("Product not found.");await generateNow(saved);
}catch(e){notice(e.message,true)}};
$("copyDiagnostics").onclick=async()=>{try{if(!state.job?.etsyJob)throw Error("No Etsy job recorded.");let info=await api("/drafts/"+state.job.etsyJob.id+"/diagnostics");await navigator.clipboard.writeText(JSON.stringify(info,null,2));notice("Copied read-only Etsy request diagnostics. No API keys included.")}catch(e){notice(e.message,true)}};
