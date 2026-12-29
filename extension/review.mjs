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
import {$,busy,el,notice,showGeneration,showProblem,showSaveState,state} from "./ui.mjs";
import {count,noteField} from "./messages.mjs";
import {fieldTarget,goTo,showFailure,updateErrorBar} from "./errorbar.mjs";
import {page} from "./pages.mjs";
import {deleteJob,startDuplicate} from "./home.mjs";
import {photoList} from "./media.mjs";
import {generateNow} from "./generate.mjs";
import {rememberSizes,storeTemplate,usualFor} from "./newlisting.mjs";
import {arrangeReview,detailsFields,flushReview,reviewChanged,reviewValues,showStatus,sourceChanged,sourceFields,sourceValues} from "./reviewstate.mjs";
import {actualStatus,api,defaultsFor,readEtsyReview,syncNames} from "./shop.mjs";
import {fillEtsyReview,isLocked,wasSent} from "./drafts.mjs";
import {openListing} from "./update.mjs";
for(const name of categoryNames)$("editProductCategory").append(new Option(categoryLabel(name),name));
$("acceptCategory").onclick=async()=>{try{
  const j=state.job,key=categoryConflict(j.product,reviewValues().r)?.key;if(!key)return;
  j.product.categoryChecked=key;await db.update(j.id,s=>{s.product.categoryChecked=key});updateErrorBar();
}catch(e){notice(e.message,true)}};
const tagChips=tagEditor({list:$("tagChips"),input:$("tagInput"),counter:$("tagSize"),add:$("tagAdd"),source:$("tags")});
// Points to check lead to their field. Everything else is further down under More information, also what can no longer be changed here.
export function showNotes(job){
  const r=job.result||{},sent=wasSent(job),points=[...(r.warnings||[]).map(text=>[text,noteField(text)]),...(job.descriptionNotes||[]).map(text=>[text,"description"]),...(job.detailNotes||[]).map(text=>["Product details image: "+text,"facts"])];
  $("checkNotes").hidden=sent||!points.length;$("checkTitle").textContent="Please check ("+points.length+")";
  $("checkList").replaceChildren(...points.map(([text,field])=>{const li=el("li"),b=el("button",text,"error-link");b.type="button";b.onclick=()=>goTo(fieldTarget(field,"review"));li.append(b);return li}));
  $("suggestions").textContent=[...(sent?points.map(x=>x[0]):[]),r.attributes?"Suggested attributes: "+r.attributes:"",r.observations,job.usage?.totalTokenCount?"AI: "+job.usage.totalTokenCount.toLocaleString("en-US")+" tokens":""].filter(Boolean).join("\n");
  $("moreInfo").hidden=!$("suggestions").textContent;
}
function counts(){tagChips.draw();$("titleCount").textContent=$("title").value.length+"/140";$("tagCount").textContent=$("tags").value.split("\n").filter(x=>x.trim()).length+"/13"}
// The title may fill several lines, but it is one line for Etsy.
$("title").oninput=()=>{const title=$("title");if(/[\r\n]/.test(title.value))title.value=title.value.replace(/\s*[\r\n]+\s*/g," ").trim();counts()};
$("title").onkeydown=e=>{if(e.key==="Enter")e.preventDefault()};$("tags").oninput=counts;
export function onFormInput(){if($("notice").classList.contains("error"))$("notice").hidden=true;updateErrorBar()}
$("reviewForm").addEventListener("input",onFormInput);
$("reviewForm").addEventListener("input",e=>{if(!e.target.closest("#builder")&&e.target.id!=="reviewTemplateName")reviewChanged()});
export async function openJob(id){
 try{
  await flushReview();let job=await db.get(id);if(!job)throw Error("Product not found.");
  job.details=currentDetails(job.details,job.product.sku);state.job=job;page("review");if(!state.busy&&$("generation").dataset.job===id)showGeneration("");
  $("reviewForm").inert=job.status==="generating"&&Date.now()-job.updated<120000;$("reviewName").textContent=job.product.name;$("reviewSku").textContent=job.product.sku+" · "+({gemini:"Written by Gemini",mock:"Demo text"}[job.generationMode]||"Not written yet");
  showStatus(job);
  $("sourceFacts").textContent=job.product.facts;for(const [key,id] of Object.entries(sourceFields))$(id).value={...job.product,...job.sourceDraft}[key]||"";
  showProblem($("reviewError"),job.error);
  let r=job.result||{};$("title").value=r.title||"";$("description").value=r.description||"";$("tags").value=(r.tags||[]).join("\n");
  $("categoryNotice").hidden=true;tagChips.clear();document.querySelectorAll(".undo").forEach(n=>n.remove());
  for(const f of detailsFields)$(f).value=job.details?.[f]||"";
  $("sharedQuantity").checked=!!job.details.sharedQuantity;
  // The length list is offered only where an earlier version saved one; new products use sizes.
  $("reviewLengths").value=job.details.lengthOptions||"";$("reviewLengthLabel").hidden=job.product.category!=="Bracelets"||!job.details.lengthOptions;
  $("moreInfo").open=false;lockReview(job,true);$("reviewVideoName").textContent=job.product.video?.name||"No video";counts();fillEtsyReview(job);updateErrorBar();resetBuilder(job);arrangeReview(job);
  const ready=!!job.result&&!["generating","queued"].includes(job.status);
  for(let f of ["save","simulate","copyAll","export"])$(f).disabled=!ready;
  // Last, because the steps above create buttons and lists of their own.
  lockFields(isLocked(job));
  $("retry").hidden=!!job.etsyJob||ready&&job.status!=="error";$("retry").disabled=state.busy&&!state.queue||job.status==="generating"&&Date.now()-job.updated<120000;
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
 if(!state.job?.result)throw Error("Write the listing first.");
 await flushReview();
 const j=state.job,{r,details}=reviewValues();if(sourceChanged(j.product))throw Error("You changed the product details. Click Save details and write new text first.");j.product.materials=sourceValues().materials;if(materialsProblem(j.product.materials))throw Error(materialsProblem(j.product.materials));j.result=cleanResult(r);j.details=details;
 j.etsyDetails=readEtsyReview();if(!j.etsyJob)j.status="review";j.error="";
 const {product,result,etsyDetails,status}=j;await db.update(j.id,s=>{Object.assign(s,{product,result,details,etsyDetails,status,error:""});delete s.sourceDraft});showSaveState("Saved");showStatus(j);return j
}
$("reviewForm").onsubmit=async e=>{e.preventDefault();if(isLocked(state.job))return;try{await saveReview();notice("Checked and saved.")}catch(e){showFailure(e)}};
async function launchSimulation(j){verifyDraft(j.product,j.result,localSimulationDetails(j.details).details);await chrome.tabs.create({url:chrome.runtime.getURL("simulator.html")+"?job="+encodeURIComponent(j.id)})}
$("simulate").onclick=async()=>{try{let {r,details}=reviewValues();verifyDraft(state.job.product,r,localSimulationDetails(details).details);let j=await saveReview();await launchSimulation(j);notice("The local test is open in a new tab.")}catch(e){showFailure(e)}};
const REPLACE_TEXT="Replace the title, description and tags with new text? Your changes to them will be lost. Price, variations and Etsy settings stay.";
$("retry").onclick=async()=>{try{if(state.busy&&!state.queue)throw Error("Another listing is being written. Try again when it is ready.");await flushReview();const j=await db.get(state.job.id);if(j.status==="generating"&&Date.now()-j.updated<120000)throw Error("This listing may still be written in another window. Wait two minutes and try again.");if(j.etsyJob)throw Error("This product was already sent to Etsy.");if(j.result&&!confirm(REPLACE_TEXT))return;await generateNow(j)}catch(e){notice(e.message,true)}};
function copyText(j){let d=j.details||{},r=j.result;return [r.title,r.description,"Tags: "+r.tags.join(", "),"SKU: "+j.product.sku,"Category: "+j.product.category,"Materials: "+j.product.materials,"Price: "+d.price,"Quantity: "+d.quantity,"Production: "+d.production,"Shipping: "+d.shipping,"Variation dimensions: "+d.dimensions,"Variants:\n"+d.variants].join("\n\n")}
async function copy(text){await navigator.clipboard.writeText(text);notice("Copied.")}
document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=async()=>{try{await copy($(b.dataset.copy).value)}catch(e){notice("Copying did not work. Select the text and copy it with Ctrl+C.",true)}});
// A sent listing is copied as it was sent. Saving it again would only hide its status.
const finished=()=>isLocked(state.job)?state.job:saveReview();
$("copyAll").onclick=async()=>{try{let j=await finished();await copy(copyText(j));if(!j.etsyJob)await db.update(j.id,s=>{j.status=s.status="prepared"});showStatus(j)}catch(e){showFailure(e)}};
$("export").onclick=async()=>{try{let j=await finished(),exported={product:{...j.product,images:j.product.images.map(im=>({name:im.name,mime:im.mime,kind:im.kind,alt:altText(j.product,im)}))},listing:j.result,details:j.details,output:"manual-transfer only"};let url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download=j.product.sku+"-listing.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);notice("Listing JSON downloaded (photos not included).")}catch(e){showFailure(e)}};
$("applyDefaults").onclick=()=>{let {details}=reviewValues(),filled=autofillSaleDetails(state.saleDefaults,details);for(const field of detailsFields)$(field).value=filled[field]||"";reviewChanged();updateErrorBar();notice("Empty fields are filled with your saved defaults.")};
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
  if(!state.job||isLocked(state.job))throw Error("This listing was already sent to Etsy.");
  const {product}=state.job,built=reviewBuilder.build({sku:product.sku,basePrice:$("price").value,quantity:$("quantity").value}),{sizes}=reviewBuilder.value();
  if($("variants").value.trim()&&!confirm("Replace the current variations?"))return;
  $("dimensions").value=built.dimensions;$("variants").value=built.variants;$("price").value=built.price;$("sharedQuantity").checked=built.shared;
  if(sizes.length){$("reviewLengths").value="";$("reviewLengthLabel").hidden=true}
  rememberSizes(product.category,sizes);$("liveReviewConfirm").checked=false;reviewChanged();updateErrorBar();notice(count(built.count,"variation")+" applied. Each one is listed under Advanced: variations as text.");
}catch(e){notice(e.message,true)}};
$("previewAttributes").onclick=()=>busy($("previewAttributes"),"Asking Etsy…",async()=>{
  if(!state.job)return;await actualStatus();
  const {details}=reviewValues(),taxonomy_id=$("liveTaxonomy").value;if(!taxonomy_id)throw Error("Choose the Etsy category first.");
  let plan={dimensions:[],rows:[]};try{plan=parseVariants(details.variants,details.dimensions)}catch{}
  const p=state.job.product,x=await api("/attributes/preview",{taxonomy_id,category:p.category,materials:p.materials||"",source_facts:p.facts,dimensions:plan.dimensions,variants:plan.rows,length_options:p.category==="Bracelets"?parseLengths(details.lengthOptions):[]});
  const lines=[...x.matched.map(a=>"Will set "+a.name+": "+a.values.join(", ")),...x.gaps.map(g=>"Add in Etsy: "+g),"Etsy size and variation properties here: "+(x.variation_properties.map(v=>v.name+(v.scales.length?" ("+v.scales.join(", ")+")":"")).join("; ")||"none")];
  $("attributePreview").hidden=false;$("attributePreview").replaceChildren(...lines.map(line=>el("p",line)));
});

