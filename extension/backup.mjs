// Private cloud backup.
import * as db from "./store.mjs";
import {encodeImages} from "./etsy.mjs";
import {count,explain} from "./messages.mjs";
import {mergeTemplates} from "./presets.mjs";
import {$,busy,notice,state} from "./ui.mjs";
import {refresh} from "./home.mjs";
import {renderTemplates} from "./newlisting.mjs";
import {showSettings} from "./settings.mjs";
import {actualStatus,api,loadDefaults} from "./shop.mjs";
// Explicit private cloud backup. Never send secrets, consent or API tokens.
async function backupWork(button,other,label,work){
  other.disabled=true;
  await busy(button,label,async()=>{
    if(state.busy||state.queue||state.writing||state.submitting)throw Error("A listing is being written or sent. Try again when that is finished.");
    if(!state.backendKey)throw Error("Connect your server first.");
    if(!(await api("/status")).cloud)throw Error("Backups need a Railway server. The server on your computer cannot store them.");
    await work();
  });
  other.disabled=false;
}
const failures=list=>list.length?" "+count(list.length,"product")+" left out: "+list.join(" "):"";
$("cloudBackup").onclick=()=>{
  if(!confirm("Back up your products, photos and settings to your private Railway storage? An earlier backup of the same product is replaced."))return;
  backupWork($("cloudBackup"),$("cloudRestore"),"Backing up…",async()=>{
    const rows=await db.summaries(),failed=[];let n=0;
    for(const row of rows){
      $("cloudStatus").textContent="Backing up "+(n+failed.length+1)+" of "+rows.length+"…";
      try{
        const j=await db.get(row.id);if(["queued","generating"].includes(j.status))throw Error("The listing is not written yet.");
        const product={...j.product,images:await encodeImages(j.product.images),video:j.product.video?(await encodeImages([j.product.video]))[0]:null};
        await api("/backups",{...j,product});n++;
      }catch(e){failed.push(row.sku+": "+explain(e.message).text)}
    }
    $("cloudStatus").textContent="Backed up "+n+" of "+count(rows.length,"product")+".";
    await api("/backup-settings",{mode:state.mode,model:state.model,saleDefaults:state.saleDefaults,etsyDefaults:state.etsyDefaults,productTemplates:state.templates,usualSizes:state.usualSizes});
    notice("Backup finished: "+count(n,"product")+" and your settings."+failures(failed),failed.length>0);
  });
};
function restoreBlob(m){let bytes=Uint8Array.from(atob(m.data),c=>c.charCodeAt(0));const {data,...meta}=m;return {...meta,blob:new Blob([bytes],{type:m.mime})}}
$("cloudRestore").onclick=()=>{
  if(!confirm("Restore missing products? Products you have here stay as they are. Your saved settings are replaced by the ones from the backup. Nothing is sent to Etsy."))return;
  backupWork($("cloudRestore"),$("cloudBackup"),"Restoring…",async()=>{
    const known=new Set((await db.summaries()).map(j=>j.sku.toLowerCase())),failed=[];let n=0;
    for(const r of await api("/backups")){
      if(known.has(r.sku.toLowerCase()))continue;
      try{
        const j=await api("/backups/"+r.id);j.product.images=j.product.images.map(restoreBlob);if(j.product.video)j.product.video=restoreBlob(j.product.video);
        if(j.etsyJob){
          try{j.etsyJob=await api("/drafts/"+j.etsyJob.id);j.status=j.etsyJob.status==="created"?"etsy_created":"error"}
          catch{j.status="error";j.error="This server does not know the Etsy draft of this product. Look at your drafts in Etsy. Do not send it again if it is there."}
        }
        if(j.details)j.details.confirm=false;if(j.etsyDetails)j.etsyDetails.confirm=false;
        await db.add(j);known.add(r.sku.toLowerCase());n++;
      }catch(e){failed.push(r.sku+": "+explain(e.message).text)}
    }
    const settings=await api("/backup-settings");settings.productTemplates=mergeTemplates(state.templates,settings.productTemplates);
    await chrome.storage.local.set(settings);state.templates=settings.productTemplates;renderTemplates();Object.assign(state,settings);showSettings();loadDefaults();await refresh();
    notice("Restored "+count(n,"missing product")+" and your settings."+failures(failed),failed.length>0);
  });
};
// Photos of old finished drafts are only needed until Etsy has them.
$("cleanPhotos").onclick=()=>busy($("cleanPhotos"),"Checking…",async()=>{try{
  await actualStatus();const size=n=>(n/1048576).toFixed(1)+" MB",found=await api("/cleanup",{});
  if(!found.jobs&&!found.files){notice("Nothing to clean up. Photos are kept for 30 days after a draft.");return}
  if(!confirm("Delete photos that are no longer needed from the server: "+count(found.jobs,"finished draft")+", "+size(found.bytes)+"? This cannot be undone. Your products in this browser, backups, the draft history and Etsy keep everything."))return;
  const done=await api("/cleanup",{confirm:true});notice("Clean-up finished: "+size(done.bytes)+" removed.");
}catch(e){throw e.status===404?Error("Update your server first. This version cannot clean up."):e}});
