// Error center: lists what is missing on the current page and the recent errors.
import {clearErrorHistory,loadErrors,recordError} from "./errors.mjs";
import {categoryConflict,sourceConflicts} from "./etsy.mjs";
import {draftIssues,localSimulationDetails,productIssues} from "./logic.mjs";
import {$,currentPage,el,state} from "./ui.mjs";
import {page} from "./pages.mjs";
import {reviewValues,showTodo,sourceChanged,sourceFields} from "./reviewstate.mjs";
import {openJob} from "./review.mjs";
import {syncNames} from "./shop.mjs";
import {retryEligible} from "./drafts.mjs";
let recentErrors=[];
export function fieldTarget(field,section){
  return section==="new"?($("create").elements.namedItem(field)||$(field)):field==="photos"?$("reviewPhotos"):field==="tags"?$("tagInput"):$(sourceFields[field])||$(field)||$("sourceFacts");
}
// Opens every closed part around a field and goes to it.
export function goTo(target){
  if(!target)return;
  if(target.hidden&&$(target.id+"Name"))target=$(target.id+"Name");
  for(let d=target.closest("details");d;d=d.parentElement.closest("details"))d.open=true;
  target.scrollIntoView({behavior:"smooth",block:"center"});target.focus?.({preventScroll:true});
}
export function updateErrorBar(expand=false){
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
  if(section==="review"){state.reviewIssues=issues;showTodo()}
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
  const current=issues.length,others=state.jobErrors.length;
  $("errorCount").textContent=current?current+(untried?" needed":" to fix"):others?others+" job errors":recentErrors.length?recentErrors.length+" recent errors":"No issues";
  $("errorCount").className="pill "+(current&&untried?"":current||others?"bad":recentErrors.length?"warn":"good");
  $("errorBar").classList.toggle("has-errors",!!(current&&!untried||others));if(expand)$("errorBar").open=true;
}
export async function refreshHistory(){
  recentErrors=await loadErrors();$("errorHistory").replaceChildren();
  for(const j of state.jobErrors){let li=el("li"),b=el("button",(j.sku||"Product")+" · "+j.error,"error-link");b.type="button";b.onclick=()=>openJob(j.id);li.append(b,el("small","Unresolved job error"));$("errorHistory").append(li)}
  for(const event of recentErrors){let li=el("li");li.append(el("div",event.message),el("small",new Date(event.time).toLocaleString()+" · "+event.section+(event.sku?" · "+event.sku:"")));$("errorHistory").append(li)}
  if(!$("errorHistory").children.length)$("errorHistory").append(el("li","No recent errors.","none"));updateErrorBar()
}
$("clearErrors").onclick=async()=>{await clearErrorHistory();await refreshHistory()};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.eraRecentErrors)refreshHistory().catch(()=>{})});
refreshHistory().catch(()=>{});
// Every error message is kept in the history and opens the error center.
window.addEventListener("era-problem",e=>{
  const section=currentPage(),sku=section==="review"?state.job?.product?.sku:section==="new"?$("create").elements.sku.value:"";
  recordError(e.detail,section,sku).then(refreshHistory).catch(()=>{});updateErrorBar(true);
});
