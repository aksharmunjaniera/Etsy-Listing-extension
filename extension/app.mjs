import {parseLengths,mediaOrder,draftMediaOrder} from "./template.mjs";
import {validateProduct,cleanResult,verifyDraft,accepted,kinds,statusLabels,productIssues,draftIssues,autofillSaleDetails,localSimulationDetails,normalizedResult,materialsProblem} from "./logic.mjs";
import {parseVariants} from "./logic.mjs";
import {localApi,backendUrl,livePayload,encodeImages,whenMadeOptions,sourceConflicts,categoryConflict} from "./etsy.mjs";
import * as db from "./store.mjs";
import {generate,generatePart,suggestDetails,addUsage,activeModel,MODELS,DEFAULT_SHIPPING_NOTE} from "./ai.mjs";
import {preparePhotos,moveItem,altText,applyAltTexts,MAX_ALT} from "./photos.mjs";
import {tagEditor} from "./tags.mjs";
import {taxonomyLeaves,profileNames,policyNames,sectionNames,choices,suggestMatch} from "./etsynames.mjs";
import {categoryNames,categoryInfo,categoryLabel} from "./categories.mjs";
import {hasChoices,readVariants} from "./variants.mjs";
import {createBuilder} from "./builder.mjs";
import {buildPreset,applyVariantSku,mergeTemplates,currentDetails,presetChoices,defaultTemplate,toggleDefault} from "./presets.mjs";
import {recordError,loadErrors,clearErrorHistory} from "./errors.mjs";
const $=id=>document.getElementById(id),el=(tag,text,cls)=>{let n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n};
let state={images:[],job:null,mode:"mock",model:MODELS[0].id,photoDetail:"",consent:false,key:"",busy:false,photosUrls:[],saleDefaults:{},backendKey:"",backendOrigin:"http://127.0.0.1:8765",etsyDefaults:{mapping:{}},etsyStatus:null,templates:[],preset:null,names:{},usualSizes:{},tried:false,typed:false,auto:false};
let recentErrors=[],jobErrors=[];
for(const select of [$("create").elements.category,$("editProductCategory")])for(const name of categoryNames)select.append(new Option(categoryLabel(name),name));
function factsHint(){$("create").elements.facts.placeholder="Verified details: "+categoryInfo($("create").elements.category.value).facts+"."}
$("create").addEventListener("reset",()=>setTimeout(factsHint));factsHint();
for(const id of ["liveWhen","etsyDefaultWhen"])for(const [value,label] of whenMadeOptions)$(id).append(new Option(label,value));
function currentPage(){return document.querySelector(".page:not([hidden])")?.id||"home"}
let noticeTimer=0;
$("noticeClose").onclick=()=>{$("notice").hidden=true};
function notice(text,err=false,record=err){
  clearTimeout(noticeTimer);$("notice").hidden=false;$("noticeText").textContent=text;$("notice").className=err?"error":"";
  if(!err)noticeTimer=setTimeout(()=>{$("notice").hidden=true},8000);
  if(record){const section=currentPage(),sku=section==="review"?state.job?.product?.sku:section==="new"?$("create").elements.sku.value:"";
    recordError(text,section,sku).then(refreshHistory).catch(()=>{});updateErrorBar(true)}
}
function reviewValues(){
  const r={...state.job?.result,title:$("title").value,description:$("description").value,tags:$("tags").value.split("\n").map(x=>x.trim()).filter(Boolean)};
  const details=Object.fromEntries(detailsFields.map(f=>[f,$(f).value.trim()]));details.sharedQuantity=$("sharedQuantity").checked;details.lengthOptions=$("reviewLengthLabel").hidden?"":$("reviewLengths").value.trim();
  return {r,details}
}
const sourceFields={name:"editProductName",category:"editProductCategory",facts:"editProductFacts",materials:"editProductMaterials"};
const sourceValues=()=>Object.fromEntries(Object.entries(sourceFields).map(([key,id])=>[key,$(id).value.trim()]));
// Materials go to Etsy as entered. The other three also shaped the generated text, so they need a new generation.
function sourceChanged(product){const now=sourceValues();return ["name","category","facts"].some(k=>now[k]!==String(product[k]||"").trim())}
// Review edits are saved while typing. Save review and Create Etsy Draft also check them.
let unsaved=null,saveTimer=0,saving=Promise.resolve();
function showSaveState(text){$("saveState").textContent=text;$("saveState").hidden=!text}
function reviewChanged(){
  if(!state.job)return;
  showTodo();unsaved=state.job.id;showSaveState("Saving…");clearTimeout(saveTimer);saveTimer=setTimeout(flushReview,500);
}
function flushReview(){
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
function showStatus(j){$("reviewStatus").textContent=statusLabels[j.status]||j.status;$("reviewStatus").className="pill "+statusClass(j.status)}
function fieldTarget(field,section){
  return section==="new"?($("create").elements.namedItem(field)||$(field)):field==="photos"?$("reviewPhotos"):field==="tags"?$("tagInput"):$(sourceFields[field])||$(field)||$("sourceFacts");
}
// Opens every closed part around a field and goes to it.
function goTo(target){
  if(!target)return;
  if(target.hidden&&$(target.id+"Name"))target=$(target.id+"Name");
  for(let d=target.closest("details");d;d=d.parentElement.closest("details"))d.open=true;
  target.scrollIntoView({behavior:"smooth",block:"center"});target.focus?.({preventScroll:true});
}
// What only an Etsy draft needs. The local checks do not ask for these.
const needed={taxonomy_id:"Choose the Etsy category.",shipping_profile_id:"Choose the shipping profile.",readiness_state_id:"Choose the processing profile.",who_made:"Choose who made it.",when_made:"Choose when it was made."};
let reviewIssues=[];
function reviewTodo(){
  const j=state.job;if(!j?.result)return [];
  const out=[...reviewIssues],d=readEtsyReview();
  if(!j.product.images.some(i=>i.kind==="original"))out.push({field:"photos",message:"Mark at least one genuine photo."});
  if(!(Number($("price").value)>0))out.push({field:"price",message:"Enter the price."});
  if(!(Number($("quantity").value)>0))out.push({field:"quantity",message:"Enter the quantity."});
  for(const [key,message] of Object.entries(needed))if(!d[key])out.push({field:etsyFields[key],message});
  if(!d.confirm)out.push({field:"liveReviewConfirm",message:"Tick the final confirmation."});
  return out;
}
const reviewCards={reviewDrop:()=>state.job.product.images.length+" photos",contentCard:()=>"Ready",saleCard:()=>{const n=$("variants").value.split("\n").filter(x=>x.trim()).length;return n?n+" variations":"Ready"},etsyCard:()=>"Ready"};
// Shows what is left per section and in the fixed bar. Returns the unfinished sections.
function showTodo(){
  const todo=reviewTodo(),locked=!!state.job?.etsyJob&&!retryEligible(state.job.etsyJob),counts={};
  for(const i of todo){const id=fieldTarget(i.field,"review")?.closest(".card")?.id;if(id)counts[id]=(counts[id]||0)+1}
  for(const [id,ready] of Object.entries(reviewCards)){
    const pill=$(id).querySelector("summary .pill"),n=counts[id];pill.hidden=!state.job?.result;if(pill.hidden)continue;
    pill.textContent=n&&!locked?n+" to do":ready();pill.className="pill "+(n&&!locked?"warn":"good");
  }
  $("reviewTodo").hidden=locked||!todo.length;$("reviewTodo").textContent=todo.length===1?todo[0].message:todo.length+" left. Next: "+todo[0]?.message;
  return locked?{}:counts;
}
$("reviewTodo").onclick=()=>goTo(fieldTarget(reviewTodo()[0]?.field,"review"));
// Finished sections start closed. Generated text always starts open until a draft exists, because it must be read.
function arrangeReview(j){const counts=showTodo();for(const id of Object.keys(reviewCards))$(id).open=!!counts[id]||id==="contentCard"&&!j.etsyJob}
// Names the first open point instead of sending an incomplete draft.
function readyForDraft(){if(state.writing){notice("Wait for the new text, then create the draft.",true,false);return false}const [first]=reviewTodo();if(!first)return true;goTo(fieldTarget(first.field,"review"));notice(first.message,true,false);return false}
function updateErrorBar(expand=false){
  syncNames();const section=currentPage();let issues=[];
  // A form that was never submitted lists what it needs, without marking it as wrong.
  const untried=section==="new"&&!state.tried;
  document.querySelectorAll("[aria-invalid=true]").forEach(n=>n.removeAttribute("aria-invalid"));
  if(section==="new"){
    const f=Object.fromEntries(new FormData($("create")));issues=productIssues({...f,images:state.images});
    if(state.mode==="gemini"&&!state.key)issues.push({field:"settings",message:"Enter your Gemini API key in Settings."});
    if(state.mode==="gemini"&&!state.consent)issues.push({field:"settings",message:"Enable consent to send product data to Gemini in Settings."});
  }
  if(section==="review"&&state.job?.result){
    const {r,details}=reviewValues(),product={...state.job.product,materials:$("editProductMaterials").value};let test=localSimulationDetails(details);issues=draftIssues(product,r,test.details);if(sourceChanged(product))issues.push({field:"facts",message:"Product details changed. Click Save corrected source and regenerate."});const conflict=state.job.etsyJob&&!retryEligible(state.job.etsyJob)?null:categoryConflict(state.job.product,r);
    $("categoryNotice").hidden=!conflict;if(conflict){$("categoryText").textContent=conflict.message+" Confirm the category, or correct it under Product source.";issues.push({field:"acceptCategory",message:conflict.message})}
    issues.push(...sourceConflicts(state.job.product,r).map(message=>({field:"sourceFacts",message})));$("fixtureNotice").hidden=!test.demoFields.length;$("fixtureNotice").textContent=test.demoFields.length?"DEMO ONLY: Local test fills missing "+test.demoFields.join(", ")+". Actual values remain blank. Add verified sale values before manual listing.":"";
  }
  if(section==="review"){reviewIssues=issues;showTodo()}
  $("validationErrors").replaceChildren();
  $("errorContext").textContent=section==="review"?"Current listing: "+(state.job?.product?.sku||"")+(state.job?.result?" — local draft validation":" — generation status"):section==="new"?"New product validation":"No listing form open.";
  for(const i of issues){
    let li=el("li"),b=el("button",i.message,"error-link");b.type="button";
    let target=fieldTarget(i.field,section);if(!untried&&target&&/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))target.setAttribute("aria-invalid","true");
    b.onclick=()=>{if(i.field==="settings"){page("settings");goTo($("key"))}else goTo(target)};
    li.append(b);$("validationErrors").append(li);
  }
  if(!issues.length)$("validationErrors").append(el("li",section==="review"&&state.job?.result?"Local draft checks passed. Etsy checks and writes are separate.":"No current validation issues.","none"));
  for(const [id,field,where] of [["newMaterialsError","materials","new"],["reviewMaterialsError","materials","review"],["titleError","title","review"],["tagsError","tags","review"]]){
    const text=section===where?issues.filter(i=>i.field===field).slice(0,3).map(i=>i.message).join(" "):"";$(id).textContent=text;$(id).hidden=!text;
  }
  const current=issues.length,others=jobErrors.length;
  $("errorCount").textContent=current?current+(untried?" needed":" to fix"):others?others+" job errors":recentErrors.length?recentErrors.length+" recent errors":"No issues";
  $("errorCount").className="pill "+(current&&untried?"":current||others?"bad":recentErrors.length?"warn":"good");
  $("errorBar").classList.toggle("has-errors",!!(current&&!untried||others));if(expand)$("errorBar").open=true;
}
async function refreshHistory(){
  recentErrors=await loadErrors();$("errorHistory").replaceChildren();
  for(const j of jobErrors){let li=el("li"),b=el("button",(j.sku||"Product")+" · "+j.error,"error-link");b.type="button";b.onclick=()=>openJob(j.id);li.append(b,el("small","Unresolved job error"));$("errorHistory").append(li)}
  for(const event of recentErrors){let li=el("li");li.append(el("div",event.message),el("small",new Date(event.time).toLocaleString()+" · "+event.section+(event.sku?" · "+event.sku:"")));$("errorHistory").append(li)}
  if(!$("errorHistory").children.length)$("errorHistory").append(el("li","No recent errors.","none"));updateErrorBar()
}
$("clearErrors").onclick=async()=>{await clearErrorHistory();await refreshHistory()};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.eraRecentErrors)refreshHistory().catch(()=>{})});
function page(id){flushReview();showSaveState("");if(id!==currentPage()){$("errorBar").open=false;scrollTo(0,0)}document.querySelectorAll(".page").forEach(e=>e.hidden=e.id!==id);document.querySelectorAll("nav button").forEach(e=>{e.classList.toggle("selected",e.dataset.page===id);if(e.dataset.page===id)e.setAttribute("aria-current","page");else e.removeAttribute("aria-current")});$("notice").hidden=true;if(id==="home"){refresh();syncDrafts()}if(id==="new")applyDefault();if(id==="settings")openNextStep();updateErrorBar();}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>page(b.dataset.page)));
$("full").onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("index.html")});
const statusClass=s=>["simulated","prepared","etsy_created"].includes(s)?"good":s==="error"?"bad":s==="review"?"warn":"";
async function refresh(){
  try{
    let rows=await db.summaries(),q=$("search").value.trim().toLowerCase();jobErrors=rows.filter(j=>j.status==="error"||j.status==="generating"&&Date.now()-j.updated>120000).map(j=>({...j,error:j.error||"Interrupted or still running. Check before retrying."}));await refreshHistory();
    $("stats").replaceChildren(...[["Products",rows.length],["Review",rows.filter(j=>j.status==="review").length],["Etsy drafts",rows.filter(j=>j.status==="etsy_created").length],["Attention",rows.filter(j=>j.status==="error"||j.status==="generating"&&Date.now()-j.updated>120000).length]].map(([k,v])=>{let n=el("div",null,"stat");n.append(el("span",k),el("strong",v));return n}));
    showUnfinished();showSetup();$("jobs").replaceChildren();
    for(const j of rows.filter(j=>(j.name+" "+j.sku).toLowerCase().includes(q))){
      const row=el("div",null,"job"),left=el("div",null,"job-left"),b=el("button",j.status==="review"?"Review":"Open","secondary small");
      left.append(el("strong",j.name),el("small",j.sku+" · "+j.photoCount+" photos"),el("span",statusLabels[j.status]||j.status,"pill "+statusClass(j.status)));
      b.onclick=()=>openJob(j.id);const copy=el("button","Duplicate","secondary small"),actions=el("div",null,"job-actions");copy.onclick=()=>duplicateJob(j.id);const del=el("button","Delete","secondary small");del.onclick=()=>deleteJob(j.id);actions.append(b,copy,del);row.append(left,actions);$("jobs").append(row)
    }
    if(!$("jobs").children.length)$("jobs").append(el("p","No matching products. Start by uploading a product.","empty"));
  }catch(e){notice(e.message,true)}
}
// Drafts that were still running when the panel was closed. One request covers all of them.
let syncing=false;
async function syncDrafts(){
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
function photosChanged(images,target){
  // A hand-made order or classification must not be undone, and a review must be confirmed again.
  if(target.id==="photoList"){$("autoMediaOrder").checked=false;formChanged(true)}else{$("liveReviewConfirm").checked=false;reviewChanged()}
  photoList(images,target,true);updateErrorBar();
}
function photoList(images,target,editable){
  for(const n of target.querySelectorAll("img"))URL.revokeObjectURL(n.src);target.replaceChildren();
  for(let i=0;i<images.length;i++){
    const im=images[i],row=el("div",null,"photo"),picture=el("img"),detail=el("div");
    picture.src=URL.createObjectURL(im.blob);picture.alt=im.name;picture.draggable=false;detail.append(el("span",(i===0?"Primary · ":"")+im.name));
    if(editable){
      const genuine=el("button",im.kind==="original"?"✓ Genuine photo":"Mark as genuine photo","secondary small genuine");
      genuine.type="button";genuine.title="Only for a real, unedited photograph of this product";genuine.setAttribute("aria-pressed",String(im.kind==="original"));
      genuine.onclick=()=>{im.kind=im.kind==="original"?"render":"original";photosChanged(images,target)};
      const select=el("select");select.setAttribute("aria-label","Photo type");
      for(const [v,l] of kinds){let opt=el("option",l);opt.value=v;select.append(opt)}
      select.value=im.kind;select.onchange=()=>{im.kind=select.value;photosChanged(images,target)};detail.append(genuine,select);
      if(target.id==="reviewPhotos"){
        const alt=el("input");alt.value=im.alt||"";alt.maxLength=MAX_ALT;alt.placeholder=altText(state.job.product,{...im,alt:""});alt.setAttribute("aria-label","Alt text for photo "+(i+1));alt.title="Alt text: describes the photo to buyers who cannot see it. Left empty, the grey text is used.";
        // A draggable row would swallow text selection with the mouse.
        alt.onpointerdown=()=>{row.draggable=false};alt.onblur=()=>{row.draggable=true};
        alt.oninput=()=>{im.alt=alt.value;delete im.altBy};detail.append(alt);
      }
      const actions=el("div",null,"photo-actions"),first=el("button","★","secondary"),up=el("button","↑","secondary"),del=el("button","Remove","secondary");
      first.type=up.type=del.type="button";first.disabled=up.disabled=i===0;first.title="Make primary photo";first.setAttribute("aria-label","Make primary photo");up.title="Move image earlier";
      first.onclick=()=>{moveItem(images,i,0);photosChanged(images,target)};
      up.onclick=()=>{moveItem(images,i,i-1);photosChanged(images,target)};
      del.onclick=()=>{images.splice(i,1);if(target.id==="reviewPhotos")reviewChanged();else formChanged(true);photoList(images,target,true);updateErrorBar()};actions.append(first,up,del);row.append(picture,detail,actions);
      row.draggable=true;
      row.ondragstart=e=>{e.dataTransfer.setData("text/era-photo",target.id+":"+i);e.dataTransfer.effectAllowed="move"};
      row.ondragover=e=>{if(e.dataTransfer.types.includes("text/era-photo"))e.preventDefault()};
      row.ondrop=e=>{const [from,index]=e.dataTransfer.getData("text/era-photo").split(":");if(from!==target.id)return;e.preventDefault();moveItem(images,Number(index),i);photosChanged(images,target)};
    }else{detail.append(el("small",[kinds.find(x=>x[0]===im.kind)?.[1]||im.kind,im.alt].filter(Boolean).join(" · ")));row.append(picture,detail)}
    target.append(row)
  }
}
const resizedNote=n=>n?n+" large photo(s) resized. ":"";
async function addFiles(files,replace=false){
  const selected=[...files].filter(f=>accepted.has(f.type));
  if(!selected.length)throw Error("Choose supported image files.");
  const {images,resized}=await preparePhotos(selected,replace?[]:state.images);
  state.images=images;photoList(state.images,$("photoList"),true);formChanged(true);updateErrorBar();
  if(resized)notice(resizedNote(resized));
}
$("photos").onchange=async()=>{try{await addFiles($("photos").files)}catch(e){notice(e.message,true)}finally{$("photos").value=""}};
$("folder").onchange=()=>{
  let groups=new Map();
  for(let f of $("folder").files){if(!accepted.has(f.type))continue;let parts=f.webkitRelativePath.split("/"),key=parts.length>2?parts[1]:parts[0];if(!groups.has(key))groups.set(key,[]);groups.get(key).push(f)}
  $("groups").replaceChildren();
  for(let [sku,files] of groups){
    let row=el("div",null,"group"),left=el("div"),b=el("button","Prepare","secondary small");left.append(el("strong",sku),el("p",files.length+" images"));b.onclick=async()=>{try{if(!replaceForm())return;page("new");$("create").elements.sku.value=sku;await addFiles(files,true)}catch(e){notice(e.message,true)}};row.append(left,b);$("groups").append(row)
  }
  if(!groups.size)notice("No supported images in selected folder.",true)
};
// Generation runs in the background. "acted" tells whether the user moved on to something else meanwhile.
let acted=false;
for(const type of ["pointerdown","keydown"])window.addEventListener(type,()=>{acted=true},true);
function showGeneration(text,id=""){
  $("generation").hidden=!text;$("generationText").textContent=text;$("generationOpen").hidden=!id;$("generation").dataset.job=id;
}
$("generationOpen").onclick=()=>openJob($("generation").dataset.job);
const viewing=id=>!$("review").hidden&&state.job?.id===id;
const aiSettings=details=>({mode:state.mode,key:state.key,model:state.model,photoDetail:state.photoDetail,consent:state.consent,details,shippingNote:state.saleDefaults.shippingNote??DEFAULT_SHIPPING_NOTE});
async function run(job){
  if(state.busy)throw Error("Another product is already generating in this panel.");
  state.busy=true;acted=false;$("start").disabled=true;
  const sku=job.product.sku,ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),90000);let failure="";
  try{
    await db.update(job.id,s=>{s.status="generating";s.error=""});showGeneration("Generating "+sku+"… You can keep working.");
    if(viewing(job.id))await openJob(job.id);else if(!$("home").hidden)refresh();
    const made=await generate(job.product,aiSettings(job.details),ctrl.signal);
    await db.update(job.id,s=>{if(s.etsyDetails)s.etsyDetails.confirm=false;applyAltTexts(s.product.images,job.product.images,made.altTexts);Object.assign(s,{result:made.result,usage:made.usage,generationMode:state.mode,error:"",status:"review"})});
  }catch(e){
    failure=e.name==="AbortError"?"Generation timed out. Retry when ready.":String(e.message).slice(0,400);
    await db.update(job.id,s=>{s.status="error";s.error=failure}).catch(()=>{});
  }finally{clearTimeout(timer);state.busy=false;$("start").disabled=false}
  showGeneration(failure?sku+" failed: "+failure:sku+" is ready.",job.id);
  if(viewing(job.id)||!acted){await openJob(job.id);notice(failure||"Listing content is ready to review.",!!failure);return}
  if(failure)await recordError(failure,"generation",sku).catch(()=>{});
  if(!$("home").hidden)refresh();else if(state.job&&!$("review").hidden)$("retry").disabled=false;
}
$("create").onsubmit=async e=>{
  e.preventDefault();state.tried=true;if(state.busy){notice("Wait until the current generation finishes. Your form stays filled in.",true);return}
  try{
    const {salePrice,saleQuantity,saleProduction,saleShipping,dimensions,variants,rowsShared,...productFields}=Object.fromEntries(new FormData(e.target));
    const product={...productFields,images:$("autoMediaOrder").checked?draftMediaOrder(state.images):state.images,video:state.video||null,sku:e.target.elements.sku.value.trim()};
    const details=autofillSaleDetails(state.saleDefaults,{price:salePrice,quantity:saleQuantity,production:saleProduction,shipping:saleShipping});
    validateProduct(product);
    if(state.mode==="gemini"&&(!state.key||!state.consent))throw Error("Set your Gemini API key and consent in Settings.");
    const preset=state.preset,ticked=newBuilder.value();
    if(hasChoices(ticked)){
      if(variants.trim())throw Error("Use either the ticked variations or the typed rows, not both.");
      const built=newBuilder.build({sku:product.sku,basePrice:details.price,quantity:details.quantity});
      Object.assign(details,{dimensions:built.dimensions,variants:built.variants,price:built.price,sharedQuantity:built.shared});rememberSizes(product.category,ticked.sizes);
    }else if(variants.trim()||dimensions.trim()){
      Object.assign(details,{dimensions,variants:applyVariantSku(variants,product.sku),sharedQuantity:!!rowsShared});parseVariants(details.variants,details.dimensions);
    }
    const defaults={...defaultsFor(product.category),...preset?.etsy};
    const etsyDetails={...defaults,taxonomy_id:$("newTaxonomy").value||defaults.taxonomy_id,confirm:false};
    let job={id:crypto.randomUUID(),product,status:"queued",result:null,details,etsyDetails,created:Date.now()};
    await db.add(job);emptyForm();await run(job);
  }catch(err){notice(err.name==="ConstraintError"?"This SKU already exists. Open it from Overview.":err.message,true)}
};
// Replaces only the title, the description or the tags. The rest of the listing is not touched.
async function newPart(part,button){
  const j=state.job,shown=()=>part==="tags"?$("tags").value.split("\n").map(x=>x.trim()).filter(Boolean):$(part).value;
  if(state.busy)throw Error("Wait until the current generation finishes.");
  if(!j?.result)throw Error("Generate listing content first.");
  if(submitting||j.etsyJob&&!retryEligible(j.etsyJob))throw Error("This listing was already sent to Etsy.");
  if(sourceChanged(j.product))throw Error("Product details changed. Click Save source and generate new text instead.");
  const show=value=>{$(part).value=[].concat(value).join("\n");$("liveReviewConfirm").checked=false;$(part).dispatchEvent(new Event("input",{bubbles:true}))};
  state.busy=state.writing=true;button.disabled=$("start").disabled=true;button.textContent="Writing…";
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
  try{
    const {r,details}=reviewValues(),made=await generatePart(part,j.product,r,aiSettings(details),ctrl.signal);
    // The seller may have opened something else meanwhile. Then the text goes straight to the saved product.
    await flushReview();const here=viewing(j.id);
    const saved=await db.update(j.id,s=>{
      if(made.usage)s.usage=addUsage(s.usage,made.usage);
      if(here||!s.result)return;
      s.result[part]=made.value;if(s.etsyDetails)s.etsyDetails.confirm=false;if(["simulated","prepared"].includes(s.status))s.status="review";
    });
    if(!saved)return;
    if(!here){showGeneration(j.product.sku+": the new "+part+(part==="tags"?" are":" is")+" ready.",j.id);return}
    const before=shown(),undo=el("button","Undo","secondary small undo");undo.type="button";undo.onclick=()=>{show(before);undo.remove()};
    state.job.usage=saved.usage;showNotes(state.job);button.parentElement.querySelectorAll('.undo[data-part="'+part+'"]').forEach(n=>n.remove());undo.dataset.part=part;button.after(undo);
    show(made.value);
  }catch(e){throw e.name==="AbortError"?Error("Gemini did not answer in time. Try again."):e}
  finally{clearTimeout(timer);state.busy=state.writing=false;button.textContent="New "+part;$("start").disabled=false;button.disabled=false;if(state.job)lockReview(state.job)}
}
document.querySelectorAll("[data-new]").forEach(b=>b.onclick=()=>newPart(b.dataset.new,b).catch(e=>notice(e.message,true)));
$("acceptCategory").onclick=async()=>{try{
  const j=state.job,key=categoryConflict(j.product,reviewValues().r)?.key;if(!key)return;
  j.product.categoryChecked=key;await db.update(j.id,s=>{s.product.categoryChecked=key});updateErrorBar();
}catch(e){notice(e.message,true)}};
const tagChips=tagEditor({list:$("tagChips"),input:$("tagInput"),counter:$("tagSize"),add:$("tagAdd"),source:$("tags")});
function showNotes(job){
  const r=job.result||{};
  $("suggestions").textContent=[r.attributes?"Suggested attributes: "+r.attributes:"",r.observations,...(r.warnings||[]),job.usage?.totalTokenCount?"AI: "+job.usage.totalTokenCount.toLocaleString("en-US")+" tokens":""].filter(Boolean).join("\n");
  $("suggestions").hidden=!$("suggestions").textContent;
}
function counts(){tagChips.draw();$("titleCount").textContent=$("title").value.length+"/140";$("tagCount").textContent=$("tags").value.split("\n").filter(x=>x.trim()).length+"/13"}
$("title").oninput=counts;$("tags").oninput=counts;
const detailsFields=["price","quantity","production","shipping","dimensions","variants"];
function onFormInput(){if($("notice").classList.contains("error"))$("notice").hidden=true;updateErrorBar()}
$("create").addEventListener("input",e=>{if(!["sku","category"].includes(e.target.name)&&!["templateSelect","templateName"].includes(e.target.id))state.typed=true;formChanged();onFormInput()});$("reviewForm").addEventListener("input",onFormInput);
$("reviewForm").addEventListener("input",e=>{if(!e.target.closest("#builder")&&e.target.id!=="reviewTemplateName")reviewChanged()});
async function openJob(id){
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
  $("retry").hidden=!!job.etsyJob||ready&&job.status!=="error";$("retry").disabled=state.busy||job.status==="generating"&&Date.now()-job.updated<120000;
  if(job.etsyJob) $("reviewHint").textContent="Actual Etsy job: check the status below. Publishing is not available.";
  else if(job.status==="simulated")$("reviewHint").textContent="Local test complete. Review your listing and click Create Etsy Draft when ready.";
  else $("reviewHint").textContent="Read the text and check every section. Only Create Etsy Draft sends a new draft to your shop.";
 }catch(e){notice(e.message,true)}
}
async function saveReview(){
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
$("retry").onclick=async()=>{try{if(state.busy)throw Error("Wait until the current generation finishes.");await flushReview();const j=await db.get(state.job.id);if(j.status==="generating"&&Date.now()-j.updated<120000)throw Error("Generation may still be running. Wait before retrying.");if(j.etsyJob)throw Error("This SKU already has an actual Etsy job. Check its history.");if(j.result&&!confirm(REPLACE_TEXT))return;await run(j)}catch(e){notice(e.message,true)}};
function copyText(j){let d=j.details||{},r=j.result;return [r.title,r.description,"Tags: "+r.tags.join(", "),"SKU: "+j.product.sku,"Category: "+j.product.category,"Materials: "+j.product.materials,"Price: "+d.price,"Quantity: "+d.quantity,"Production: "+d.production,"Shipping: "+d.shipping,"Variation dimensions: "+d.dimensions,"Variants:\n"+d.variants].join("\n\n")}
async function copy(text){await navigator.clipboard.writeText(text);notice("Copied for manual transfer.")}
document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=async()=>{try{await copy($(b.dataset.copy).value)}catch(e){notice("Clipboard unavailable; select and copy manually.",true)}});
$("copyAll").onclick=async()=>{try{let j=await saveReview();await copy(copyText(j));if(!j.etsyJob)await db.update(j.id,s=>{j.status=s.status="prepared"});showStatus(j)}catch(e){notice(e.message,true)}};
$("export").onclick=async()=>{try{let j=await saveReview(),exported={product:{...j.product,images:j.product.images.map(im=>({name:im.name,mime:im.mime,kind:im.kind,alt:altText(j.product,im)}))},listing:j.result,details:j.details,output:"manual-transfer only"};let url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:"application/json"})),a=el("a");a.href=url;a.download=j.product.sku+"-listing.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);notice("Listing JSON downloaded (photos not included).")}catch(e){notice(e.message,true)}};
// One save for every group. Nothing is stored when a value is wrong.
const saleFields={price:"defaultPrice",quantity:"defaultQuantity",production:"defaultProduction",shipping:"defaultShipping",shippingNote:"descriptionShipping"};
$("saveSettings").onclick=async()=>{try{
  const wrong=(id,text)=>{goTo($(id));throw Error(text)},model=$("modelChoice").value||$("model").value.trim();
  if(!/^[\w.-]+$/.test(model))wrong("model","Enter a valid model name.");
  const saleDefaults=Object.fromEntries(Object.entries(saleFields).map(([k,id])=>[k,$(id).value.trim()])),{price,quantity}=saleDefaults;
  if(price&&!(Number(price)>0))wrong("defaultPrice","Default price must be positive or blank.");
  if(quantity&&(!/^\d+$/.test(quantity)||Number(quantity)<1||Number(quantity)>999))wrong("defaultQuantity","Default quantity must be 1-999 or blank.");
  const byCategory=prefix=>Object.fromEntries(categoryNames.map(name=>[name,$(prefix+name).value.trim()]).filter(x=>x[1]));
  const etsyDefaults={...state.etsyDefaults,...Object.fromEntries(Object.entries(defaultFields).map(([k,id])=>[k,$(id).value.trim()])),mapping:byCategory("map"),sections:byCategory("section")};
  const next={mode:$("mode").value,model,photoDetail:$("photoDetail").value,consent:$("consent").checked,saleDefaults,etsyDefaults},key=$("key").value.trim();
  await chrome.storage.local.set(next);await chrome.storage.session.set({geminiKey:key});Object.assign(state,next,{key});
  showMode();showSetup();notice("Settings saved."+(state.mode==="mock"?" Demo mode is on: no AI is used.":""));
}catch(e){notice(e.message,true)}};
// Entering a key means the seller wants Gemini. Demo mode can still be chosen under Advanced afterwards.
$("key").addEventListener("input",()=>{if($("key").value.trim())$("mode").value="gemini"});
function showMode(){$("modeBadge").textContent=state.mode==="mock"?"Demo":"Gemini AI"}
$("modelChoice").replaceChildren(...MODELS.map(m=>new Option(m.name,m.id)),new Option("Other model",""));
$("modelChoice").onchange=()=>{
  const m=MODELS.find(x=>x.id===$("modelChoice").value);$("modelLabel").hidden=!!m;$("modelNote").hidden=!m?.until;
  if(m?.until)$("modelNote").textContent="Google keeps this model at least until "+new Date(m.until).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"})+". From then on the studio uses "+m.next+".";
};
function showSettings(){
  const model=activeModel(state.model),listed=MODELS.some(m=>m.id===model);
  $("modelChoice").value=listed?model:"";$("model").value=listed?"":model;$("modelChoice").onchange();$("photoDetail").value=state.photoDetail;
  $("mode").value=state.mode;$("key").value=state.key;$("consent").checked=!!state.consent;showMode();
  for(const [k,id] of Object.entries(saleFields))$(id).value=state.saleDefaults[k]??(k==="shippingNote"?DEFAULT_SHIPPING_NOTE:"");
}
// Setup checklist: [text, finished, group, field]
function setupSteps(){
  const d=state.etsyDefaults,s=state.etsyStatus,mapped=categoryNames.filter(name=>d.mapping?.[name]).length;
  return [["Connect the backend",!!s,"backendKey"],["Authorize your Etsy shop",!!s?.connected,"connectEtsy"],["Add the Gemini key and allow sending product data",state.mode==="gemini"&&!!state.key&&!!state.consent,"key"],
    ["Choose shipping and processing profiles, who made it and when",["shipping_profile_id","readiness_state_id","who_made","when_made"].every(k=>d[k]),"etsyDefaultShipping"],["Choose a return policy",!!d.return_policy_id,"etsyDefaultReturn"],
    ["Match your categories ("+mapped+" of "+categoryNames.length+")",mapped>0,"map"+(categoryNames.find(name=>!d.mapping?.[name])||categoryNames[0])]];
}
function showSetup(){
  if(!settingsReady)return;
  const steps=setupSteps(),done=steps.filter(x=>x[1]).length,next=steps.find(x=>!x[1]);
  $("setupCount").textContent=done+" of "+steps.length;$("setupCount").className="pill "+(next?"warn":"good");
  $("setupSteps").replaceChildren(...steps.map(([text,finished,field])=>{const li=el("li"),b=el("button",(finished?"✓ ":"○ ")+text,finished?"done":"");b.type="button";b.setAttribute("aria-label",(finished?"Done: ":"To do: ")+text);b.onclick=()=>goTo($(field));li.append(b);return li}));
  $("setupCard").hidden=!next;$("setupTitle").textContent="Setup: "+done+" of "+steps.length+" done";$("setupNext").textContent=next?"Next: "+next[0]:"";
}
let settingsReady=false;
$("openSetup").onclick=()=>{page("settings");const next=setupSteps().find(x=>!x[1]);if(next)goTo($(next[2]))};
// Settings opens with the group that still needs something.
function openNextStep(){
  showSetup();const next=setupSteps().find(x=>!x[1]);
  if(next&&!document.querySelector("#settings .card[open]"))$(next[2]).closest(".card").open=true;
}
$("clearKey").onclick=async()=>{await chrome.storage.session.remove("geminiKey");state.key="";$("key").value="";showSetup();notice("Gemini key forgotten.")};
$("applyDefaults").onclick=()=>{let {details}=reviewValues(),filled=autofillSaleDetails(state.saleDefaults,details);for(const field of detailsFields)$(field).value=filled[field]||"";reviewChanged();updateErrorBar();notice("Saved defaults applied only to blank fields.")};
chrome.storage.local.get(["mode","model","photoDetail","consent","saleDefaults","usualSizes"]).then(async s=>{Object.assign(state,s);let k=await chrome.storage.session.get("geminiKey");state.key=k.geminiKey||"";showSettings();newBuilder.load($("create").elements.category.value,newBuilder.value());await restoreForm();refresh()}).catch(e=>notice(e.message,true));
refreshHistory().catch(()=>{});
window.addEventListener("focus",()=>{if(!$("home").hidden){refresh();syncDrafts()}else if(state.job&&state.job.id&&!$("review").hidden)db.get(state.job.id).then(j=>{if(j?.status==="simulated"&&state.job.status!=="simulated")openJob(j.id)})});



