// New listing: the form, templates and suggestions from photos.
import * as db from "./store.mjs";
import {suggestDetails} from "./ai.mjs";
import {createBuilder} from "./builder.mjs";
import {categoryInfo,categoryLabel,categoryNames} from "./categories.mjs";
import {buildJob} from "./jobs.mjs";
import {validateProduct} from "./logic.mjs";
import {buildPreset,defaultTemplate,presetChoices,toggleDefault} from "./presets.mjs";
import {draftMediaOrder} from "./template.mjs";
import {hasChoices} from "./variants.mjs";
import {$,el,notice,state} from "./ui.mjs";
import {updateErrorBar} from "./errorbar.mjs";
import {page} from "./pages.mjs";
import {photoList} from "./media.mjs";
import {generateNow} from "./generate.mjs";
import {aiProblem} from "./queue.mjs";
import {onFormInput} from "./review.mjs";
import {defaultsFor} from "./shop.mjs";
for(const name of categoryNames)$("create").elements.category.append(new Option(categoryLabel(name),name));
function factsHint(){$("create").elements.facts.placeholder="Verified details: "+categoryInfo($("create").elements.category.value).facts+"."}
$("create").addEventListener("reset",()=>setTimeout(factsHint));factsHint();
$("create").onsubmit=async e=>{
  e.preventDefault();state.tried=true;if(state.busy&&!state.queue){notice("Wait until the current generation finishes. Your form stays filled in.",true);return}
  try{
    const {salePrice,saleQuantity,saleProduction,saleShipping,dimensions,variants,rowsShared,...productFields}=Object.fromEntries(new FormData(e.target));
    const product={...productFields,images:$("autoMediaOrder").checked?draftMediaOrder(state.images):state.images,video:state.video||null,sku:e.target.elements.sku.value.trim()},choices=newBuilder.value();
    validateProduct(product);if(aiProblem())throw Error(aiProblem());
    const job=buildJob({product,sale:{price:salePrice,quantity:saleQuantity,production:saleProduction,shipping:saleShipping},saleDefaults:state.saleDefaults,choices,rows:{dimensions,variants,shared:rowsShared},defaults:defaultsFor(product.category),etsy:state.preset?.etsy,taxonomy:$("newTaxonomy").value});
    if(hasChoices(choices))rememberSizes(product.category,choices.sizes);
    await db.add(job);emptyForm();await generateNow(job);
  }catch(err){notice(err.name==="ConstraintError"?"This SKU already exists. Open it from Overview.":err.message,true)}
};
$("create").addEventListener("input",e=>{if(!["sku","category"].includes(e.target.name)&&!["templateSelect","templateName"].includes(e.target.id))state.typed=true;formChanged();onFormInput()});
// Templates and duplication share one preset shape; see presets.mjs.
export function renderTemplates(selected=""){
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
export function fillCreate(preset,source,auto=false){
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
export function applyDefault(){
  const category=$("create").elements.category.value,t=!state.typed&&!state.preset&&defaultTemplate(state.templates,category);
  if(t)fillCreate(t.preset,"your default template for "+category+", \""+t.name+"\"",true);
}

// The one unfinished New listing form is kept while typing and restored when the panel opens again.
export const newBuilder=createBuilder($("newBuilder"),{usualSizes:usualFor,changed:()=>{state.typed=true;formChanged();updateErrorBar()}});
export function usualFor(category){return state.usualSizes[category]||[]}
export function rememberSizes(category,sizes){if(!sizes.length)return;state.usualSizes={...state.usualSizes,[category]:sizes};chrome.storage.local.set({usualSizes:state.usualSizes}).catch(()=>{})}
let formTimer=0,formMedia=false,formSaving=Promise.resolve();
function formFilled(){
  const f=$("create").elements;
  return !!(f.sku.value.trim()||state.images.length||state.video||(state.typed||state.preset&&!state.auto)&&(["name","facts","materials"].some(n=>f[n].value.trim())||hasChoices(newBuilder.value())));
}
export function formChanged(media=false){formMedia||=media;clearTimeout(formTimer);formTimer=setTimeout(saveForm,600)}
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
export function replaceForm(){if(formFilled()&&!confirm("Replace the unfinished listing "+formName()+"?"))return false;emptyForm();return true}
export async function restoreForm(){
  const saved=await db.loadForm();if(!saved||formFilled())return;
  const form=$("create");form.reset();
  for(const [name,value] of Object.entries(saved.values)){const field=form.elements[name];if(field?.type==="checkbox")field.checked=true;else if(field)field.value=value}
  $("newTaxonomy").value=saved.taxonomy||"";$("autoMediaOrder").checked=saved.autoOrder;newBuilder.load(form.elements.category.value,saved.choices);
  $("newBuilderBox").open=hasChoices(saved.choices);$("newRows").open=!!saved.values.variants;
  Object.assign(state,{images:saved.images,video:saved.video,preset:saved.preset,typed:saved.typed,auto:saved.auto});
  photoList(state.images,$("photoList"),true);$("newVideoName").textContent=state.video?.name||"";factsHint();
  $("presetNote").textContent="Unfinished listing from "+new Date(saved.saved).toLocaleString()+". Continue where you stopped.";$("presetBox").hidden=false;updateErrorBar();
}
export function showUnfinished(){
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
export async function storeTemplate(name,preset){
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
