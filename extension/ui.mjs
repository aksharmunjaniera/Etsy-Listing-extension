// What every part of the panel shares: element access, the panel state and messages. Imports nothing from the other parts, so it is ready first.
import {MODELS} from "./ai.mjs";
import {explain} from "./messages.mjs";
export const $=id=>document.getElementById(id),el=(tag,text,cls)=>{let n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n};
export const state={images:[],job:null,mode:"mock",model:MODELS[0].id,photoDetail:"",consent:false,key:"",busy:false,photosUrls:[],saleDefaults:{},backendKey:"",backendOrigin:"http://127.0.0.1:8765",etsyDefaults:{mapping:{}},etsyStatus:null,templates:[],preset:null,names:{},usualSizes:{},tried:false,typed:false,auto:false,reference:null,details:null,hand:[],jobErrors:[],reviewIssues:[],submitting:false,writing:false,queue:false,settingsReady:false};
export function currentPage(){return document.querySelector(".page:not([hidden])")?.id||"home"}
let noticeTimer=0;
$("noticeClose").onclick=()=>{$("notice").hidden=true};
// The button that leads to the place where a problem is solved, and the original text for support.
function problemParts({action,detail}){
  const parts=[];
  if(action){const b=el("button",action.label,"secondary small");b.type="button";b.onclick=()=>window.dispatchEvent(new CustomEvent("era-go",{detail:action}));parts.push(b)}
  if(detail){const d=el("details");d.append(el("summary","Technical details"),el("small",detail));parts.push(d)}
  return parts;
}
// Shows a stored or new error in plain words.
export function showProblem(box,message){
  box.hidden=!message;box.replaceChildren();if(!message)return;
  const found=explain(message);box.append(el("p",found.text),...problemParts(found));
}
// The one place for a new message. An error stays until it is closed, is announced at once and is kept in the history.
export function notice(text,err=false,record=err){
  const found=err?explain(text):{text};
  clearTimeout(noticeTimer);$("notice").hidden=false;$("noticeText").textContent=found.text;$("noticeMore").replaceChildren(...problemParts(found));
  $("notice").className=err?"error":"";$("notice").setAttribute("role",err?"alert":"status");
  if(!err)noticeTimer=setTimeout(()=>{$("notice").hidden=true},8000);
  if(record)window.dispatchEvent(new CustomEvent("era-problem",{detail:text}));
}
// Runs the work of a button. The button says what is happening, cannot be clicked twice, and a failure is shown.
export async function busy(button,label,work){
  if(button.disabled)return;
  const before=button.textContent;button.disabled=true;button.textContent=label;button.setAttribute("aria-busy","true");
  try{return await work()}catch(e){notice(e.message,true)}
  finally{button.disabled=false;button.textContent=before;button.removeAttribute("aria-busy")}
}
export function showSaveState(text){$("saveState").textContent=text;$("saveState").hidden=!text}
export const statusClass=s=>["simulated","prepared","etsy_created"].includes(s)?"good":s==="error"?"bad":s==="review"?"warn":"";
// Without an ID the product is still being written, so the bar moves.
export function showGeneration(text,id=""){
  $("generation").hidden=!text;$("generationText").textContent=text;$("generationBar").hidden=!!id;$("generationOpen").hidden=!id;$("generation").dataset.job=id;
}
export const viewing=id=>!$("review").hidden&&state.job?.id===id;