// Templates and duplication share one preset shape; see presets.mjs.
function renderTemplates(selected=""){
  const select=$("templateSelect");select.replaceChildren(new Option(state.templates.length?"Choose a template":"No templates saved yet",""));
  for(const t of state.templates)select.append(new Option(t.name+(t.isDefault?" · default for "+t.preset.category:""),t.name));
  select.value=selected;showTemplateActions();
}
function showTemplateActions(){
  const t=state.templates.find(t=>t.name===$("templateSelect").value);
  $("deleteTemplate").disabled=!t;$("defaultTemplate").hidden=!t;
  if(t)$("defaultTemplate").textContent=(t.isDefault?"Stop using as default for ":"Use as default for ")+t.preset.category;
}
$("defaultTemplate").onclick=async()=>{try{
  const name=$("templateSelect").value,next=toggleDefault(state.templates,name);await chrome.storage.local.set({productTemplates:next});state.templates=next;renderTemplates(name);
  const t=next.find(t=>t.name===name);notice(t.isDefault?"New "+t.preset.category+" listings start from \""+name+"\".":"\""+name+"\" is no longer a default.");
}catch(e){notice(e.message,true)}};
// Clears what a template fills. The SKU, the photos and their hand-made order stay.
function resetFields(){const form=$("create"),sku=form.elements.sku.value,order=$("autoMediaOrder").checked;form.reset();form.elements.sku.value=sku;$("autoMediaOrder").checked=order}
function fillCreate(preset,source,auto=false){
  const form=$("create"),read=presetChoices(preset);resetFields();
  const values={name:preset.name,category:preset.category,facts:preset.facts,materials:preset.materials,salePrice:preset.price,saleQuantity:read?.quantity||preset.quantity,saleProduction:preset.production,saleShipping:preset.shipping,...(read?{}:{dimensions:preset.dimensions,variants:preset.variants})};
  for(const [name,value] of Object.entries(values))form.elements[name].value=value||"";
  form.elements.rowsShared.checked=!read&&!!preset.sharedQuantity;$("newTaxonomy").value=preset.etsy?.taxonomy_id||"";
  newBuilder.load(preset.category,read?.choices);$("newBuilderBox").open=hasChoices(read?.choices);$("newRows").open=!read;
  factsHint();state.preset=structuredClone(preset);state.auto=auto;
  $("presetNote").textContent="Filled from "+source+"."+(read?"":" Its variation rows are under Advanced and are renamed to the new SKU."+(preset.lengthOptions?" Bracelet lengths to add: "+preset.lengthOptions+".":""))+" Enter the SKU, add this product's photos and check every detail, weight and price.";
  $("presetBox").hidden=false;formChanged();updateErrorBar();
}
// A default template fills only a form nobody has written in.
function applyDefault(){
  const category=$("create").elements.category.value,t=!state.typed&&!state.preset&&defaultTemplate(state.templates,category);
  if(t)fillCreate(t.preset,"your default template for "+category+", \""+t.name+"\"",true);
}

