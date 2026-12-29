// Settings page and setup checklist.
import {shippingText} from "./description.mjs";
import {MODELS,activeModel} from "./ai.mjs";
import {categoryNames} from "./categories.mjs";
import {$,el,notice,state} from "./ui.mjs";
import {goTo} from "./errorbar.mjs";
import {page} from "./pages.mjs";
import {refresh} from "./home.mjs";
import {newBuilder,restoreForm} from "./newlisting.mjs";
import {defaultFields} from "./shop.mjs";
// One save for every group. Nothing is stored when a value is wrong.
const saleFields={price:"defaultPrice",quantity:"defaultQuantity",production:"defaultProduction",shipping:"defaultShipping",shippingLines:"descriptionShipping"};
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
export function showSettings(){
  const model=activeModel(state.model),listed=MODELS.some(m=>m.id===model);
  $("modelChoice").value=listed?model:"";$("model").value=listed?"":model;$("modelChoice").onchange();$("photoDetail").value=state.photoDetail;
  $("mode").value=state.mode;$("key").value=state.key;$("consent").checked=!!state.consent;showMode();
  for(const [k,id] of Object.entries(saleFields))$(id).value=k==="shippingLines"?shippingText(state.saleDefaults[k]):state.saleDefaults[k]||"";
}
// Setup checklist: [text, finished, group, field]
function setupSteps(){
  const d=state.etsyDefaults,s=state.etsyStatus,mapped=categoryNames.filter(name=>d.mapping?.[name]).length;
  return [["Connect the backend",!!s,"backendKey"],["Authorize your Etsy shop",!!s?.connected,"connectEtsy"],["Add the Gemini key and allow sending product data",state.mode==="gemini"&&!!state.key&&!!state.consent,"key"],
    ["Choose shipping and processing profiles, who made it and when",["shipping_profile_id","readiness_state_id","who_made","when_made"].every(k=>d[k]),"etsyDefaultShipping"],["Choose a return policy",!!d.return_policy_id,"etsyDefaultReturn"],
    ["Match your categories ("+mapped+" of "+categoryNames.length+")",mapped>0,"map"+(categoryNames.find(name=>!d.mapping?.[name])||categoryNames[0])]];
}
export function showSetup(){
  if(!state.settingsReady)return;
  const steps=setupSteps(),done=steps.filter(x=>x[1]).length,next=steps.find(x=>!x[1]);
  $("setupCount").textContent=done+" of "+steps.length;$("setupCount").className="pill "+(next?"warn":"good");
  $("setupSteps").replaceChildren(...steps.map(([text,finished,field])=>{const li=el("li"),b=el("button",(finished?"✓ ":"○ ")+text,finished?"done":"");b.type="button";b.setAttribute("aria-label",(finished?"Done: ":"To do: ")+text);b.onclick=()=>goTo($(field));li.append(b);return li}));
  $("setupCard").hidden=!next;$("setupTitle").textContent="Setup: "+done+" of "+steps.length+" done";$("setupNext").textContent=next?"Next: "+next[0]:"";
}
$("openSetup").onclick=()=>{page("settings");const next=setupSteps().find(x=>!x[1]);if(next)goTo($(next[2]))};
// Settings opens with the group that still needs something.
export function openNextStep(){
  showSetup();const next=setupSteps().find(x=>!x[1]);
  if(next&&!document.querySelector("#settings .card[open]"))$(next[2]).closest(".card").open=true;
}
$("clearKey").onclick=async()=>{await chrome.storage.session.remove("geminiKey");state.key="";$("key").value="";showSetup();notice("Gemini key forgotten.")};
chrome.storage.local.get(["mode","model","photoDetail","consent","saleDefaults","usualSizes"]).then(async s=>{Object.assign(state,s);let k=await chrome.storage.session.get("geminiKey");state.key=k.geminiKey||"";showSettings();newBuilder.load($("create").elements.category.value,newBuilder.value());await restoreForm();refresh()}).catch(e=>notice(e.message,true));
