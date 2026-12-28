// Local-only bounded recent error history; no credentials or full product payload storage.
const key="eraRecentErrors";
export async function loadErrors(){let r=await chrome.storage.local.get(key);return Array.isArray(r[key])?r[key]:[]}
export async function recordError(message,section="workspace",sku=""){
  const text=String(message||"Unknown error").slice(0,1200);
  let list=await loadErrors();
  if(list[0]?.message===text&&list[0]?.section===section&&list[0]?.sku===sku)return;
  await chrome.storage.local.set({[key]:[{message:text,section,sku:String(sku||"").slice(0,80),time:Date.now()},...list].slice(0,30)});
}
export async function clearErrorHistory(){await chrome.storage.local.remove(key)}