// The one unfinished New listing form is kept while typing and restored when the panel opens again.
const newBuilder=createBuilder($("newBuilder"),{usualSizes:usualFor,changed:()=>{state.typed=true;formChanged();updateErrorBar()}});
function usualFor(category){return state.usualSizes[category]||[]}
function rememberSizes(category,sizes){if(!sizes.length)return;state.usualSizes={...state.usualSizes,[category]:sizes};chrome.storage.local.set({usualSizes:state.usualSizes}).catch(()=>{})}
let formTimer=0,formMedia=false,formSaving=Promise.resolve();
function formFilled(){
  const f=$("create").elements;
  return !!(f.sku.value.trim()||state.images.length||state.video||(state.typed||state.preset&&!state.auto)&&(["name","facts","materials"].some(n=>f[n].value.trim())||hasChoices(newBuilder.value())));
}
function formChanged(media=false){formMedia||=media;clearTimeout(formTimer);formTimer=setTimeout(saveForm,600)}
function saveForm(){
  if(!formTimer)return;
  clearTimeout(formTimer);formTimer=0;const media=formMedia&&{images:[...state.images],video:state.video||null};formMedia=false;
  const fields=formFilled()&&{values:Object.fromEntries(new FormData($("create"))),taxonomy:$("newTaxonomy").value,autoOrder:$("autoMediaOrder").checked,choices:newBuilder.value(),preset:state.preset,typed:state.typed,auto:state.auto,saved:Date.now()};
  formSaving=formSaving.then(()=>fields?db.saveForm(fields,media):db.clearForm()).catch(e=>notice("Could not keep the unfinished listing: "+e.message,true));
}
window.addEventListener("pagehide",saveForm);document.addEventListener("visibilitychange",()=>{if(document.hidden)saveForm()});
function emptyForm(){
  $("create").reset();suggesting=null;$("suggestionBox").hidden=true;state.images=[];state.video=null;$("newVideoName").textContent="";photoList([],$("photoList"),true);formChanged(true);saveForm();
}
const formName=()=>[$("create").elements.sku.value.trim(),$("create").elements.name.value.trim()].filter(Boolean).join(" · ")||"without a name";
function replaceForm(){if(formFilled()&&!confirm("Replace the unfinished listing "+formName()+"?"))return false;emptyForm();return true}
async function restoreForm(){
  const saved=await db.loadForm();if(!saved||formFilled())return;
  const form=$("create");form.reset();
  for(const [name,value] of Object.entries(saved.values)){const field=form.elements[name];if(field?.type==="checkbox")field.checked=true;else if(field)field.value=value}
  $("newTaxonomy").value=saved.taxonomy||"";$("autoMediaOrder").checked=saved.autoOrder;newBuilder.load(form.elements.category.value,saved.choices);
  $("newBuilderBox").open=hasChoices(saved.choices);$("newRows").open=!!saved.values.variants;
  Object.assign(state,{images:saved.images,video:saved.video,preset:saved.preset,typed:saved.typed,auto:saved.auto});
  photoList(state.images,$("photoList"),true);$("newVideoName").textContent=state.video?.name||"";factsHint();
  $("presetNote").textContent="Unfinished listing from "+new Date(saved.saved).toLocaleString()+". Continue where you stopped.";$("presetBox").hidden=false;updateErrorBar();
}
function showUnfinished(){
  $("unfinished").hidden=!formFilled();$("unfinishedName").textContent="Unfinished listing "+formName();$("unfinishedInfo").textContent=state.images.length+" photos · kept in this browser";
}
$("continueForm").onclick=()=>page("new");
$("discardForm").onclick=()=>{if(!confirm("Discard the unfinished listing "+formName()+", including its photos? This cannot be undone."))return;emptyForm();showUnfinished()};