// A submitted draft can no longer take changes from here, except a rejected one that may be retried.
export function lockReview(j,redraw=false){
  const locked=isLocked(j),photos=$("reviewPhotos");
  document.querySelectorAll("[data-new]").forEach(b=>{b.disabled=locked||!j.result||state.writing});
  if(redraw||photos.dataset.locked!==String(locked)){photos.dataset.locked=locked;photoList(j.product.images,photos,!locked)}
  lockFields(locked);showNotes(j);
}
// Text stays readable and can be copied; lists, ticks and buttons are off. Only what was locked here is unlocked again.
function lockFields(locked){
  for(const n of $("reviewForm").querySelectorAll("input,textarea,select,button")){
    if(n.closest("[data-free],#tagChips")||n.dataset.copy||n.dataset.new)continue;
    const how=n.matches("textarea,input:not([type]),input[type=number]")?"readOnly":"disabled";
    if(locked){if(!n[how]){n[how]=true;n.dataset.locked="1"}}else if(n.dataset.locked){n[how]=false;delete n.dataset.locked}
  }
  tagChips.draw();syncNames();
}
$("sentUpdate").onclick=()=>openListing(String(state.job.etsyJob.listing_id));
$("correctSource").onclick=async()=>{try{
  if(state.busy&&!state.queue)throw Error("Another listing is being written. Try again when it is ready.");
  const j=state.job;if(!j||isLocked(j))throw Error("This listing was already sent to Etsy.");
  const source=sourceValues(),product={...j.product,...source};validateProduct(product);
  if(j.result&&!confirm(REPLACE_TEXT))return;
  await flushReview();
  const details=reviewValues().details,etsyDetails={...readEtsyReview(),confirm:false};
  if(product.category!=="Bracelets")details.lengthOptions="";
  // The Etsy category and the shop section belong to the product category; the other settings do not.
  if(product.category!==j.product.category){const {taxonomy_id,shop_section_id}=defaultsFor(product.category);Object.assign(etsyDetails,{taxonomy_id,shop_section_id})}
  const saved=await db.update(j.id,s=>{Object.assign(s.product,source);Object.assign(s,{details,etsyDetails});delete s.sourceDraft});
  if(!saved)throw Error("Product not found.");await generateNow(saved);
}catch(e){showFailure(e)}};
$("copyDiagnostics").onclick=async()=>{try{if(!state.job?.etsyJob)throw Error("This product was not sent to Etsy yet.");let info=await api("/drafts/"+state.job.etsyJob.id+"/diagnostics");await navigator.clipboard.writeText(JSON.stringify(info,null,2));notice("Report copied. It contains no keys.")}catch(e){notice(e.message,true)}};
