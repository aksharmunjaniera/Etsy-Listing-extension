import {spawn} from "node:child_process";import {mkdtemp,rm} from "node:fs/promises";import path from "node:path";import {tmpdir} from "node:os";
const ext=path.resolve(import.meta.dirname,"../extension"),profile=await mkdtemp(path.join(tmpdir(),"era-smoke-"));
const exe="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const proc=spawn(exe,["--headless=new","--disable-gpu","--no-first-run","--disable-background-networking","--disable-sync","--remote-debugging-port=9347","--user-data-dir="+profile,"--disable-extensions-except="+ext,"--load-extension="+ext,"about:blank"],{windowsHide:true,stdio:"ignore"});
const sleep=n=>new Promise(r=>setTimeout(r,n));
let socket;
try{
 let version;for(let i=0;i<30;i++){try{version=await (await fetch("http://127.0.0.1:9347/json/version")).json();break}catch{}await sleep(250)}
 if(!version)throw Error("Isolated browser debugging not available");
 socket=new WebSocket(version.webSocketDebuggerUrl);await new Promise((r,j)=>{socket.onopen=r;socket.onerror=j});
 let seq=0,pending=new Map();
 socket.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){let [r,j]=pending.get(m.id);pending.delete(m.id);m.error?j(Error(JSON.stringify(m.error))):r(m.result)}};
 function cdp(method,params={},sessionId){return new Promise((r,j)=>{let id=++seq;pending.set(id,[r,j]);socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));setTimeout(()=>{if(pending.delete(id))j(Error(method+" timed out"))},5000).unref()})}
 let extId;for(let i=0;i<16;i++){let t=await cdp("Target.getTargets");console.log("Targets",t.targetInfos.map(x=>[x.type,x.title,x.url]));let target=t.targetInfos.find(x=>x.url.startsWith("chrome-extension://")&&x.url.endsWith("/background.js")&& !x.url.includes("admccjkmockfdflocgggjfgdacdodkdf"));if(target){extId=new URL(target.url).host;break}await sleep(250)}
 if(!extId)throw Error("Extension service worker not found in isolated browser");
 const {targetId}=await cdp("Target.createTarget",{url:"chrome-extension://"+extId+"/index.html"});
 const {sessionId}=await cdp("Target.attachToTarget",{targetId,flatten:true});await cdp("Page.navigate",{url:"chrome-extension://"+extId+"/index.html"},sessionId);await sleep(2500);
 async function evaljs(expression){let result=await cdp("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true},sessionId);if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value}
 console.log("Extension ID:",extId);let ready=await evaljs("location.href + ' | ' + document.title + ' | ' + (document.querySelector('#stats')?.children.length ?? document.body?.innerText?.slice(0,300))");console.log("UI loaded:",ready);
 await evaljs(`(()=>{document.querySelector('nav [data-page="settings"]').click();document.getElementById("defaultPrice").value="125.50";document.getElementById("defaultQuantity").value="2";document.getElementById("saveSettings").click();return true})()`);
 await sleep(300);
 await evaljs(`(async()=>{document.querySelector('nav [data-page="new"]').click();let f=document.getElementById("create");f.elements.sku.value="AUTO-001";f.elements.name.value="Test ring";f.elements.category.value="Rings";f.elements.facts.value="Verified test ring details";f.elements.materials.value="Gold";f.elements.saleQuantity.value="3";let c=document.createElement("canvas");c.width=10;c.height=10;let ctx=c.getContext("2d");ctx.fillStyle="gold";ctx.fillRect(0,0,10,10);let blob=await new Promise(r=>c.toBlob(r,"image/png"));let tr=new DataTransfer();tr.items.add(new File([blob],"render.png",{type:"image/png"}));let im=document.getElementById("photos");im.files=tr.files;im.dispatchEvent(new Event("change"));return true})()`);
 for(let i=0;i<20;i++){if(await evaljs("document.querySelectorAll('#photoList img').length")===1)break;await sleep(150)}
 await evaljs(`(()=>{
   window.draftPosts=[];
   window.fetch=async(url,init)=>{
     const path=new URL(url).pathname;
     if(path==="/status")return Response.json({connected:true,shop:{shop_id:"1"}});
     if(path==="/shipping")return Response.json({results:[{shipping_profile_id:2,title:"Ship A"}]});
     if(path==="/processing")return Response.json({results:[{readiness_state_id:3,readiness_state:"made_to_order"}]});
     if(path==="/return-policies")return Response.json({results:[{return_policy_id:4,accepts_returns:true,return_deadline:30}]});
     if(path==="/sections")return Response.json({results:[{shop_section_id:5,title:"Rings"}]});
     if(path==="/taxonomy")return Response.json({results:[{id:9,name:"Jewelry",children:[{id:1,name:"Rings"}]}]});
     if(path==="/drafts"&&init.method==="POST")draftPosts.push(JSON.parse(init.body));
     return Response.json({id:"mock",status:"created",listing_id:"123"});
   };
   document.getElementById("backendKey").value="test-only";
   document.getElementById("backendConnect").click();
 })()`);
 for(let i=0;i<25;i++){if(await evaljs("document.getElementById('etsyConnection').textContent.startsWith('Connected: ')"))break;await sleep(100)}
 await evaljs("document.getElementById('start').click()");
 for(let i=0;i<50;i++){if(await evaljs("!document.getElementById('review').hidden && !document.getElementById('start').disabled"))break;await sleep(150)}
 if(!await evaljs("!document.getElementById('review').hidden && !document.getElementById('liveReviewConfirm').checked && draftPosts.length===0"))throw Error("Generation must stop at review");
 if(!await evaljs(`(()=>{const el=id=>document.getElementById(id);el("createEtsy").click();return draftPosts.length===0&&el("noticeText").textContent==="Mark at least one genuine photo."&&el("reviewDrop").open&&el("contentCard").open&&[...document.querySelectorAll("#review .card")].map(c=>c.id).slice(0,4).join()==="reviewDrop,contentCard,saleCard,etsyCard"})()`))throw Error("An incomplete listing must name the next step and send nothing");
 await evaljs("document.getElementById('simulate').click()");
 let simulator;for(let i=0;i<40;i++){let t=await cdp("Target.getTargets");simulator=t.targetInfos.find(x=>x.url.startsWith("chrome-extension://"+extId+"/simulator.html?job="));if(simulator)break;await sleep(250)}
 if(!simulator)throw Error("Manual local test did not open simulator");
 let att=await cdp("Target.attachToTarget",{targetId:simulator.targetId,flatten:true});await sleep(1000);
 let result=await cdp("Runtime.evaluate",{expression:"document.querySelector('#notice').textContent",returnByValue:true},att.sessionId);console.log("Simulator:",result.result.value);
 if(!result.result.value.startsWith("PASS:"))throw Error("Simulator did not complete");
 let values=await evaljs(`(async()=>{let {list}=await import('./store.mjs');let j=(await list()).find(j=>j.product.sku==="AUTO-001");return {details:j.details,status:j.status,demo:j.simulation.demoFields,title:j.result.title,tags:j.result.tags.length}})()`);
 console.log("Stored listing:",values);
 if(values.status!=="simulated"||values.details.price!=="125.50"||values.details.quantity!=="3"||values.details.production!==""||values.details.shipping!==""||values.demo.join(",")!=="production,shipping"||values.tags!==13)throw Error("Autofill or test-fixture isolation failed");
 await evaljs(`(()=>{
   const el=id=>document.getElementById(id);
   if(draftPosts.length)throw Error("Local test submitted to Etsy");
   const photo=document.querySelector("#reviewPhotos select");
   photo.value="original";photo.dispatchEvent(new Event("change"));
   for(const [id,value] of Object.entries({liveTaxonomy:"1",liveShipping:"2",liveProcessing:"3",liveWho:"i_did",liveWhen:"made_to_order",liveReturn:"4",liveSection:"5",title:"Reviewed gold ring"}))el(id).value=value;
   el("liveReviewConfirm").checked=true;
   el("createEtsy").click();el("createEtsy").click();
 })()`);
 await sleep(800);
 if(!await evaljs("draftPosts.length===1 && draftPosts[0].title==='Reviewed gold ring' && draftPosts[0].return_policy_id==='4' && draftPosts[0].shop_section_id==='5' && document.getElementById('createEtsy').disabled"))throw Error("Expected one reviewed draft: "+await evaljs("document.getElementById('notice').textContent"));
 await evaljs(`(()=>{
   window.confirm=()=>true;const el=id=>document.getElementById(id);
   el("reviewTemplateName").value="Ring base";el("saveReviewTemplate").click();
   el("duplicateProduct").click();
 })()`);
 await sleep(500);
 if(!await evaljs(`(()=>{const f=document.getElementById("create");return !document.getElementById("new").hidden&&f.elements.sku.value===""&&f.elements.name.value==="Test ring"&&f.elements.category.value==="Rings"&&document.querySelectorAll("#photoList img").length===0})()`))throw Error("Duplicate must copy details without SKU or photos");
 await evaljs(`(()=>{const el=id=>document.getElementById(id),f=el("create");el("clearPreset").click();f.elements.sku.value="AUTO-002";el("templateSelect").value="Ring base";el("templateSelect").dispatchEvent(new Event("change"))})()`);
 if(!await evaljs(`(()=>{const f=document.getElementById("create");return f.elements.sku.value==="AUTO-002"&&f.elements.facts.value.startsWith("Verified test ring")&&f.elements.salePrice.value==="125.50"&&document.getElementById("newTaxonomy").value==="1"})()`))throw Error("Template must fill the form and keep the SKU");
 await evaljs(`(async()=>{
   const canvas=new OffscreenCanvas(40,40);canvas.getContext("2d").fillRect(0,0,40,40);const blob=await canvas.convertToBlob();
   const data=new DataTransfer();for(const name of ["a.png","b.png"])data.items.add(new File([blob],name,{type:"image/png"}));
   document.getElementById("photoDrop").dispatchEvent(new DragEvent("drop",{dataTransfer:data,bubbles:true,cancelable:true}));
 })()`);
 for(let i=0;i<20;i++){if(await evaljs("document.querySelectorAll('#photoList img').length")===2)break;await sleep(150)}
 if(!await evaljs(`(()=>{const list=document.getElementById("photoList"),row=n=>list.children[n];
   if(list.children.length!==2||list.querySelector('.genuine[aria-pressed="true"]'))return false;
   row(1).querySelector('[title="Make primary photo"]').click();row(0).querySelector(".genuine").click();
   return row(0).textContent.includes("Primary · b.png")&&row(0).querySelector("select").value==="original"&&!document.getElementById("autoMediaOrder").checked})()`))throw Error("Photo drop, primary and genuine controls failed");
 if(!await evaljs(`(async()=>{let {resizePhoto}=await import('./photos.mjs');const canvas=new OffscreenCanvas(4000,2000);canvas.getContext("2d").fillRect(0,0,10,10);const out=await resizePhoto(new File([await canvas.convertToBlob()],"big.png",{type:"image/png"}),8*1024*1024),bm=await createImageBitmap(out);return out.name==="big.jpg"&&out.type==="image/jpeg"&&bm.width===3000&&bm.height===1500})()`))throw Error("Photo resize failed");
 if(!await evaljs(`(()=>{const s=document.getElementById("liveShippingName"),t=document.getElementById("newTaxonomyName");return s&&!s.hidden&&document.getElementById("liveShipping").hidden&&[...s.options].some(o=>o.text==="Ship A")&&t.selectedOptions[0].text==="Jewelry / Rings"&&document.getElementById("newTaxonomy").value==="1"})()`))throw Error("Etsy names were not shown");
 await evaljs(`(async()=>{let {list,put}=await import('./store.mjs');const j=(await list())[0];delete j.etsyJob;j.status="review";await put(j)})()`);
 await evaljs(`document.querySelector('nav [data-page="home"]').click()`);await sleep(400);
 await evaljs(`document.querySelector("#jobs button").click()`);await sleep(500);
 if(!await evaljs(`(()=>{window.confirm=()=>true;const el=id=>document.getElementById(id),chip=(box,text)=>[...el(box).querySelectorAll(".chips button")].find(b=>b.textContent===text).click();
   const root="reviewBuilder";for(const text of ["14K","Yellow Gold","White Gold","US 6","US 7"])chip(root,text);
   const price=[...el(root).querySelectorAll("label")].find(l=>l.textContent==="Price for 14K gold").querySelector("input");price.value="80";price.dispatchEvent(new Event("input"));
   el("quantity").value="4";el("buildVariants").click();
   return el("dimensions").value==="Material, Ring size"&&el("variants").value.split("\\n").length===4&&el("price").value==="80"})()`))throw Error("Variation builder failed");
 await evaljs(`(()=>{const t=document.getElementById("title");t.value="Edited & left";t.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector('nav [data-page="home"]').click()})()`);await sleep(400);
 await evaljs(`document.querySelector("#jobs button").click()`);await sleep(500);
 if(!await evaljs(`document.getElementById("title").value==="Edited & left"&&document.getElementById("variants").value.split("\\n").length===4&&document.querySelectorAll("#reviewBuilder .chips [aria-pressed=true]").length===5&&!document.getElementById("errorBar").open`))throw Error("Review edits must survive leaving the page");
 await evaljs(`(()=>{window.confirm=()=>true;document.querySelector('nav [data-page="home"]').click()})()`);
 await sleep(400);
 await evaljs(`[...document.querySelectorAll("#jobs button")].find(b=>b.textContent==="Delete").click()`);
 await sleep(500);
 if(!await evaljs(`(async()=>{let {list}=await import('./store.mjs');return (await list()).length===0&&!document.querySelector("#jobs .job")})()`))throw Error("Delete failed");
 // Folder queue: two folders and a template become two products without a click in between.
 await evaljs(`(async()=>{
  const {state}=await import("./ui.mjs"),el=id=>document.getElementById(id);
  state.templates=[{name:"Rings",preset:{category:"Rings",name:"Gold ring",facts:"Solid 14K gold",materials:"Gold",price:"80",quantity:"2",dimensions:"",variants:"",etsy:{}}}];
  document.querySelector('nav [data-page="bulk"]').click();
  const c=new OffscreenCanvas(40,40);c.getContext("2d").fillRect(0,0,40,40);const blob=await c.convertToBlob(),files=["Q-1","Q-2"].map(sku=>Object.defineProperty(new File([blob],"a.png",{type:"image/png"}),"webkitRelativePath",{value:"All/"+sku+"/a.png"}));
  Object.defineProperty(el("folder"),"files",{value:files,configurable:true});el("folder").onchange();
  await new Promise(r=>setTimeout(r,300));el("bulkTemplate").value="Rings";el("bulkTemplate").onchange();await new Promise(r=>setTimeout(r,300));el("bulkStart").click()})()`);
 for(let i=0;i<40;i++){if(await evaljs(`import("./store.mjs").then(m=>m.summaries()).then(r=>r.length===2&&r.every(j=>j.status==="review"))`))break;await sleep(150)}
 if(!await evaljs(`import("./store.mjs").then(m=>m.list()).then(r=>r.length===2&&r.every(j=>j.status==="review"&&j.details.price==="80"&&j.product.images[0].kind==="render"&&!j.etsyJob)&&!document.getElementById("bulk").hidden&&document.getElementById("queueBox").hidden)`))throw Error("Folder queue failed");
 console.log("Browser smoke passed");
}finally{socket?.close();proc.kill();await sleep(300);/* isolated temporary browser profile intentionally not recursively deleted */}