// Suggestions from photos and notes. Nothing enters the form until the seller accepts it.
const suggestionLabels={category:"Category",name:"Product name",stoneShape:"Stone shape",metalColour:"Metal colour",style:"Style",materials:"Materials"};
let suggesting=null;
function acceptSuggestion(key,value){
  const f=$("create").elements;
  if(["stoneShape","metalColour","style"].includes(key))f.facts.value=(f.facts.value.trimEnd()+"\n"+suggestionLabels[key]+": "+value).trim();
  else{f[key].value=value;if(key==="category")f[key].dispatchEvent(new Event("change",{bubbles:true}))}
  state.typed=true;formChanged();updateErrorBar();
}
function showSuggestions(found){
  const f=$("create").elements,news=Object.entries(found).filter(([key,value])=>f[key]?f[key].value.trim()!==value:!f.facts.value.toLowerCase().includes(value.toLowerCase()));
  const box=$("suggestionBox"),rows=news.map(([key,value])=>{
    const row=el("div",null,"copyrow"),use=el("button","Use","secondary small");use.type="button";use.setAttribute("aria-label","Use "+suggestionLabels[key]);
    use.onclick=()=>{acceptSuggestion(key,value);use.disabled=true;use.textContent="Used"};row.append(el("span",suggestionLabels[key]+": "+value),use);return row;
  });
  box.hidden=false;box.replaceChildren(el("p",rows.length?"Check each suggestion against the real product. Weight, purity, origin and certificates are never suggested.":"No new suggestions. Add clearer photos or more notes."),...rows);
  if(rows.length>1){const all=el("button","Use all","secondary wide");all.type="button";all.onclick=()=>{for(const b of box.querySelectorAll(".copyrow button:not(:disabled)"))b.click();all.disabled=true};box.append(all)}
}
$("suggestDetails").onclick=async()=>{
  const notes=state.auto&&!state.typed?"":[$("create").elements.name.value,$("create").elements.facts.value,$("create").elements.materials.value].map(x=>x.trim()).filter(Boolean).join("\n");
  if(!state.images.length&&!notes){notice("Add a photo or write a few notes first.",true);return}
  const ctrl=suggesting=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000),button=$("suggestDetails");button.disabled=true;button.textContent="Reading photos and notes…";
  try{const found=await suggestDetails({images:state.images,notes},state,ctrl.signal);if(suggesting===ctrl)showSuggestions(found)}
  catch(e){if(suggesting===ctrl)notice(e.name==="AbortError"?"Reading the photos timed out. Try again.":e.message,true)}
  finally{clearTimeout(timer);button.disabled=false;button.textContent="Fill from photos and notes"}
};
async function deleteJob(id){
  try{
    const job=await db.get(id);if(!job)throw Error("Product not found.");
    if(job.status==="generating"&&Date.now()-job.updated<120000||["queued","writing"].includes(job.etsyJob?.status))throw Error("Wait until the current operation on this product finishes.");
    if(!confirm("Delete "+job.product.sku+" from this browser, including its photos? This cannot be undone. Etsy drafts, backend draft history and cloud backups are not removed."))return;
    await db.remove(id);if(state.job?.id===id)state.job=null;
    page("home");notice(job.product.sku+" deleted from this browser.");
  }catch(e){notice(e.message,true)}
}
$("deleteProduct").onclick=()=>{if(state.job)deleteJob(state.job.id)};
async function duplicateJob(id){
  try{
    const job=await db.get(id);if(!job)throw Error("Product not found.");
    startDuplicate(job.product,job.details,job.etsyDetails);
  }catch(e){notice(e.message,true)}
}
function startDuplicate(product,details,etsyDetails){
  if(!replaceForm())return;page("new");
  fillCreate(buildPreset({product,details,etsyDetails}),product.sku);$("create").elements.sku.focus();
}
function reviewSource(){
  if(!state.job)throw Error("Open a product first.");
  const details=reviewValues().details;
  return {product:state.job.product,details,etsyDetails:readEtsyReview()};
}
async function storeTemplate(name,preset){
  name=name.trim();if(!name)throw Error("Enter a template name.");
  const n=state.templates.findIndex(t=>t.name.toLowerCase()===name.toLowerCase());
  if(n>=0&&!confirm("Replace the template \""+state.templates[n].name+"\"?"))return;
  if(n<0&&state.templates.length>=50)throw Error("Delete a template first. Maximum 50.");
  const next=[...state.templates];next.splice(n<0?next.length:n,n<0?0:1,{name,preset,...(state.templates[n]?.isDefault&&state.templates[n].preset.category===preset.category?{isDefault:true}:{})});
  await chrome.storage.local.set({productTemplates:next});state.templates=next;renderTemplates(name);notice("Template saved.");
}
$("templateSelect").onchange=()=>{const t=state.templates.find(t=>t.name===$("templateSelect").value);if(t){fillCreate(t.preset,"template \""+t.name+"\"");$("templateSelect").value=t.name;$("templateName").value=t.name}showTemplateActions()};
$("deleteTemplate").onclick=async()=>{try{const name=$("templateSelect").value;if(!name||!confirm("Delete the template \""+name+"\"?"))return;const next=state.templates.filter(t=>t.name!==name);await chrome.storage.local.set({productTemplates:next});state.templates=next;renderTemplates();notice("Template deleted.")}catch(e){notice(e.message,true)}};
$("saveTemplate").onclick=async()=>{try{
  const f=Object.fromEntries(new FormData($("create"))),kept=state.preset||{};
  const details={price:f.salePrice,quantity:f.saleQuantity,production:f.saleProduction,shipping:f.saleShipping,dimensions:f.dimensions,variants:f.variants,sharedQuantity:!!f.rowsShared},ticked=newBuilder.value();
  const preset=buildPreset({product:f,details,etsyDetails:{...kept.etsy,taxonomy_id:$("newTaxonomy").value}});
  if(hasChoices(ticked))Object.assign(preset,{choices:ticked,dimensions:"",variants:""});
  await storeTemplate($("templateName").value,preset);
}catch(e){notice(e.message,true)}};
$("saveReviewTemplate").onclick=async()=>{try{await storeTemplate($("reviewTemplateName").value,buildPreset(reviewSource()))}catch(e){notice(e.message,true)}};
$("duplicateProduct").onclick=()=>{try{const s=reviewSource();startDuplicate(s.product,s.details,s.etsyDetails)}catch(e){notice(e.message,true)}};
for(const id of ["templateName","reviewTemplateName"])$(id).onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$(id==="templateName"?"saveTemplate":"saveReviewTemplate").click()}};
$("clearPreset").onclick=()=>{if(state.images.length&&!confirm("Clear the form, including its photos?"))return;emptyForm();updateErrorBar()};
$("create").addEventListener("reset",()=>{
  Object.assign(state,{preset:null,tried:false,typed:false,auto:false});newBuilder.load(categoryNames[0]);
  $("presetBox").hidden=true;$("newBuilderBox").open=$("newRows").open=false;$("templateSelect").value=$("templateName").value="";showTemplateActions();
});
// Category-bound settings must not follow a product into another category.
$("create").elements.category.addEventListener("change",()=>{
  const form=$("create").elements,category=form.category.value,kept=state.preset;
  if(!state.typed&&state.auto){resetFields();form.category.value=category}
  else if(kept&&kept.category!==category){
    Object.assign(kept,{etsy:{},category});form.dimensions.value=form.variants.value="";$("newTaxonomy").value="";
    $("presetNote").textContent="Category changed: copied Etsy settings, sizes and typed rows were removed. Check every detail.";
  }
  newBuilder.setCategory(category);factsHint();applyDefault();formChanged();updateErrorBar();
});
chrome.storage.local.get("productTemplates").then(s=>{state.templates=s.productTemplates||[];renderTemplates()});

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

