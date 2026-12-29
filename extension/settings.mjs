// Settings page and setup checklist.
import {shippingText} from "./description.mjs";
import {MODELS,activeModel} from "./ai.mjs";
import {categoryNames} from "./categories.mjs";
import {loadGeminiKey,saveGeminiKey} from "./keys.mjs";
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
  await chrome.storage.local.set(next);await saveGeminiKey(key,$("keyRemember").checked);Object.assign(state,next,{key});
  showMode();showSetup();notice("Settings saved."+(state.mode==="mock"?" Demo mode is on: you get sample text.":""));
}catch(e){notice(e.message,true)}};
// Entering a key means the seller wants Gemini. Demo mode can still be chosen under Advanced afterwards.
$("key").addEventListener("input",()=>{if($("key").value.trim())$("mode").value="gemini"});
// Removing the tick deletes the stored copy at once, without Save settings.
$("keyRemember").onchange=()=>saveGeminiKey(state.key,$("keyRemember").checked).catch(e=>notice(e.message,true));
// Shown or hidden at once. The tools and the notes keep working either way.
const showManual=on=>{$("manualTools").checked=!!on;document.body.classList.toggle("manual",!!on)};
$("manualTools").onchange=()=>{const on=$("manualTools").checked;showManual(on);chrome.storage.local.set({manualTools:on}).catch(e=>notice(e.message,true))};
chrome.storage.local.get("manualTools").then(s=>showManual(s.manualTools));
// New listing says when no real text can be written, and what is missing.
function showMode(){
  const demo=state.mode==="mock",[text,label]=demo?["Demo mode: you get sample text, not a real listing. Add your Gemini key to get real text.","Add Gemini key"]:!state.key?["Your Gemini key is missing, so no text can be written.","Enter Gemini key"]:!state.consent?["Gemini may not read your product details and photos yet.","Allow it in Settings"]:[];
  $("modeNote").hidden=!text;if(!text)return;
  $("modeText").textContent=text;$("modeOpen").textContent=label;$("modeOpen").onclick=()=>{page("settings");goTo($(demo||!state.key?"key":"consent"))};
}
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
  return [["Connect your server",!!s,"backendKey"],["Authorize your Etsy shop",!!s?.connected,"connectEtsy"],["Add the Gemini key and allow sending product data",state.mode==="gemini"&&!!state.key&&!!state.consent,"key"],
    ["Choose shipping and processing profiles, who made it and when",["shipping_profile_id","readiness_state_id","who_made","when_made"].every(k=>d[k]),"etsyDefaultShipping"],["Choose a return policy",!!d.return_policy_id,"etsyDefaultReturn"],
    ["Match your categories ("+mapped+" of "+categoryNames.length+")",mapped>0,"map"+(categoryNames.find(name=>!d.mapping?.[name])||categoryNames[0])]];
}
export function showSetup(){
  if(!state.settingsReady)return;
  const steps=setupSteps(),done=steps.filter(x=>x[1]).length,next=steps.find(x=>!x[1]);
  $("setupCount").textContent=done+" of "+steps.length;$("setupCount").className="pill "+(next?"warn":"good");
  $("setupSteps").replaceChildren(...steps.map(([text,finished,field])=>{const li=el("li"),b=el("button",(finished?"✓ ":"○ ")+text,finished?"done":"");b.type="button";b.setAttribute("aria-label",(finished?"Done: ":"To do: ")+text);b.onclick=()=>goTo($(field));li.append(b);return li}));
  // Chrome was closed after a finished setup: only the keys are missing, not the setup.
  const server=!state.backendKey,ai=state.mode==="gemini"&&!state.key,keys=!!state.etsyDefaults.shipping_profile_id&&(server||ai);
  $("setupCard").hidden=!next;$("setupTitle").textContent=keys?"Enter your keys to continue":"Setup: "+done+" of "+steps.length+" done";
  $("setupNext").textContent=keys?"Chrome forgets them when it closes, unless you tick Remember on this computer.":next?"Next: "+next[0]:"";
  $("openSetup").textContent=keys?"Server key":"Open";$("openSetup").hidden=keys&&!server;$("openAiKey").hidden=!(keys&&ai);
}
$("openSetup").onclick=()=>{const next=state.backendKey?setupSteps().find(x=>!x[1])?.[2]:"backendKey";page("settings");goTo($(next))};
$("openAiKey").onclick=()=>{page("settings");goTo($("key"))};
// Settings opens with the group that still needs something.
export function openNextStep(){
  showSetup();const next=setupSteps().find(x=>!x[1]);
  if(next&&!document.querySelector("#settings .card[open]"))$(next[2]).closest(".card").open=true;
}
$("clearKey").onclick=async()=>{await saveGeminiKey("",false);state.key="";$("key").value="";$("keyRemember").checked=false;showMode();showSetup();notice("Gemini key forgotten.")};
chrome.storage.local.get(["mode","model","photoDetail","consent","saleDefaults","usualSizes"]).then(async s=>{Object.assign(state,s);const saved=await loadGeminiKey();state.key=saved.key;$("keyRemember").checked=saved.remembered;showSettings();newBuilder.load($("create").elements.category.value,newBuilder.value());await restoreForm();refresh()}).catch(e=>notice(e.message,true));
