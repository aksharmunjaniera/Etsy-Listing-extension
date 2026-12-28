// Folders page: prepares many products at once from one parent folder, a template and an optional CSV.
import * as db from "./store.mjs";
import {folderProblems,buildJob,planFolder,readSheet,sampleSheet} from "./jobs.mjs";
import {accepted,statusLabels} from "./logic.mjs";
import {preparePhotos} from "./photos.mjs";
import {draftMediaOrder} from "./template.mjs";
import {verifiedVideo} from "./video.mjs";
import {$,currentPage,el,notice,state,statusClass} from "./ui.mjs";
import {page} from "./pages.mjs";
import {addFiles} from "./media.mjs";
import {fillCreate,replaceForm} from "./newlisting.mjs";
import {openJob} from "./review.mjs";
import {defaultsFor} from "./shop.mjs";
import {aiProblem,runQueue} from "./queue.mjs";
let groups=new Map(),sheet=null,off=new Set(),failures=new Map(),saving=false;
$("folder").onchange=()=>{
  groups=new Map();off=new Set();failures=new Map();
  for(const f of $("folder").files){
    const video=f.type==="video/mp4";if(!video&&!accepted.has(f.type))continue;
    const parts=f.webkitRelativePath.split("/"),key=parts.length>2?parts[1]:parts[0];
    if(!groups.has(key))groups.set(key,{photos:[],videos:[]});groups.get(key)[video?"videos":"photos"].push(f);
  }
  renderFolders();if(!groups.size)notice("No supported images in selected folder.",true);
};
const metalsOfTemplates=()=>state.templates.flatMap(t=>t.preset.choices?.metals||[]);
$("sheet").onchange=async()=>{
  const file=$("sheet").files[0];if(!file)return;
  try{
    const bytes=await file.arrayBuffer();let text;
    // Excel on Windows may save a CSV in the older Western character set.
    try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}catch{text=new TextDecoder("windows-1252").decode(bytes)}
    sheet=readSheet(text,metalsOfTemplates());$("sheetName").textContent=file.name+" · "+sheet.products.size+" products";
  }catch(e){sheet=null;$("sheetName").textContent="";notice(e.message,true)}
  finally{$("sheet").value="";$("clearSheet").hidden=!sheet;failures=new Map();renderFolders()}
};
$("clearSheet").onclick=()=>{sheet=null;$("sheetName").textContent="";$("clearSheet").hidden=true;renderFolders()};
$("sampleSheet").onclick=()=>{const url=URL.createObjectURL(new Blob([sampleSheet([...groups.keys()])],{type:"text/csv"})),a=el("a");a.href=url;a.download="products.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)};
$("bulkTemplate").onchange=()=>{failures=new Map();renderFolders()};
const plan=sku=>planFolder({sku,row:sheet?.products.get(sku.toLowerCase()),template:state.templates.find(t=>t.name===$("bulkTemplate").value),templates:state.templates});
const context=category=>({saleDefaults:state.saleDefaults,defaults:defaultsFor(category)});
let drawing=0;
export async function renderFolders(){
  if(currentPage()!=="bulk")return;
  const turn=++drawing,known=new Map((await db.summaries()).map(j=>[j.sku.toLowerCase(),j]));if(turn!==drawing)return;
  const chosen=$("bulkTemplate").value;$("bulkTemplate").replaceChildren(new Option(state.templates.length?"No template":"No templates saved yet",""),...state.templates.map(t=>new Option(t.name+" · "+t.preset.category,t.name)));
  $("bulkTemplate").value=state.templates.some(t=>t.name===chosen)?chosen:"";
  const ready=[];
  $("groups").replaceChildren(...[...groups].map(([sku,files])=>{
    const row=el("div",null,"job"),left=el("div",null,"job-left"),box=el("input"),label=el("label",null,"check"),job=known.get(sku.toLowerCase()),b=el("button",job?"Open":"Prepare","secondary small");
    box.type="checkbox";label.append(box,el("strong",sku));left.append(label,el("small",files.photos.length+(files.photos.length===1?" photo":" photos")+(files.videos.length?" · video":"")));b.type="button";
    if(job){
      box.disabled=true;left.append(el("span",statusLabels[job.status]||job.status,"pill "+statusClass(job.status)));b.onclick=()=>openJob(job.id);
    }else{
      const p=plan(sku),problems=folderProblems(p,files.photos.length,context(p.product.category));if(files.videos.length>1)problems.push("More than one video. Etsy accepts one.");
      if(failures.has(sku))problems.push(failures.get(sku));
      box.disabled=saving||!!problems.length;box.checked=!problems.length&&!off.has(sku);if(box.checked)ready.push(sku);
      box.onchange=()=>{box.checked?off.delete(sku):off.add(sku);renderFolders()};
      for(const text of problems)left.append(el("small",text,"field-error"));
      b.disabled=saving;b.onclick=()=>prepare(sku,files,p);
    }
    row.append(left,b);return row;
  }));
  const loose=sheet?[...sheet.problems,...sheet.unused.map(x=>"The column \""+x+"\" is not used."),...(groups.size?[...sheet.products.values()].filter(r=>![...groups.keys()].some(k=>k.toLowerCase()===r.sku.toLowerCase())).map(r=>r.sku+" has no folder."):[])]:[];
  $("sheetNotes").hidden=!loose.length;$("sheetNotes").textContent=loose.join("\n");
  $("bulkAction").hidden=!groups.size;$("bulkStart").disabled=saving||!ready.length;
  if(!saving)$("bulkStart").textContent=ready.length?"Generate "+ready.length+" product"+(ready.length===1?"":"s"):"Nothing to generate";
  $("bulkStart").onclick=()=>createProducts(ready);
}
// Opens one folder in New listing, filled as far as the template and the CSV allow.
async function prepare(sku,files,p){
  try{
    if(!replaceForm())return;
    const preset=p.product.category&&{...p.product,...p.sale,...p.rows,sharedQuantity:!!p.rows.shared,choices:p.rows.variants?undefined:p.choices,etsy:p.etsy};
    page("new");if(preset)fillCreate(preset,"the folder "+sku);$("create").elements.sku.value=sku;
    if(files.videos.length===1){state.video=await verifiedVideo(files.videos[0]);$("newVideoName").textContent=state.video.name}
    await addFiles(files.photos,true);
  }catch(e){notice(e.message,true)}
}
async function createProducts(skus){
  if(saving)return;if(aiProblem()){notice(aiProblem(),true);return}
  saving=true;failures=new Map();let saved=0;$("bulkStart").disabled=true;
  try{
    for(const [n,sku] of skus.entries()){
      $("bulkStart").textContent="Saving "+(n+1)+" of "+skus.length+"…";
      try{
        const files=groups.get(sku),p=plan(sku),{images}=await preparePhotos(files.photos),video=files.videos.length?await verifiedVideo(files.videos[0]):null;
        await db.add(buildJob({...p,...context(p.product.category),product:{...p.product,images:draftMediaOrder(images),video}}));saved++;
      }catch(e){failures.set(sku,e.name==="ConstraintError"?"This SKU already exists.":e.message)}
    }
  }finally{saving=false;await renderFolders()}
  if(failures.size)notice(failures.size+" product(s) could not be saved. The reason is shown below each one.",true);
  if(saved)runQueue();
}
window.addEventListener("era-queue",()=>{if(!saving)renderFolders()});