// ID fields show names once they are known; without names the ID box stays usable.
const nameFields=[["newTaxonomy","taxonomy",()=>$("create").elements.category.value],["liveTaxonomy","taxonomy",()=>state.job?.product?.category],["liveShipping","shipping"],["etsyDefaultShipping","shipping"],["liveProcessing","processing"],["etsyDefaultProcessing","processing"],["liveReturn","returns"],["etsyDefaultReturn","returns"],["liveSection","sections"],...categoryNames.flatMap(name=>[["map"+name,"taxonomy",()=>name],["section"+name,"sections"]])];
$("categoryMap").replaceChildren(...categoryNames.map(name=>{
  const row=el("div",null,"map-row");row.append(el("strong",categoryLabel(name)));
  for(const [prefix,label] of [["map","Etsy category"],["section","Shop section"]]){const box=el("label",label),input=el("input");input.id=prefix+name;input.type="number";input.min="1";box.append(input);row.append(box)}
  return row;
}));
function syncNames(){
  for(const [id,kind,category] of nameFields){
    const input=$(id),list=state.names[kind]||[];let select=$(id+"Name");
    if(!select){
      if(!list.length)continue;
      select=el("select");select.id=id+"Name";select.setAttribute("aria-label",(id.startsWith("map")||id.startsWith("section")?categoryLabel(id.replace(/^(map|section)/,""))+": ":"")+(input.parentElement.textContent.trim()||kind));
      select.onchange=()=>{input.value=select.value;input.dispatchEvent(new Event("input",{bubbles:true}));syncNames()};input.after(select);
    }
    const group=category?.()||"",mapped=id==="newTaxonomy"?list.find(x=>x[0]===defaultsFor(group).taxonomy_id)?.[1]:"";
    const blank=id==="newTaxonomy"?"Saved category mapping"+(mapped?": "+mapped:" (none yet)"):kind==="sections"?"No section":"Select";
    const signature=[input.value,group,blank,list.length,state.names.version].join("|");
    if(select.dataset.signature!==signature){
      select.dataset.signature=signature;select.replaceChildren(new Option(blank,""),...choices(list,input.value,group,kind).map(([value,label])=>new Option(label,value)));
      select.value=input.value;
    }
    input.hidden=!!list.length;select.hidden=!list.length;
  }
}
const nameLists={shipping:["/shipping",r=>profileNames(r,"shipping")],processing:["/processing",r=>profileNames(r,"processing")],taxonomy:["/taxonomy",r=>taxonomyLeaves(r)],returns:["/return-policies",policyNames],sections:["/sections",sectionNames]};
async function loadNames(kinds){
  const next={...state.names};
  for(const kind of kinds){
    const [path,read]=nameLists[kind];
    try{next[kind]=read((await api(path)).results||[])}
    // A backend that was not updated yet does not know these two lists.
    catch(e){if(e.status!==404||!["returns","sections"].includes(kind))throw e}
  }
  next.shop=state.etsyStatus?.shop?.shop_id||"";next.version=Date.now();state.names=next;
  await chrome.storage.local.set({etsyNames:next});syncNames();
}
// Cached names belong to one shop.
async function loadMissingNames(status){
  const shop=String(status.shop?.shop_id||"");
  if(String(state.names.shop||"")!==shop)state.names={};
  const missing=["shipping","processing","taxonomy"].filter(k=>!state.names[k]?.length).concat(["returns","sections"].filter(k=>!state.names[k]));
  if(missing.length)await loadNames(missing);
}
const namesReady=chrome.storage.local.get("etsyNames").then(s=>{state.names=s.etsyNames||{};syncNames()});

