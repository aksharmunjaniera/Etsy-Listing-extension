// Photos and video in New listing and Review.
import {accepted,kinds} from "./logic.mjs";
import {MAX_ALT,altText,moveItem,preparePhotos} from "./photos.mjs";
import {mediaOrder} from "./template.mjs";
import {verifiedVideo} from "./video.mjs";
import {refuseDetails} from "./details.mjs";
import {count} from "./messages.mjs";
import {$,el,notice,state} from "./ui.mjs";
import {updateErrorBar} from "./errorbar.mjs";
import {formChanged} from "./newlisting.mjs";
import {reviewChanged} from "./reviewstate.mjs";
import {isLocked} from "./drafts.mjs";
function photosChanged(images,target){
  // A hand-made order or classification must not be undone, and a review must be confirmed again.
  if(target.id==="photoList"){$("autoMediaOrder").checked=false;formChanged(true)}else{$("liveReviewConfirm").checked=false;reviewChanged()}
  photoList(images,target,true);updateErrorBar();
}
// Photos whose More part is open stay open when the list is drawn again.
const opened=new WeakSet();
export function photoList(images,target,editable){
  for(const n of target.querySelectorAll("img"))URL.revokeObjectURL(n.src);target.replaceChildren();
  for(let i=0;i<images.length;i++){
    const im=images[i],row=el("div",null,"photo"),picture=el("img"),name=el("span",(i===0?"First photo · ":"")+im.name);
    picture.src=URL.createObjectURL(im.blob);picture.alt=im.name;picture.draggable=false;row.append(picture,name);
    if(editable){
      const genuine=el("button","Real photo of this product","genuine"),more=el("details",null,"photo-more"),actions=el("div",null,"photo-actions");
      more.append(el("summary","More"));more.open=opened.has(im);more.ontoggle=()=>{more.open?opened.add(im):opened.delete(im)};
      genuine.type="button";genuine.title="Only for a real, unedited photograph of this product";genuine.setAttribute("aria-pressed",String(im.kind==="original"));
      genuine.onclick=()=>{im.kind=im.kind==="original"?"render":"original";photosChanged(images,target)};
      const select=el("select");select.setAttribute("aria-label","Photo type");
      for(const [v,l] of kinds){let opt=el("option",l);opt.value=v;select.append(opt)}
      select.value=im.kind;select.onchange=()=>{im.kind=select.value;photosChanged(images,target)};const kind=el("label","Photo type");kind.append(select);more.append(kind);
      if(target.id==="reviewPhotos"){
        const alt=el("input");alt.value=im.alt||"";alt.maxLength=MAX_ALT;alt.placeholder=altText(state.job.product,{...im,alt:""});alt.setAttribute("aria-label","Alt text for photo "+(i+1));
        // A draggable row would swallow text selection with the mouse.
        alt.onpointerdown=()=>{row.draggable=false};alt.onblur=()=>{row.draggable=true};
        alt.oninput=()=>{im.alt=alt.value;delete im.altBy};
        const text=el("label","Alt text for buyers who cannot see the photo");text.append(alt,el("small","Left empty, the grey text is sent."));more.append(text);
      }
      const first=el("button","Make first photo","secondary small first"),up=el("button","Move earlier","secondary small"),del=el("button","Remove","secondary small");
      first.type=up.type=del.type="button";first.disabled=up.disabled=i===0;del.setAttribute("aria-label","Remove "+im.name);
      first.onclick=()=>{moveItem(images,i,0);photosChanged(images,target)};
      up.onclick=()=>{moveItem(images,i,i-1);photosChanged(images,target)};
      del.onclick=()=>{images.splice(i,1);if(target.id==="reviewPhotos")reviewChanged();else formChanged(true);photoList(images,target,true);updateErrorBar()};actions.append(first,up);more.append(actions);row.append(genuine,del,more);
      row.draggable=true;
      row.ondragstart=e=>{e.dataTransfer.setData("text/era-photo",target.id+":"+i);e.dataTransfer.effectAllowed="move"};
      row.ondragover=e=>{if(e.dataTransfer.types.includes("text/era-photo"))e.preventDefault()};
      row.ondrop=e=>{const [from,index]=e.dataTransfer.getData("text/era-photo").split(":");if(from!==target.id)return;e.preventDefault();moveItem(images,Number(index),i);photosChanged(images,target)};
    }else row.append(el("small",[kinds.find(x=>x[0]===im.kind)?.[1]||im.kind,im.alt].filter(Boolean).join(" · ")));
    target.append(row)
  }
}
const resizedNote=n=>n?count(n,"large photo")+" resized. ":"";
export async function addFiles(files,replace=false){
  const selected=[...files].filter(f=>accepted.has(f.type));
  if(!selected.length)throw Error("Choose JPG, PNG or WebP photos.");
  await refuseDetails(selected,state.reference?.hash);
  const {images,resized}=await preparePhotos(selected,replace?[]:state.images);
  state.images=images;photoList(state.images,$("photoList"),true);formChanged(true);updateErrorBar();
  if(resized)notice(resizedNote(resized));
}
$("photos").onchange=async()=>{try{await addFiles($("photos").files)}catch(e){notice(e.message,true)}finally{$("photos").value=""}};
async function addReviewPhotos(chosen){
  const j=state.job;if(!j||isLocked(j))throw Error("This listing was already sent to Etsy. Change its photos there.");
  const files=[...chosen].filter(f=>accepted.has(f.type));if(!files.length)throw Error("Choose JPG, PNG or WebP photos.");
  await refuseDetails(files,j.product.detailsHash);
  const {images,resized}=await preparePhotos(files,j.product.images);
  j.product.images=images;photoList(images,$("reviewPhotos"),true);$("liveReviewConfirm").checked=false;reviewChanged();updateErrorBar();
  notice(resizedNote(resized)+"Photos added. Switch on Real photo of this product where it is true.");
}
$("reviewAddPhotos").onchange=async()=>{try{await addReviewPhotos($("reviewAddPhotos").files)}catch(e){notice(e.message,true)}finally{$("reviewAddPhotos").value=""}};
// Files dropped outside a photo area must not replace the panel with the image.
for(const type of ["dragover","drop"])window.addEventListener(type,e=>{if(e.dataTransfer?.types.includes("Files"))e.preventDefault()});
for(const [id,add] of [["photoDrop",addFiles],["reviewDrop",addReviewPhotos]]){
  const zone=$(id);
  zone.ondragover=e=>{if(!e.dataTransfer.types.includes("Files"))return;e.preventDefault();zone.classList.add("dragging")};
  zone.ondragleave=e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove("dragging")};
  zone.ondrop=async e=>{zone.classList.remove("dragging");if(!e.dataTransfer.files.length)return;e.preventDefault();try{await add(e.dataTransfer.files)}catch(err){notice(err.message,true)}};
}
$("sortNewPhotos").onclick=()=>{state.images=mediaOrder(state.images);photoList(state.images,$("photoList"),true);formChanged(true);notice("Photos sorted. Check the first photo and the order.");};
$("sortReviewPhotos").onclick=()=>{if(!state.job||isLocked(state.job))return;state.job.product.images=mediaOrder(state.job.product.images);photoList(state.job.product.images,$("reviewPhotos"),true);$("liveReviewConfirm").checked=false;reviewChanged();notice("Photos sorted. Check the first photo and the order.");};
$("newVideo").onchange=async()=>{try{state.video=await verifiedVideo($("newVideo").files[0]);$("newVideoName").textContent=state.video.name;formChanged(true)}catch(e){$("newVideo").value="";notice(e.message,true)}};
$("reviewVideo").onchange=async()=>{try{if(!state.job||isLocked(state.job))throw Error("This listing was already sent to Etsy. Change its video there.");state.job.product.video=await verifiedVideo($("reviewVideo").files[0]);$("reviewVideoName").textContent=state.job.product.video.name;$("liveReviewConfirm").checked=false;reviewChanged()}catch(e){notice(e.message,true)}finally{$("reviewVideo").value=""}};
$("removeVideo").onclick=()=>{if(!state.job||isLocked(state.job))return;state.job.product.video=null;$("reviewVideoName").textContent="No video";$("liveReviewConfirm").checked=false;reviewChanged()};
