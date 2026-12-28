// Photo intake and ordering. Large photos are resized, never classified as genuine automatically.
const MB=1024*1024;
export const MAX_PHOTOS=20,MAX_PHOTO=8*MB,MAX_TOTAL=30*MB;
// Alt text: what the seller or the AI wrote, otherwise a plain text from the product name and the photo type.
export const MAX_ALT=250;
const cleanAlt=text=>String(text||"").replace(/\s+/g," ").trim().slice(0,MAX_ALT);
export function altText(product,image){
  if(cleanAlt(image.alt))return cleanAlt(image.alt);
  const file=String(image.name||"").toLowerCase(),colour=/(yellow|white|rose)[ _-]*gold/.exec(file)?.[1];
  let text=String(product.name||"").trim();
  if(colour&&!text.toLowerCase().includes(colour))text+=" in "+colour+" gold";
  if(image.kind==="packaging")text="Packaging of "+text;
  else if(/\bfaq|frequently.asked/.test(file))text="Questions and answers about "+text;
  return cleanAlt(text);
}
// New AI texts replace earlier AI texts, never the seller's own words. The photos may have changed meanwhile.
export function applyAltTexts(images,sent,altTexts=[]){
  sent.slice(0,altTexts.length).forEach((photo,i)=>{
    const image=images.find(x=>x.name===photo.name&&x.blob?.size===photo.blob?.size);
    if(!image||image.alt&&image.altBy!=="ai")return;
    if(altTexts[i])Object.assign(image,{alt:altTexts[i],altBy:"ai"});else{delete image.alt;delete image.altBy}
  });
  return images;
}
export function moveItem(list,from,to){
  if(from===to||![from,to].every(n=>Number.isInteger(n)&&n>=0&&n<list.length))return list;
  list.splice(to,0,...list.splice(from,1));return list;
}
export function fittedSize(width,height,longest){
  const scale=Math.min(1,longest/Math.max(width,height));
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))];
}
export async function resizePhoto(file,limit){
  const bitmap=await createImageBitmap(file);
  try{
    for(const longest of [3000,2400,2000,1600]){
      const [width,height]=fittedSize(bitmap.width,bitmap.height,longest),canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext("2d");
      ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);
      const blob=await canvas.convertToBlob({type:"image/jpeg",quality:0.9});
      if(blob.size<=limit)return new File([blob],file.name.replace(/\.[^.]*$/,"")+".jpg",{type:"image/jpeg"});
    }
  }finally{bitmap.close()}
  throw Error(file.name+" could not be resized enough. Use a smaller photo.");
}
async function checkImage(file){(await createImageBitmap(file)).close()}
// Returns the existing photos plus the new ones, or throws without changing anything.
export async function preparePhotos(files,existing=[],{resize=resizePhoto,check=checkImage}={}){
  if(existing.length+files.length>MAX_PHOTOS)throw Error("20 photos maximum per product.");
  const used=existing.reduce((n,i)=>n+i.blob.size,0),crowded=used+files.reduce((n,f)=>n+f.size,0)>MAX_TOTAL;
  const added=[];let resized=0;
  for(const file of files){
    if(!file.size||file.size>60*MB)throw Error(file.name+" is too large or empty.");
    const limit=crowded?1.4*MB:MAX_PHOTO;
    let ready=file;
    if(file.size>limit){ready=await resize(file,limit);resized++}else await check(file);
    added.push({name:ready.name,mime:ready.type,blob:ready,kind:"render"});
  }
  const images=[...existing,...added];
  if(images.reduce((n,i)=>n+i.blob.size,0)>MAX_TOTAL)throw Error("30 MB maximum per product.");
  return {images,resized};
}