// Official Etsy connection; app credentials never enter the extension.
const api=(path,body)=>localApi(state.backendKey,path,body,state.backendOrigin);
const etsyFields={taxonomy_id:"liveTaxonomy",shipping_profile_id:"liveShipping",readiness_state_id:"liveProcessing",return_policy_id:"liveReturn",shop_section_id:"liveSection",who_made:"liveWho",when_made:"liveWhen"};
const defaultFields={shipping_profile_id:"etsyDefaultShipping",readiness_state_id:"etsyDefaultProcessing",return_policy_id:"etsyDefaultReturn",who_made:"etsyDefaultWho",when_made:"etsyDefaultWhen"};
function defaultsFor(category){const d=state.etsyDefaults,shared=Object.fromEntries(Object.keys(defaultFields).map(k=>[k,d[k]||""]));return {...shared,taxonomy_id:d.mapping?.[category]||"",shop_section_id:d.sections?.[category]||"",confirm:false}}
function readEtsyReview(){return {...Object.fromEntries(Object.entries(etsyFields).map(([key,id])=>[key,$(id).value.trim()])),confirm:$("liveReviewConfirm").checked}}
function retryEligible(job){return !!job&&!job.listing_id&&(job.status==="blocked"||(job.status==="uncertain"&&job.progress==="Failed at: Creating Etsy draft"&&job.error?.includes("Etsy HTTP 400")))}
// A submitted draft can no longer take changes from here, except a rejected one that may be retried.
function lockReview(j,redraw=false){
  const locked=!!j.etsyJob&&!retryEligible(j.etsyJob),photos=$("reviewPhotos");
  for(const id of [...Object.values(sourceFields),"correctSource","reviewAddPhotos","reviewVideo","removeVideo"])$(id).disabled=locked;
  document.querySelectorAll("[data-new]").forEach(b=>{b.disabled=locked||!j.result||state.busy});
  if(redraw||photos.dataset.locked!==String(locked)){photos.dataset.locked=locked;photoList(j.product.images,photos,!locked)}
}
function updateRetryButton(j){lockReview(j);$("copyDiagnostics").hidden=!j.etsyJob;$("retryActual").hidden=!retryEligible(j.etsyJob);$("retryActual").disabled=!retryEligible(j.etsyJob);
  const unfinished=j.etsyJob?.status==="uncertain"&&!retryEligible(j.etsyJob);
  $("createEtsy").hidden=!!j.etsyJob;$("confirmLabel").hidden=!!j.etsyJob&&!retryEligible(j.etsyJob);$("resumeDraft").hidden=!unfinished;$("freeSku").hidden=!(unfinished||j.etsyJob?.status==="created");showTodo();
}
async function addReviewPhotos(chosen){
  const j=state.job;if(!j||j.etsyJob&&!retryEligible(j.etsyJob))throw Error("Cannot change photos for completed or uncertain partial Etsy jobs.");
  const files=[...chosen].filter(f=>accepted.has(f.type));if(!files.length)throw Error("Choose supported photos.");
  const {images,resized}=await preparePhotos(files,j.product.images);
  j.product.images=images;photoList(images,$("reviewPhotos"),true);$("liveReviewConfirm").checked=false;reviewChanged();updateErrorBar();
  notice(resizedNote(resized)+"Photos added. Classify each accurately and regenerate source.");
}
$("reviewAddPhotos").onchange=async()=>{try{await addReviewPhotos($("reviewAddPhotos").files)}catch(e){notice(e.message,true)}finally{$("reviewAddPhotos").value=""}};
// Files dropped outside a photo area must not replace the panel with the image.
for(const type of ["dragover","drop"])window.addEventListener(type,e=>{if(e.dataTransfer?.types.includes("Files"))e.preventDefault()});
for(const [id,add] of [["photoDrop",addFiles],["reviewDrop",addReviewPhotos]]){
  const zone=$(id);
  zone.ondragover=e=>{if(!e.dataTransfer.types.includes("Files"))return;e.preventDefault();zone.classList.add("dragging")};
  zone.ondragleave=e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove("dragging")};
  zone.ondrop=async e=>{zone.classList.remove("dragging");if(!e.dataTransfer.files.length)return;e.preventDefault();try{await add(e.dataTransfer.files)}catch(err){notice(err.message,true)}};
}
$("correctSource").onclick=async()=>{try{
  if(state.busy)throw Error("Wait until the current generation finishes.");
  const j=state.job;if(!j||j.etsyJob&&!retryEligible(j.etsyJob))throw Error("Cannot correct this externally written listing.");
  const source=sourceValues(),product={...j.product,...source};validateProduct(product);
  if(j.result&&!confirm(REPLACE_TEXT))return;
  await flushReview();
  const details=reviewValues().details,etsyDetails={...readEtsyReview(),confirm:false};
  if(product.category!=="Bracelets")details.lengthOptions="";
  // The Etsy category and the shop section belong to the product category; the other settings do not.
  if(product.category!==j.product.category){const {taxonomy_id,shop_section_id}=defaultsFor(product.category);Object.assign(etsyDetails,{taxonomy_id,shop_section_id})}
  const saved=await db.update(j.id,s=>{Object.assign(s.product,source);Object.assign(s,{details,etsyDetails});delete s.sourceDraft});
  if(!saved)throw Error("Product not found.");await run(saved);
}catch(e){notice(e.message,true)}};
$("copyDiagnostics").onclick=async()=>{try{if(!state.job?.etsyJob)throw Error("No Etsy job recorded.");let info=await api("/drafts/"+state.job.etsyJob.id+"/diagnostics");await navigator.clipboard.writeText(JSON.stringify(info,null,2));notice("Copied read-only Etsy request diagnostics. No API keys included.")}catch(e){notice(e.message,true)}};
function fillEtsyReview(j){
  let d=j.etsyDetails||defaultsFor(j.product.category);
  // Products saved before these two settings existed start with the saved defaults, which must be confirmed.
  if(!j.etsyJob&&d.return_policy_id===undefined){const {return_policy_id,shop_section_id}=defaultsFor(j.product.category);d={...d,return_policy_id,shop_section_id,confirm:d.confirm&&!return_policy_id&&!shop_section_id}}
  for(const [key,id] of Object.entries(etsyFields))$(id).value=d[key]||"";$("liveReviewConfirm").checked=!!d.confirm;$("createEtsy").disabled=!j.result||!!j.etsyJob;updateRetryButton(j);$("etsyProgress").hidden=!j.etsyJob;if(j.etsyJob)renderJob(j.etsyJob,$("etsyProgress"));if(j.etsyJob&&state.backendKey)refreshActual(j).catch(e=>notice(e.message,true))}
