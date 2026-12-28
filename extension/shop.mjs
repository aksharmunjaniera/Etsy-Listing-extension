// Connection to the backend and Etsy, names for Etsy IDs and shop defaults.
import {categoryLabel,categoryNames} from "./categories.mjs";
import {backendUrl,localApi,whenMadeOptions} from "./etsy.mjs";
import {choices,operatorNames,policyNames,profileNames,sectionNames,suggestMatch,taxonomyLeaves} from "./etsynames.mjs";
import {kinds} from "./logic.mjs";
import {$,el,notice,state} from "./ui.mjs";
import {syncDrafts} from "./home.mjs";
import {showSetup} from "./settings.mjs";
import {renderJob} from "./drafts.mjs";
for(const id of ["liveWhen","etsyDefaultWhen"])for(const [value,label] of whenMadeOptions)$(id).append(new Option(label,value));
// ID fields show names once they are known; without names the ID box stays usable.
const nameFields=[["newTaxonomy","taxonomy",()=>$("create").elements.category.value],["liveTaxonomy","taxonomy",()=>state.job?.product?.category],["liveShipping","shipping"],["etsyDefaultShipping","shipping"],["liveProcessing","processing"],["etsyDefaultProcessing","processing"],["liveReturn","returns"],["etsyDefaultReturn","returns"],["liveManufacturer","operators"],["etsyDefaultManufacturer","operators"],["liveResponsible","operators"],["etsyDefaultResponsible","operators"],["liveSection","sections"],...categoryNames.flatMap(name=>[["map"+name,"taxonomy",()=>name],["section"+name,"sections"]])];
$("categoryMap").replaceChildren(...categoryNames.map(name=>{
  const row=el("div",null,"map-row");row.append(el("strong",categoryLabel(name)));
  for(const [prefix,label] of [["map","Etsy category"],["section","Shop section"]]){const box=el("label",label),input=el("input");input.id=prefix+name;input.type="number";input.min="1";box.append(input);row.append(box)}
  return row;
}));
export function syncNames(){
  for(const [id,kind,category] of nameFields){
    const input=$(id),list=state.names[kind]||[];let select=$(id+"Name");
    if(!select){
      if(!list.length)continue;
      select=el("select");select.id=id+"Name";select.setAttribute("aria-label",(id.startsWith("map")||id.startsWith("section")?categoryLabel(id.replace(/^(map|section)/,""))+": ":"")+(input.parentElement.textContent.trim()||kind));
      select.onchange=()=>{input.value=select.value;input.dispatchEvent(new Event("input",{bubbles:true}));syncNames()};input.after(select);
    }
    const group=category?.()||"",mapped=id==="newTaxonomy"?list.find(x=>x[0]===defaultsFor(group).taxonomy_id)?.[1]:"";
    const blank=id==="newTaxonomy"?"Saved category mapping"+(mapped?": "+mapped:" (none yet)"):kind==="sections"?"No section":kind==="operators"?"Not set":"Select";
    const signature=[input.value,group,blank,list.length,state.names.version].join("|");
    if(select.dataset.signature!==signature){
      select.dataset.signature=signature;select.replaceChildren(new Option(blank,""),...choices(list,input.value,group,kind).map(([value,label])=>new Option(label,value)));
      select.value=input.value;
    }
    input.hidden=!!list.length;select.hidden=!list.length;
  }
  // A backend that was not updated yet cannot send these fields to Etsy.
  for(const id of ["etsyDefaultEu","liveEu"])$(id).hidden=!state.names.operators;
}
const nameLists={shipping:["/shipping",r=>profileNames(r,"shipping")],processing:["/processing",r=>profileNames(r,"processing")],taxonomy:["/taxonomy",r=>taxonomyLeaves(r)],returns:["/return-policies",policyNames],sections:["/sections",sectionNames],operators:["/economic-operators",operatorNames]};
async function loadNames(kinds){
  const next={...state.names};
  for(const kind of kinds){
    const [path,read]=nameLists[kind];
    try{next[kind]=read((await api(path)).results||[])}
    // A backend that was not updated yet does not know these lists. EU product safety is optional and never stops the others.
    catch(e){if(kind==="operators")continue;if(e.status!==404||!["returns","sections"].includes(kind))throw e}
  }
  next.shop=state.etsyStatus?.shop?.shop_id||"";next.version=Date.now();state.names=next;
  await chrome.storage.local.set({etsyNames:next});syncNames();
}
// Cached names belong to one shop.
async function loadMissingNames(status){
  const shop=String(status.shop?.shop_id||"");
  if(String(state.names.shop||"")!==shop)state.names={};
  const missing=["shipping","processing","taxonomy"].filter(k=>!state.names[k]?.length).concat(["returns","sections","operators"].filter(k=>!state.names[k]));
  if(missing.length)await loadNames(missing);
}
const namesReady=chrome.storage.local.get("etsyNames").then(s=>{state.names=s.etsyNames||{};syncNames()});

