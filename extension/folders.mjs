// Bulk page: prepares many products at once from one parent folder, a template and an optional CSV.
import * as db from "./store.mjs";
import {addDetails,folderProblems,buildJob,planFolder,readSheet,sampleSheet} from "./jobs.mjs";
import {readDetails} from "./ai.mjs";
import {fingerprint,isDetailsFile,refuseDetails} from "./details.mjs";
import {accepted,statusLabels} from "./logic.mjs";
import {count,explain} from "./messages.mjs";
import {preparePhotos} from "./photos.mjs";
import {draftMediaOrder} from "./template.mjs";
import {verifiedVideo} from "./video.mjs";
import {$,currentPage,el,notice,state,statusClass} from "./ui.mjs";
import {page} from "./pages.mjs";
import {addFiles} from "./media.mjs";
import {fillCreate,readReference,replaceForm,setReference} from "./newlisting.mjs";
import {openJob} from "./review.mjs";
import {defaultsFor} from "./shop.mjs";
import {aiProblem,runQueue} from "./queue.mjs";
let groups=new Map(),sheet=null,off=new Set(),failures=new Map(),saving=false;
$("folder").onchange=()=>{
  groups=new Map();off=new Set();failures=new Map();
  for(const f of $("folder").files){
    const video=f.type==="video/mp4";if(!video&&!accepted.has(f.type))continue;
    const parts=f.webkitRelativePath.split("/"),key=parts.length>2?parts[1]:parts[0];
    if(!groups.has(key))groups.set(key,{photos:[],videos:[],details:[]});groups.get(key)[video?"videos":isDetailsFile(f.name)?"details":"photos"].push(f);
  }
  renderFolders();if(!groups.size)notice("This folder contains no JPG, PNG or WebP photos.",true);
};
const metalsOfTemplates=()=>state.templates.flatMap(t=>t.preset.choices?.metals||[]);
$("sheet").onchange=async()=>{
  const file=$("sheet").files[0];if(!file)return;
  try{
    const bytes=await file.arrayBuffer();let text;
    // Excel on Windows may save a CSV in the older Western character set.
    try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}catch{text=new TextDecoder("windows-1252").decode(bytes)}
    sheet=readSheet(text,metalsOfTemplates());$("sheetName").textContent=file.name+" · "+count(sheet.products.size,"product");
  }catch(e){sheet=null;$("sheetName").textContent="";notice(e.message,true)}
  finally{$("sheet").value="";$("clearSheet").hidden=!sheet;failures=new Map();renderFolders()}
};
$("clearSheet").onclick=()=>{sheet=null;$("sheetName").textContent="";$("clearSheet").hidden=true;renderFolders()};
$("sampleSheet").onclick=()=>{const url=URL.createObjectURL(new Blob([sampleSheet([...groups.keys()])],{type:"text/csv"})),a=el("a");a.href=url;a.download="products.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)};
$("bulkTemplate").onchange=()=>{failures=new Map();renderFolders()};
const rowOf=sku=>sheet?.products.get(sku.toLowerCase());
const plan=(sku,row=rowOf(sku))=>planFolder({sku,row,template:state.templates.find(t=>t.name===$("bulkTemplate").value),templates:state.templates});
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
    box.type="checkbox";label.append(box,el("strong",sku));left.append(label,el("small",count(files.photos.length,"photo")+(files.videos.length?" · video":"")+(files.details.length?" · details image, not sent to Etsy":"")));b.type="button";
    if(job){
      box.disabled=true;left.append(el("span",statusLabels[job.status]||job.status,"pill "+statusClass(job.status)));b.onclick=()=>openJob(job.id);
    }else{
      const p=plan(sku),problems=folderProblems(p,files.photos.length,{...context(p.product.category),...(files.details.length?{unread:rowOf(sku)||{}}:{})});
      if(files.details.length>1)problems.push("More than one details image. Keep one.");
      if(files.details.length&&state.mode!=="gemini")problems.push("Add your Gemini key in Settings to read the details image.");
      if(files.videos.length>1)problems.push("More than one video. Etsy accepts one.");
      if(failures.has(sku))problems.push(explain(failures.get(sku)).text);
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
  if(!saving)$("bulkStart").textContent=ready.length?"Write "+count(ready.length,"listing"):"No folder is ready yet";
  $("bulkStart").onclick=()=>createProducts(ready);
}
// Opens one folder in New listing, filled as far as the template and the CSV allow.
async function prepare(sku,files,p){
  try{
    if(!replaceForm())return;
    const preset=p.product.category&&{...p.product,...p.sale,...p.rows,sharedQuantity:!!p.rows.shared,choices:p.rows.variants?undefined:p.choices,etsy:p.etsy};
    page("new");if(preset)fillCreate(preset,"the folder "+sku);$("create").elements.sku.value=sku;
    // Folder name and CSV were entered for this product, so the details image does not replace them.
    const row=rowOf(sku)||{};state.hand=["sku",...[["name","name"],["category","category"],["materials","materials"],["price","salePrice"],["quantity","saleQuantity"]].filter(([key])=>row[key]).map(x=>x[1])];
    if(files.videos.length===1){state.video=await verifiedVideo(files.videos[0]);$("newVideoName").textContent=state.video.name}
    if(files.details.length===1)await setReference(files.details,false);
    await addFiles(files.photos,true);
    if(files.details.length===1)await readReference();
  }catch(e){notice(e.message,true)}
}
async function createProducts(skus){
  if(saving)return;if(aiProblem()){notice(aiProblem(),true);return}
  saving=true;failures=new Map();let saved=0;$("bulkStart").disabled=true;
  try{
    for(const [n,sku] of skus.entries()){
      $("bulkStart").textContent="Saving "+(n+1)+" of "+skus.length+"…";
      try{
        const files=groups.get(sku);let row=rowOf(sku),notes=[],detailsHash;
        if(files.details.length){
          const file=files.details[0];detailsHash=await fingerprint(file);await refuseDetails(files.photos,detailsHash);
          $("bulkStart").textContent="Reading details "+(n+1)+" of "+skus.length+"…";
          const found=await readDetails({reference:{blob:file},images:files.photos.map(blob=>({blob})),currency:state.etsyStatus?.shop?.currency_code||""},state,AbortSignal.timeout(90000));
          const own=row?.template||$("bulkTemplate").value;row=addDetails(sku,row,found);notes=[...found.notes.filter(n=>!n.startsWith("Category:")),...(own&&found.choices?["Variations: the choices of the template were used. Compare them with the image."]:[])];
        }
        const p=plan(sku,row),problems=folderProblems(p,files.photos.length,context(p.product.category));if(problems.length)throw Error([...problems,...notes].join("\n"));
        const {images}=await preparePhotos(files.photos),video=files.videos.length?await verifiedVideo(files.videos[0]):null;
        await db.add({...buildJob({...p,...context(p.product.category),product:{...p.product,images:draftMediaOrder(images),video,...(detailsHash?{detailsHash}:{})}}),...(notes.length?{detailNotes:notes}:{})});saved++;
      }catch(e){failures.set(sku,e.name==="ConstraintError"?"This SKU already exists.":e.name==="TimeoutError"?"Reading the details image timed out. Try again.":e.message)}
    }
  }finally{saving=false;await renderFolders()}
  if(failures.size)notice(count(failures.size,"product")+" could not be saved. The reason is shown at each folder.",true);
  if(saved)runQueue();
}
window.addEventListener("era-queue",()=>{if(!saving)renderFolders()});
