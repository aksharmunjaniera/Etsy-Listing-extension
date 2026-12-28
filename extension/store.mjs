const DB="era-listing-sidepanel-v02";
let dbPromise;
function connect(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    let req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{const store=req.result.createObjectStore("jobs",{keyPath:"id"});store.createIndex("sku","skuNorm",{unique:true})};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
  });return dbPromise
}
async function transaction(mode,fn){
  let db=await connect();
  return new Promise((resolve,reject)=>{
    let tx=db.transaction("jobs",mode),store=tx.objectStore("jobs"),req;
    try{req=fn(store)}catch(e){tx.abort();reject(e);return}
    tx.oncomplete=()=>resolve(req?.result);
    tx.onabort=tx.onerror=()=>reject(tx.error||req?.error||Error("Local storage transaction failed"));
  })
}
export const get=id=>transaction("readonly",s=>s.get(id));
export const list=()=>transaction("readonly",s=>s.getAll());
export const put=job=>transaction("readwrite",s=>s.put({...job,updated:Date.now()}));
export const add=job=>transaction("readwrite",s=>s.add({...job,skuNorm:job.product.sku.toLowerCase(),updated:Date.now()}));
// Changes the newest stored copy in one transaction, so two writers cannot undo each other. Returns nothing if it was deleted.
export async function update(id,change){
  let saved;
  await transaction("readwrite",s=>{const req=s.get(id);req.onsuccess=()=>{if(!req.result)return;saved=req.result;change(saved);saved.updated=Date.now();s.put(saved)};return req});
  return saved;
}
export const remove=id=>transaction("readwrite",s=>s.delete(id));
export async function summaries(){
  const db=await connect();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("jobs","readonly"),request=tx.objectStore("jobs").openCursor(),rows=[];
    request.onsuccess=()=>{const c=request.result;if(!c)return;const j=c.value;rows.push({id:j.id,sku:j.product.sku,name:j.product.name,status:j.status,updated:j.updated,error:j.error,photoCount:j.product.images.length,etsyJob:j.etsyJob&&{id:j.etsyJob.id,status:j.etsyJob.status}});c.continue()};
    tx.oncomplete=()=>resolve(rows.sort((a,b)=>b.updated-a.updated));tx.onerror=()=>reject(tx.error)
  })
}
