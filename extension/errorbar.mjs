// "Things to fix": what is missing on the current page. Recent problems are listed in Settings under Help.
import {clearErrorHistory,loadErrors,recordError} from "./errors.mjs";
import {categoryConflict,sourceConflicts} from "./etsy.mjs";
import {draftIssues,localSimulationDetails,productIssues} from "./logic.mjs";
import {count,explain} from "./messages.mjs";
import {$,currentPage,el,notice,showProblem,state} from "./ui.mjs";
import {page} from "./pages.mjs";
import {reviewValues,showTodo,sourceChanged,sourceFields} from "./reviewstate.mjs";
import {openJob} from "./review.mjs";
import {syncNames} from "./shop.mjs";
import {retryEligible} from "./drafts.mjs";
const pageNames={home:"Products",new:"New listing",review:"Review",bulk:"Bulk",listings:"Update",settings:"Settings",generation:"Writing",simulator:"Local test"};
export function fieldTarget(field,section){
  return section==="new"?($("create").elements.namedItem(field)||$(field)):field==="photos"?$("reviewPhotos"):field==="tags"?$("tagInput"):$(sourceFields[field])||$(field)||$("sourceFacts");
}
// Opens every closed part around a field and goes to it.
export function goTo(target){
  if(!target)return;
  if(target.hidden&&$(target.id+"Name"))target=$(target.id+"Name");
  for(let d=target.closest("details");d;d=d.parentElement.closest("details"))d.open=true;
  target.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"center"});target.focus?.({preventScroll:true});
}
// Fields that are missing or wrong: names the first one and goes to it. Any other failure is shown as it is.
export function showFailure(error){
  if(!error.issues){notice(error.message,true);return}
  const [first]=error.issues,n=error.issues.length;updateErrorBar();goTo(fieldTarget(first.field,currentPage()));
  notice((n>1?n+" things to fix. First: ":"")+first.message,true,false);
}
// Buttons in error messages lead to the place that solves the problem.
window.addEventListener("era-go",e=>{page(e.detail.page);goTo($(e.detail.field))});
export function updateErrorBar(){
  syncNames();const section=currentPage(),sent=section==="review"&&!!state.job?.etsyJob&&!retryEligible(state.job.etsyJob);let issues=[];
  document.querySelectorAll("[aria-invalid=true]").forEach(n=>n.removeAttribute("aria-invalid"));
  // A form that was never submitted is not wrong yet.
  if(section==="new"&&state.tried){
    const f=Object.fromEntries(new FormData($("create")));issues=productIssues({...f,images:state.images});
    if(state.mode==="gemini"&&!state.key)issues.push({field:"settings",message:"Enter your Gemini key in Settings."});
    if(state.mode==="gemini"&&!state.consent)issues.push({field:"settings",message:"Allow sending product data to Gemini in Settings."});
  }
  if(section==="review"&&state.job?.result){
    const {r,details}=reviewValues(),product={...state.job.product,materials:$("editProductMaterials").value};let test=localSimulationDetails(details);issues=draftIssues(product,r,test.details);if(sourceChanged(product))issues.push({field:"facts",message:"You changed the product details. Click Save details and write new text."});const conflict=sent?null:categoryConflict(state.job.product,r);
    $("categoryNotice").hidden=!conflict;if(conflict){$("categoryText").textContent=conflict.message+" Confirm the category, or correct it under Product details and new text.";issues.push({field:"acceptCategory",message:conflict.message})}
    issues.push(...sourceConflicts(state.job.product,r).map(message=>({field:"sourceFacts",message})));$("fixtureNotice").hidden=!test.demoFields.length;$("fixtureNotice").textContent=test.demoFields.length?"The local test uses sample values for: "+test.demoFields.join(", ")+". Your listing keeps these fields empty.":"";
  }
  if(section==="review"){state.reviewIssues=issues;showTodo()}
  // A listing that is already in Etsy cannot be corrected here.
  if(sent)issues=[];
  $("validationErrors").replaceChildren(...issues.map(i=>{
    const li=el("li"),b=el("button",i.message,"error-link"),target=fieldTarget(i.field,section);b.type="button";
    if(target&&/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))target.setAttribute("aria-invalid","true");
    b.onclick=()=>{if(i.field==="settings"){page("settings");goTo($("key"))}else goTo(target)};li.append(b);return li;
  }));
  const failed=section==="home"?state.jobErrors:[];
  for(const j of failed){const li=el("li"),b=el("button",(j.sku||"Product")+": "+explain(j.error).text,"error-link");b.type="button";b.onclick=()=>openJob(j.id);li.append(b);$("validationErrors").append(li)}
  for(const [id,field,where] of [["newMaterialsError","materials","new"],["reviewMaterialsError","materials","review"],["titleError","title","review"],["tagsError","tags","review"]]){
    const text=section===where?issues.filter(i=>i.field===field).slice(0,3).map(i=>i.message).join(" "):"";$(id).textContent=text;$(id).hidden=!text;
  }
  const n=issues.length||failed.length;
  $("errorBar").hidden=!n;$("errorBar").classList.toggle("has-errors",!!n);
  $("errorTitle").textContent=failed.length?count(n,"product needs","products need")+" attention":count(n,"thing")+" to fix";
}
export async function refreshHistory(){
  const recent=await loadErrors();
  $("errorHistory").replaceChildren(...recent.map(event=>{
    const li=el("li"),text=el("div");showProblem(text,event.message);
    li.append(text,el("small",[new Date(event.time).toLocaleString(),pageNames[event.section]||event.section,event.sku].filter(Boolean).join(" · ")));return li;
  }));
  if(!recent.length)$("errorHistory").append(el("li","No recent problems.","none"));
  $("clearErrors").disabled=!recent.length;updateErrorBar();
}
$("clearErrors").onclick=async()=>{await clearErrorHistory();await refreshHistory()};
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.eraRecentErrors)refreshHistory().catch(()=>{})});
refreshHistory().catch(()=>{});
// Every error message is kept in the history.
window.addEventListener("era-problem",e=>{
  const section=currentPage(),sku=section==="review"?state.job?.product?.sku:section==="new"?$("create").elements.sku.value:"";
  recordError(e.detail,section,sku).then(refreshHistory).catch(()=>{});updateErrorBar();
});