function renderJob(job,target){target.hidden=false;target.replaceChildren(el("p",job.status+" - "+(job.progress||"")));if(job.error)target.append(el("p",job.error,job.status==="created"?"hint":"error"));if(/^\d+$/.test(String(job.listing_id))){let a=el("a","Open Etsy listing "+job.listing_id);a.href="https://www.etsy.com/your/shops/me/listing-editor/edit/"+job.listing_id;a.target="_blank";a.rel="noopener noreferrer";target.append(a)}}
function connectionText(s){const shop=s.shop||{};return s.connected?"Connected: "+(shop.shop_name||"shop "+shop.shop_id)+(shop.currency_code?" ("+shop.currency_code+")":""):s.configured?"Backend connected. Authorize Etsy shop.":"Backend connected. Configure app credentials first."}
async function actualStatus(){if(!state.backendKey)throw Error("Connect backend in Settings.");let s=await api("/status");state.etsyStatus=s;showSetup();if(s.connected&&String(state.names.shop||"")!==String(s.shop?.shop_id||""))await loadMissingNames(s).catch(()=>{});$("etsyConnection").textContent=connectionText(s);if(!s.connected)throw Error("Authorize your Etsy shop in Settings.");return s}
$("oauthRedirect").value=chrome.identity.getRedirectURL("etsy");
function connectedStatus(s){state.etsyStatus=s;showSetup();if(s.connected)loadMissingNames(s).catch(()=>{});$("etsyConnection").textContent=connectionText(s);$("cloudStatus").textContent=s.cloud?"Railway connected · "+s.storage:"Local backend · cloud backup unavailable.";return s}
$("backendConnect").onclick=async()=>{try{
 const origin=backendUrl($("backendUrl").value),key=$("backendKey").value.trim();if(!key)throw Error("Enter your backend access key.");
 if(origin.startsWith("https:")){if(!await chrome.permissions.request({origins:[origin+"/*"]}))throw Error("Railway host permission is required.")}
 let s=await localApi(key,"/status",undefined,origin);state.backendKey=key;state.backendOrigin=origin;await chrome.storage.local.set({backendOrigin:origin});await chrome.storage.session.set({backendKey:key,backendKeyOrigin:origin});connectedStatus(s);
}catch(e){notice(e.message,true)}};
$("connectEtsy").onclick=async()=>{if($("connectEtsy").disabled)return;$("connectEtsy").disabled=true;$("connectEtsy").textContent="Authorizing…";try{if(!state.backendKey)throw Error("Connect backend first.");let {url}=await api("/oauth/begin",{redirect:$("oauthRedirect").value});let result=await chrome.identity.launchWebAuthFlow({url,interactive:true});if(!result)throw Error("Etsy authorization cancelled.");await api("/oauth/finish",{url:result});await loadMissingNames(await actualStatus());notice("Etsy authorized.")}catch(e){notice(e.message,true)}finally{$("connectEtsy").disabled=false;$("connectEtsy").textContent="Authorize Etsy shop"}};
function loadDefaults(){
  // Settings from the former bracelet import continue as normal defaults.
  const {reference,...d}=state.etsyDefaults;
  if(reference){
    d.return_policy_id||=String(reference.return_policy_id||"");d.sections={Bracelets:String(reference.shop_section_id||""),...d.sections};
    state.etsyDefaults=d;chrome.storage.local.set({etsyDefaults:d}).catch(()=>{});
  }
  for(const [k,id] of Object.entries(defaultFields))$(id).value=d[k]||"";
  for(const name of categoryNames){$("map"+name).value=d.mapping?.[name]||"";$("section"+name).value=d.sections?.[name]||""}
  syncNames();
}
$("suggestMap").onclick=async()=>{try{
  await actualStatus();await loadMissingNames(state.etsyStatus);let filled=0;
  for(const name of categoryNames){
    const match=suggestMatch(name,state.names.taxonomy,state.names.sections);
    for(const [prefix,value] of [["map",match.taxonomy_id],["section",match.shop_section_id]])if(value&&!$(prefix+name).value){$(prefix+name).value=value;filled++}
  }
  syncNames();notice(filled?filled+" matches filled in. Check them, choose the rest, then save.":"No further clear match. In each list the categories of that type come first.");
}catch(e){notice(e.message,true)}};
$("loadLists").onclick=async()=>{try{await actualStatus();await loadNames(["shipping","processing","returns","sections","taxonomy"]);notice(state.names.returns?"Lists loaded from Etsy.":"Profiles loaded. Update the backend to load return policies and shop sections.")}catch(e){notice(e.message,true)}};
$("loadHistory").onclick=async()=>{try{let jobs=await api("/drafts");$("etsyHistory").replaceChildren();for(let j of jobs){let box=el("div");box.append(el("strong",j.sku));let status=el("div");renderJob(j,status);box.append(status);$("etsyHistory").append(box)}if(!jobs.length)$("etsyHistory").textContent="No actual draft jobs."}catch(e){notice(e.message,true)}};
async function saveDraftState(j,result){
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
      if(r.status==="created")notice(j.product.sku+": "+(r.error?"Draft saved. Add the listed attributes in Etsy, then complete compliance checks before publishing.":"API fields and inventory verified. Draft only; complete Etsy manual compliance checks before publishing."));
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
let submitting=false;
$("retryActual").onclick=async()=>{if(submitting||!readyForDraft())return;if(!confirm("I have checked Etsy Shop Manager and verified that no draft exists for this exact product. Retry the rejected draft with the corrected settings?"))return;submitting=true;$("retryActual").disabled=true;try{let j=await saveReview();await submitActual(j,true)}catch(e){notice(e.message,true)}finally{submitting=false;if(state.job)updateRetryButton(state.job)}};
$("resumeDraft").onclick=async()=>{
  if(submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  const j=state.job;if(!j?.etsyJob)return;
  submitting=true;$("resumeDraft").disabled=true;
  try{await actualStatus();await saveDraftState(j,await api("/drafts/"+j.etsyJob.id+"/resume",{}));notice("Continuing on the same Etsy draft.");await watchDraft(j)}
  catch(e){notice(e.message,true)}finally{submitting=false;$("resumeDraft").disabled=false}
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

$("createEtsy").onclick=async()=>{if(state.job?.etsyJob)return;if(submitting){notice("Another Etsy draft is still being created. Try again when it finishes.",true);return}
  if(!readyForDraft())return;
  submitting=true;
  $("createEtsy").disabled=true;
  try{
    const job=await saveReview();
    await submitActual(job);
  }catch(e){notice(e.message,true)}
  finally{
    submitting=false;
    $("createEtsy").disabled=!state.job?.result||!!state.job.etsyJob;
  }};
chrome.storage.local.get("etsyDefaults").then(s=>{state.etsyDefaults=s.etsyDefaults||{mapping:{}};loadDefaults()});
(async()=>{await namesReady;let saved=await chrome.storage.local.get("backendOrigin"),session=await chrome.storage.session.get(["backendKey","backendKeyOrigin"]);state.backendOrigin=backendUrl(saved.backendOrigin);$("backendUrl").value=state.backendOrigin;if((session.backendKeyOrigin||"http://127.0.0.1:8765")===state.backendOrigin){state.backendKey=session.backendKey||"";$("backendKey").value=state.backendKey;if(state.backendKey)try{connectedStatus(await api("/status"));syncDrafts()}catch{}}settingsReady=true;showSetup()})().catch(e=>notice(e.message,true));

$("sortNewPhotos").onclick=()=>{state.images=mediaOrder(state.images);photoList(state.images,$("photoList"),true);formChanged(true);notice("Suggested order applied. Verify the primary image and remaining sequence.");};
$("sortReviewPhotos").onclick=()=>{if(!state.job||state.job.etsyJob&&!retryEligible(state.job.etsyJob))return;state.job.product.images=mediaOrder(state.job.product.images);photoList(state.job.product.images,$("reviewPhotos"),true);$("liveReviewConfirm").checked=false;reviewChanged();notice("Suggested order applied. Verify before creating the draft.");};
async function verifiedVideo(file){
 if(!file||file.type!=="video/mp4"||file.size<12||file.size>15*1024*1024)throw Error("Select an MP4 video no larger than 15 MB.");
 const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
 if(String.fromCharCode(...header.slice(4,8))!=="ftyp")throw Error("Invalid MP4 container.");
 return {name:file.name,mime:file.type,blob:file,kind:"video"};
}
$("newVideo").onchange=async()=>{try{state.video=await verifiedVideo($("newVideo").files[0]);$("newVideoName").textContent=state.video.name;formChanged(true)}catch(e){notice(e.message,true)}};
$("reviewVideo").onchange=async()=>{try{if(!state.job||state.job.etsyJob&&!retryEligible(state.job.etsyJob))throw Error("Cannot change video on a submitted draft.");state.job.product.video=await verifiedVideo($("reviewVideo").files[0]);$("reviewVideoName").textContent=state.job.product.video.name;$("liveReviewConfirm").checked=false;reviewChanged()}catch(e){notice(e.message,true)}finally{$("reviewVideo").value=""}};
$("removeVideo").onclick=()=>{if(!state.job||state.job.etsyJob&&!retryEligible(state.job.etsyJob))return;state.job.product.video=null;$("reviewVideoName").textContent="No video";$("liveReviewConfirm").checked=false;reviewChanged()};

// Explicit private cloud backup. Never send secrets, consent or API tokens.
const backupBusy=async fn=>{if(state.busy||submitting)throw Error("Wait for the current listing operation to finish.");let buttons=[$("cloudBackup"),$("cloudRestore")];buttons.forEach(b=>b.disabled=true);try{let s=await api("/status");if(!s.cloud)throw Error("Connect the Railway cloud backend first.");await fn()}finally{buttons.forEach(b=>b.disabled=false)}};
$("cloudBackup").onclick=async()=>{try{if(!confirm("Back up saved products, photos and defaults to your private Railway storage? Existing snapshots with the same product ID will be replaced."))return;await backupBusy(async()=>{let jobs=await db.summaries(),n=0,failed=0;for(let row of jobs){try{let j=await db.get(row.id);if(["queued","generating"].includes(j.status))throw Error("Product generation still pending");let product={...j.product,images:await encodeImages(j.product.images),video:j.product.video?(await encodeImages([j.product.video]))[0]:null};await api("/backups",{...j,product});n++}catch(e){failed++;notice(row.sku+": "+e.message,true)}$("cloudStatus").textContent=`Backed up ${n}/${jobs.length}; ${failed} skipped or failed.`}await api("/backup-settings",{mode:state.mode,model:state.model,saleDefaults:state.saleDefaults,etsyDefaults:state.etsyDefaults,productTemplates:state.templates,usualSizes:state.usualSizes});notice(`Backup complete: ${n} product(s), ${failed} skipped or failed. Defaults saved.`,failed>0)})}catch(e){notice(e.message,true)}};
function restoreBlob(m){let bytes=Uint8Array.from(atob(m.data),c=>c.charCodeAt(0));const {data,...meta}=m;return {...meta,blob:new Blob([bytes],{type:m.mime})}}
$("cloudRestore").onclick=async()=>{try{if(!confirm("Restore missing products? Existing local products will be skipped. Saved listing defaults will replace local defaults. No Etsy writes will occur."))return;await backupBusy(async()=>{let local=await db.summaries(),known=new Set(local.map(j=>j.sku.toLowerCase())),rows=await api("/backups"),n=0,failed=0;for(let r of rows){if(known.has(r.sku.toLowerCase()))continue;try{let j=await api("/backups/"+r.id);j.product.images=j.product.images.map(restoreBlob);if(j.product.video)j.product.video=restoreBlob(j.product.video);if(j.etsyJob){try{j.etsyJob=await api("/drafts/"+j.etsyJob.id);j.status=j.etsyJob.status==="created"?"etsy_created":"error"}catch{j.status="error";j.error="Historical Etsy job not migrated. Inspect Etsy; do not submit again.";}}if(j.details)j.details.confirm=false;if(j.etsyDetails)j.etsyDetails.confirm=false;await db.add(j);known.add(r.sku.toLowerCase());n++}catch(e){failed++;notice(r.sku+": "+e.message,true)}}let settings=await api("/backup-settings");settings.productTemplates=mergeTemplates(state.templates,settings.productTemplates);await chrome.storage.local.set({...settings,productTemplates:settings.productTemplates});state.templates=settings.productTemplates;renderTemplates();Object.assign(state,settings);showSettings();loadDefaults();await refresh();notice(`Restored ${n} missing product(s); ${failed} failed. Existing products unchanged.`,failed>0)})}catch(e){notice(e.message,true)}};
