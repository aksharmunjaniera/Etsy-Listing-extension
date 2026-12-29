// The Gemini key and the server key. Both are kept until Chrome closes. Only if the seller ticks "Remember on this computer"
// a copy is stored in this Chrome profile. The remembered copies are never part of a backup. Imports nothing.
const session=()=>chrome.storage.session,local=()=>chrome.storage.local;
const store=(name,value)=>value?local().set({[name]:value}):local().remove(name);
export async function loadGeminiKey(){
  const now=(await session().get("geminiKey")).geminiKey,kept=(await local().get("rememberedGeminiKey")).rememberedGeminiKey;
  return {key:now||kept||"",remembered:!!kept};
}
export async function saveGeminiKey(key,remember){await session().set({geminiKey:key});await store("rememberedGeminiKey",remember&&key)}
// A server key belongs to one server address and is never used for another one.
export async function loadServerKey(origin){
  const now=await session().get(["backendKey","backendKeyOrigin"]),kept=(await local().get("rememberedServerKey")).rememberedServerKey;
  const mine=(now.backendKeyOrigin||"http://127.0.0.1:8765")===origin&&now.backendKey,remembered=!!kept&&kept.origin===origin;
  return {key:mine||(remembered?kept.key:"")||"",remembered};
}
export async function saveServerKey(key,origin,remember){await session().set({backendKey:key,backendKeyOrigin:origin});await store("rememberedServerKey",remember&&key&&{key,origin})}