// Official Etsy connection; app credentials never enter the extension.
export const api=(path,body)=>localApi(state.backendKey,path,body,state.backendOrigin);
export const etsyFields={taxonomy_id:"liveTaxonomy",shipping_profile_id:"liveShipping",readiness_state_id:"liveProcessing",return_policy_id:"liveReturn",shop_section_id:"liveSection",who_made:"liveWho",when_made:"liveWhen",gpsr_manufacturer:"liveManufacturer",gpsr_responsible:"liveResponsible",gpsr_safety_warnings:"liveSafety"};
export const defaultFields={shipping_profile_id:"etsyDefaultShipping",readiness_state_id:"etsyDefaultProcessing",return_policy_id:"etsyDefaultReturn",who_made:"etsyDefaultWho",when_made:"etsyDefaultWhen",gpsr_manufacturer:"etsyDefaultManufacturer",gpsr_responsible:"etsyDefaultResponsible",gpsr_safety_warnings:"etsyDefaultSafety"};
export function defaultsFor(category){const d=state.etsyDefaults,shared=Object.fromEntries(Object.keys(defaultFields).map(k=>[k,d[k]||""]));return {...shared,taxonomy_id:d.mapping?.[category]||"",shop_section_id:d.sections?.[category]||"",confirm:false}}
export function readEtsyReview(){return {...Object.fromEntries(Object.entries(etsyFields).map(([key,id])=>[key,$(id).value.trim()])),confirm:$("liveReviewConfirm").checked}}
function connectionText(s){const shop=s.shop||{};return s.connected?"Connected: "+(shop.shop_name||"shop "+shop.shop_id)+(shop.currency_code?" ("+shop.currency_code+")":""):s.configured?"Backend connected. Authorize Etsy shop.":"Backend connected. Configure app credentials first."}
export async function actualStatus(){if(!state.backendKey)throw Error("Connect backend in Settings.");let s=await api("/status");state.etsyStatus=s;showSetup();if(s.connected&&String(state.names.shop||"")!==String(s.shop?.shop_id||""))await loadMissingNames(s).catch(()=>{});$("etsyConnection").textContent=connectionText(s);if(!s.connected)throw Error("Authorize your Etsy shop in Settings.");return s}
$("oauthRedirect").value=chrome.identity.getRedirectURL("etsy");
function connectedStatus(s){state.etsyStatus=s;showSetup();if(s.connected)loadMissingNames(s).catch(()=>{});$("etsyConnection").textContent=connectionText(s);$("cloudStatus").textContent=s.cloud?"Railway connected · "+s.storage:"Local backend · cloud backup unavailable.";return s}
$("backendConnect").onclick=async()=>{try{
 const origin=backendUrl($("backendUrl").value),key=$("backendKey").value.trim();if(!key)throw Error("Enter your backend access key.");
 if(origin.startsWith("https:")){if(!await chrome.permissions.request({origins:[origin+"/*"]}))throw Error("Railway host permission is required.")}
 let s=await localApi(key,"/status",undefined,origin);state.backendKey=key;state.backendOrigin=origin;await chrome.storage.local.set({backendOrigin:origin});await chrome.storage.session.set({backendKey:key,backendKeyOrigin:origin});connectedStatus(s);
}catch(e){notice(e.message,true)}};
$("connectEtsy").onclick=async()=>{if($("connectEtsy").disabled)return;$("connectEtsy").disabled=true;$("connectEtsy").textContent="Authorizing…";try{if(!state.backendKey)throw Error("Connect backend first.");let {url}=await api("/oauth/begin",{redirect:$("oauthRedirect").value});let result=await chrome.identity.launchWebAuthFlow({url,interactive:true});if(!result)throw Error("Etsy authorization cancelled.");await api("/oauth/finish",{url:result});await loadMissingNames(await actualStatus());notice("Etsy authorized.")}catch(e){notice(e.message,true)}finally{$("connectEtsy").disabled=false;$("connectEtsy").textContent="Authorize Etsy shop"}};
export function loadDefaults(){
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
$("loadLists").onclick=async()=>{try{await actualStatus();await loadNames(["shipping","processing","returns","sections","taxonomy","operators"]);notice(state.names.returns?"Lists loaded from Etsy.":"Profiles loaded. Update the backend to load return policies and shop sections.")}catch(e){notice(e.message,true)}};
$("loadHistory").onclick=async()=>{try{let jobs=await api("/drafts");$("etsyHistory").replaceChildren();for(let j of jobs){let box=el("div");box.append(el("strong",j.sku));let status=el("div");renderJob(j,status);box.append(status);$("etsyHistory").append(box)}if(!jobs.length)$("etsyHistory").textContent="No actual draft jobs."}catch(e){notice(e.message,true)}};
chrome.storage.local.get("etsyDefaults").then(s=>{state.etsyDefaults=s.etsyDefaults||{mapping:{}};loadDefaults()});
(async()=>{await namesReady;let saved=await chrome.storage.local.get("backendOrigin"),session=await chrome.storage.session.get(["backendKey","backendKeyOrigin"]);state.backendOrigin=backendUrl(saved.backendOrigin);$("backendUrl").value=state.backendOrigin;if((session.backendKeyOrigin||"http://127.0.0.1:8765")===state.backendOrigin){state.backendKey=session.backendKey||"";$("backendKey").value=state.backendKey;if(state.backendKey)try{connectedStatus(await api("/status"));syncDrafts()}catch{}}state.settingsReady=true;showSetup()})().catch(e=>notice(e.message,true));
