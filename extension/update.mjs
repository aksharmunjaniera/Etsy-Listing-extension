// Update page: writes new descriptions for existing listings and sends the approved ones to Etsy.
import * as db from "./store.mjs";
import {generatePart} from "./ai.mjs";
import {categoryLabel,categoryNames} from "./categories.mjs";
import {addedStandards,categoryOf,conflictsOf,listingStates,matches,needsText,productFrom,reuse,sameText,stateLabel} from "./listings.mjs";
import {explain} from "./messages.mjs";
import {$,currentPage,el,notice,state} from "./ui.mjs";
import {aiSettings} from "./generate.mjs";
import {aiProblem} from "./queue.mjs";
import {page} from "./pages.mjs";
import {actualStatus,api} from "./shop.mjs";
// rows: listings as loaded. texts: new text per listing ID with status ready, error (not written), failed (not sent) or updated.
let shop="",rows=[],loaded={},facts=new Map(),shown=50,running="",stopping=false;
const texts=new Map(),picked=new Set(),open=new Set(),PAGE=50;
const views=[["all","All"],["old","Old format"],["review","To review"],["approved","Approved"],["failed","Failed"],["updated","Updated"]];
$("listState").append(...listingStates.map(([id,name])=>new Option(name,id)),new Option("All statuses","all"));
$("listShow").append(...views.map(([id,name])=>new Option(name,id)));
const shipping=()=>state.saleDefaults.shippingLines;
const categoryFor=row=>texts.get(row.id)?.category||facts.get(row.id)?.category||categoryOf(row,state.names.taxonomy,state.etsyDefaults.mapping);
const isOld=row=>needsText(row,categoryFor(row),shipping());
const plural=(n,word)=>n+" "+word+(n===1?"":"s");
function viewsOf(row){
  const t=texts.get(row.id);
  return {all:true,old:isOld(row)&&(!t||t.status==="error"),review:t?.status==="ready"&&!t.approved,approved:!!t?.approved,failed:["error","failed"].includes(t?.status),updated:t?.status==="updated"};
}
function label(row){
  const t=texts.get(row.id);
  if(!t)return isOld(row)?["Old format",""]:["Standard format","good"];
  return {ready:t.approved?["Approved","good"]:["To review","warn"],error:["Not written","bad"],failed:["Update failed","bad"],updated:["Updated","good"]}[t.status];
}
const visible=()=>rows.filter(r=>matches(r,$("listSearch").value)&&viewsOf(r)[$("listShow").value]);
// Selected listings that have no new text yet and are not in the standard format.
const toWrite=()=>rows.filter(r=>picked.has(r.id)&&(texts.get(r.id)?.status==="error"||!texts.has(r.id)&&isOld(r)));
const toApply=()=>rows.filter(r=>texts.get(r.id)?.approved);
async function keep(t){texts.set(t.id,t);await db.saveText(shop,t)}
async function forget(id){texts.delete(id);await db.removeText(shop,id)}
const keepRows=()=>db.saveListings(shop,{rows,loaded});
const button=(text,cls,run)=>{const b=el("button",text,cls);b.type="button";b.onclick=()=>Promise.resolve(run(b)).catch(e=>notice(e.message,true));return b};
function rowNode(row){
  const box=el("div",null,"job list-row"),line=el("div",null,"list-line"),tick=el("input"),left=el("div",null,"job-left"),t=texts.get(row.id),[text,cls]=label(row);box.dataset.id=row.id;
  tick.type="checkbox";tick.checked=picked.has(row.id);tick.setAttribute("aria-label","Select "+row.title);tick.onchange=()=>{tick.checked?picked.add(row.id):picked.delete(row.id);showBar()};
  left.append(el("strong",row.title),el("small",[row.skus.length?row.skus[0]+(row.skus.length>1?" + "+plural(row.skus.length-1,"SKU"):""):"No SKU",stateLabel(row.state),categoryLabel(categoryFor(row))].join(" · ")),el("span",text,"pill "+cls));
  if(t?.error)left.append(el("small",explain(t.error).text,"field-error"));
  line.append(tick,left,button(open.has(row.id)?"Close":t?.text?"Compare":"View","secondary small",()=>{open.has(row.id)?open.delete(row.id):open.add(row.id);draw(row.id)}));
  box.append(line);if(open.has(row.id))box.append(compare(row,t));
  return box;
}
function compare(row,t){
  const box=el("div",null,"compare"),grid=el("div",null,"compare-texts"),done=t?.status==="updated",decide=()=>texts.get(row.id).approved?button("Take back approval","secondary",()=>approve([row],false)):button("Approve","primary",()=>approve([row],true,true)),old=el("div"),fresh=el("label",done?"New description (in Etsy)":"New description"),actions=el("div",null,"actions"),busy=!!running;
  old.append(el("strong",done?"Original description":"Now in Etsy"),el("div",t?t.before:row.description,"compare-old"));grid.append(old);
  const category=el("label","Product category"),select=el("select");select.append(...categoryNames.map(n=>new Option(categoryLabel(n),n)));select.value=categoryFor(row);select.disabled=busy||done;category.append(select);
  if(t?.text){
    const area=el("textarea");area.value=t.text;area.readOnly=done||busy;area.maxLength=12000;let timer;
    // Every edit needs a new approval. The stored copy follows a moment later, always with the newest state.
    area.oninput=()=>{
      const now=texts.get(row.id),known=now.status==="ready"&&!now.approved;Object.assign(now,{text:area.value,approved:false,status:"ready",error:""});
      if(!known){const [text,cls]=label(row),pill=box.parentElement.querySelector(".pill");pill.textContent=text;pill.className="pill "+cls;actions.firstChild.replaceWith(decide());showBar()}
      clearTimeout(timer);timer=setTimeout(()=>{const last=texts.get(row.id);if(last)keep(last).catch(e=>notice(e.message,true))},400);
    };
    fresh.append(area);grid.append(fresh);
    box.append(el("p","For a side by side view, open the full workspace with ↗ at the top.","hint compare-hint"));
  }
  box.append(grid);
  const notes=t?.text&&!done?[...t.notes,...conflictsOf(row,t.text)]:[];if(notes.length)box.append(el("p",notes.join("\n"),"notes"));if(t?.note)box.append(el("p",t.note,"notes"));
  if(!done)box.append(category);
  if(t?.text&&!done)actions.append(decide());
  if(!done)actions.append(button(t?.text?"Write again":"Write new description","secondary",()=>writeOne(row,select.value)));
  if(t&&!done)actions.append(button("Discard new text","secondary",async()=>{await forget(row.id);draw(row.id)}));
  if(done&&t.update)actions.append(button("Restore original","secondary",()=>restore(t.update,row.title)));
  if(/^https:\/\/www\.etsy\.com\//.test(row.url)){const a=el("a","Open in Etsy","link");a.href=row.url;a.target="_blank";a.rel="noopener noreferrer";actions.append(a)}
  for(const b of actions.querySelectorAll("button"))b.disabled=busy;
  box.append(actions);return box;
}
function draw(id){
  const node=[...$("listRows").children].find(n=>n.dataset.id===id),row=rows.find(r=>r.id===id);if(node&&row)node.replaceWith(rowNode(row));showBar();
}
function showRows(){
  const list=visible();$("listRows").replaceChildren(...list.slice(0,shown).map(rowNode));$("listMore").hidden=list.length<=shown;
  if(!list.length&&rows.length)$("listRows").append(el("p","No matching listings.","empty"));
  showBar();
}
function showBar(){
  const list=visible(),chosen=list.filter(r=>picked.has(r.id)).length,write=toWrite().length,apply=toApply(),retry=apply.filter(r=>texts.get(r.id).status==="failed").length,ready=rows.filter(r=>picked.has(r.id)&&viewsOf(r).review).length;
  $("listTools").hidden=!rows.length;$("listAction").hidden=!rows.length&&!running;$("listHistory").hidden=!shop;
  $("listAll").checked=!!chosen&&chosen===list.length;$("listAll").indeterminate=!!chosen&&chosen<list.length;$("listAllText").textContent="Select all "+list.length+(picked.size?" · "+picked.size+" selected":"");
  $("listApprove").hidden=!ready;$("listApprove").textContent="Approve "+ready+" selected";
  $("listWrite").textContent=write?"Write "+plural(write,"description"):"Write descriptions";$("listApply").textContent=!apply.length?"Update in Etsy":retry===apply.length?"Retry "+plural(retry,"failed update"):"Update "+plural(apply.length,"listing")+" in Etsy";
  $("listWrite").hidden=$("listApply").hidden=!!running;$("listStop").hidden=!running;$("listStop").disabled=stopping;
  $("listWrite").disabled=!write;$("listApply").disabled=!apply.length;$("listLoad").disabled=$("listApprove").disabled=!!running;
  const names=Object.keys(loaded);$("listInfo").textContent=names.length?plural(rows.length,"listing")+" loaded: "+names.map(s=>stateLabel(s)+" "+new Date(loaded[s]).toLocaleString([],{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})).join(", ")+". Load again to see changes made in Etsy.":"";
}
function progress(done,total,text){$("listProgress").hidden=false;$("listBar").max=total||1;$("listBar").value=done;$("listStatus").textContent=text}
// One long task at a time. A failure of one listing never stops the others, a cause that concerns all of them does.
async function task(name,work){
  if(running)throw Error("Wait until the current task is finished.");
  running=name;stopping=false;showRows();
  try{return await work()}finally{running="";stopping=false;showRows()}
}
async function each(list,verb,step){
  let good=0,bad=0,streak=0,reason="",n=0;
  for(const row of list){
    if(stopping)break;
    progress(n,list.length,verb+" "+(n+1)+" of "+list.length+(bad?" · "+bad+" failed":""));
    try{await step(row);good++;streak=0}
    catch(e){bad++;streak++;if(e.all||streak===3){reason=e.all?e.message:"Stopped after 3 failures in a row: "+e.message;n++;draw(row.id);break}}
    n++;draw(row.id);
  }
  progress(n,list.length,(good?good+" done":"Nothing done")+(bad?" · "+bad+" failed":"")+(n<list.length?" · "+(list.length-n)+" waiting":""));
  if(reason)notice(reason,true);
  return {good,bad};
}
$("listStop").onclick=()=>{stopping=true;showBar()};
// Loading
async function loadPages(states){
  for(const name of states){
    const found=new Map();
    for(let at=0;at!==null&&!stopping;){
      progress(found.size,0,"Loading "+stateLabel(name).toLowerCase()+" listings: "+found.size);$("listBar").removeAttribute("value");
      let part;try{part=await api("/listings/"+name+"/"+at)}catch(e){throw e.status===404?Error("Your server does not know this feature yet. Update the server first."):e}
      for(const r of part.results)found.set(r.id,r);at=part.next;
    }
    if(stopping)break;
    rows=[...rows.filter(r=>!found.has(r.id)&&r.state.replace("_","-")!==name),...found.values()].sort((a,b)=>b.updated-a.updated);loaded[name]=Date.now();
  }
  for(const row of rows){
    const t=texts.get(row.id);if(!t)continue;
    if(t.status==="updated"){if(!sameText(row.description,t.text))await forget(row.id)}
    else if(!t.text||sameText(row.description,t.text))await forget(row.id);
    else if(!sameText(row.description,t.before))await keep({...t,before:row.description,approved:false,status:"ready",error:"",notes:["The description was changed in Etsy after this text was written. Compare again.",...t.notes.filter(x=>!x.startsWith("The description was changed in Etsy"))]});
  }
  for(const id of picked)if(!rows.some(r=>r.id===id))picked.delete(id);
  await keepRows();
}
$("listLoad").onclick=()=>task("load",async()=>{
  await connected();facts=await db.draftFacts();const pick=$("listState").value;
  try{await loadPages(pick==="all"?listingStates.map(x=>x[0]):[pick])}finally{$("listProgress").hidden=true}
  if(!rows.length)notice("Etsy has no listings with this status.");
}).catch(e=>notice(e.message,true));
// From Review: shows one listing. Its group is loaded from Etsy only when the listing is not known here yet.
export function openListing(id){
  page("listings");
  return task("load",async()=>{
    const known=()=>rows.some(r=>r.id===id);
    try{await connected();for(const name of ["draft",...listingStates.map(x=>x[0]).filter(x=>x!=="draft")]){if(known()||stopping)break;await loadPages([name])}}
    finally{$("listProgress").hidden=true}
    if(!known())throw Error(stopping?"Loading was stopped.":"This listing was not found in your shop. It may have been deleted in Etsy.");
    $("listSearch").value=id;$("listShow").value="all";open.add(id);
  }).catch(e=>notice(e.message,true));
}
// Writing
async function connected(){
  await actualStatus();const id=String(state.etsyStatus.shop.shop_id);
  if(shop!==id)await openShop(id);
}
async function write(row,category){
  const saved=facts.get(row.id),{product,options}=productFrom(row,{category,saved}),format={shipping:shipping(),options},t=texts.get(row.id);
  let made=t?.text?null:reuse(row,product,format);
  if(!made){
    if(state.mode!=="gemini"||aiProblem())throw Object.assign(Error(aiProblem()||"Choose Gemini in Settings. Demo mode cannot write descriptions for real listings."),{all:true});
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
    try{const r=await generatePart("description",product,{},{...aiSettings({}),options},ctrl.signal);made={text:r.value,notes:r.notes}}
    catch(e){throw e.name==="AbortError"?Error("Gemini did not answer in time. Try again."):/HTTP (?:400|401|403|404|429)\b/.test(e.message)?Object.assign(e,{all:true}):e}
    finally{clearTimeout(timer)}
  }
  await keep({id:row.id,before:row.description,text:made.text,notes:[...made.notes,...addedStandards(row,made.text)],category,approved:false,status:"ready",error:"",at:Date.now()});
}
const tryWrite=(row,category)=>write(row,category).catch(async e=>{
  // An older text stays when a new one fails.
  const t=texts.get(row.id);if(!t?.text)await keep({id:row.id,before:row.description,text:"",notes:[],category,approved:false,status:"error",error:String(e.message).slice(0,400)});throw e;
});
async function writeOne(row,category){
  await task("write",()=>each([row],"Writing",r=>tryWrite(r,category).catch(e=>{throw Object.assign(e,{all:true})})));
}
$("listWrite").onclick=()=>task("write",async()=>{
  const list=toWrite(),{good}=await each(list,"Writing",row=>tryWrite(row,categoryFor(row)));
  if(good)notice(plural(good,"new description")+" to review. Nothing was sent to Etsy.");
}).catch(e=>notice(e.message,true));
// Approving
async function approve(list,yes,next=false){
  for(const row of list){const t=texts.get(row.id);if(yes&&!t.text.trim())throw Error("The new description is empty.");await keep({...t,approved:yes})}
  if(!next){showRows();return}
  open.delete(list[0].id);const all=visible(),following=rows.find(r=>viewsOf(r).review);
  if(following){open.add(following.id);if(!all.slice(0,shown).includes(following)&&all.includes(following))shown=all.indexOf(following)+1}
  showRows();if(following)[...$("listRows").children].find(n=>n.dataset.id===following.id)?.scrollIntoView({block:"start"});
}
$("listApprove").onclick=()=>{
  const list=rows.filter(r=>picked.has(r.id)&&viewsOf(r).review),noted=list.filter(r=>texts.get(r.id).notes.length||conflictsOf(r,texts.get(r.id).text).length).length;
  if(confirm("Approve "+plural(list.length,"new description")+"?"+(noted?" "+noted+" of them "+(noted===1?"has":"have")+" notes, for example about missing facts. Open Compare to read them first.":"")+" Nothing is sent to Etsy yet."))approve(list,true).catch(e=>notice(e.message,true));
};
// Updating
async function send(row){
  const t=texts.get(row.id);
  try{
    const r=await api("/listings/description",{listing_id:row.id,description:t.text,expected:t.before,confirm:true});
    row.description=t.text.trim();await keep({...t,approved:false,status:"updated",error:"",note:r.note,update:r.id});
  }catch(e){
    await keep({...t,status:"failed",error:e.message.slice(0,400)});
    // No answer, a wrong key or Etsy's request limit concern every listing.
    throw e.status===429?Object.assign(Error("Etsy's request limit is reached. The remaining listings stay approved. Try again later."),{all:true}):!e.status||e.status===401?Object.assign(e,{all:true}):e;
  }
}
$("listApply").onclick=()=>{
  const list=toApply(),live=list.filter(r=>r.state==="active").length;
  if(!confirm("Send "+plural(list.length,"approved description")+" to Etsy?"+(live?" Buyers see the change of "+plural(live,"active listing")+" at once.":"")+" Titles, tags, prices, variations, photos, stock and status stay as they are. The originals are kept, so you can restore them."))return;
  task("apply",async()=>{
    await connected();const {good,bad}=await each(list,"Updating",send);await keepRows();showHistory();
    if(good&&!bad)notice(plural(good,"listing")+" updated in Etsy.");
  }).catch(e=>notice(e.message,true));
};
// Restoring
async function restore(id,title){
  if(!confirm("Put the original description of \""+title+"\" back in Etsy?"))return;
  await task("restore",async()=>{
    const r=await api("/listings/updates/"+id+"/restore",{}),row=rows.find(x=>x.id===r.listing_id);
    if(row){row.description=r.description;await forget(row.id);await keepRows()}
    notice("The original description is back in Etsy."+(r.note?" "+r.note:""));
  }).finally(showHistory);
}
async function showHistory(){
  if(!$("listHistory").open)return;
  try{
    await connected();const list=await api("/listings/updates");$("listHistoryRows").replaceChildren();
    for(const u of list){
      const row=el("div",null,"job"),left=el("div",null,"job-left"),actions=el("div",null,"job-actions"),text=el("div",null,"compare-old");text.hidden=true;
      left.append(el("strong",u.title),el("small",new Date(u.created*1000).toLocaleString()),el("span",{updated:"Updated",restored:"Restored",uncertain:"Check in Etsy"}[u.status],"pill "+(u.status==="uncertain"?"warn":"good")));if(u.error)left.append(el("small",explain(u.error).text,"hint"));
      actions.append(button("Show original","secondary small",async b=>{if(!text.textContent)text.textContent=(await api("/listings/updates/"+u.id)).original;text.hidden=!text.hidden;b.textContent=text.hidden?"Show original":"Hide original"}));
      if(u.status!=="restored")actions.append(button("Restore","secondary small",()=>restore(u.id,u.title)));
      row.append(left,actions);$("listHistoryRows").append(row,text);
    }
    if(!list.length)$("listHistoryRows").append(el("p","No updated descriptions yet.","hint"));
  }catch(e){notice(e.message,true)}
}
$("listHistory").ontoggle=showHistory;
// Page
async function openShop(id){
  const saved=await db.loadListings(id);shop=id;texts.clear();picked.clear();open.clear();
  for(const t of saved.texts)texts.set(t.id,t);
  rows=saved.list?.rows||[];loaded=saved.list?.loaded||{};facts=await db.draftFacts();
  // The panel was closed after an update and before the list was stored.
  for(const row of rows){const t=texts.get(row.id);if(t?.status==="updated")row.description=t.text.trim()}
}
export async function showListings(){
  try{
    const id=String(state.etsyStatus?.shop?.shop_id||"");
    if(id&&id!==shop&&!running)await openShop(id);
    if(currentPage()==="listings")showRows();
    if(!id)$("listInfo").textContent="Connect your server and authorize your Etsy shop in Settings first.";
  }catch(e){notice(e.message,true)}
}
$("listSearch").oninput=$("listShow").onchange=()=>{shown=PAGE;showRows()};
$("listMore").onclick=()=>{shown+=PAGE;showRows()};
$("listAll").onchange=()=>{const on=$("listAll").checked;for(const r of visible())on?picked.add(r.id):picked.delete(r.id);showRows()};
