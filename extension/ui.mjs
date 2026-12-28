// What every part of the panel shares: element access, the panel state and messages. Imports nothing from the other parts, so it is ready first.
import {MODELS} from "./ai.mjs";
export const $=id=>document.getElementById(id),el=(tag,text,cls)=>{let n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n};
export const state={images:[],job:null,mode:"mock",model:MODELS[0].id,photoDetail:"",consent:false,key:"",busy:false,photosUrls:[],saleDefaults:{},backendKey:"",backendOrigin:"http://127.0.0.1:8765",etsyDefaults:{mapping:{}},etsyStatus:null,templates:[],preset:null,names:{},usualSizes:{},tried:false,typed:false,auto:false,reference:null,details:null,hand:[],jobErrors:[],reviewIssues:[],submitting:false,writing:false,queue:false,settingsReady:false};
export function currentPage(){return document.querySelector(".page:not([hidden])")?.id||"home"}
let noticeTimer=0;
$("noticeClose").onclick=()=>{$("notice").hidden=true};
export function notice(text,err=false,record=err){
  clearTimeout(noticeTimer);$("notice").hidden=false;$("noticeText").textContent=text;$("notice").className=err?"error":"";
  if(!err)noticeTimer=setTimeout(()=>{$("notice").hidden=true},8000);
  if(record)window.dispatchEvent(new CustomEvent("era-problem",{detail:text}));
}
export function showSaveState(text){$("saveState").textContent=text;$("saveState").hidden=!text}
export const statusClass=s=>["simulated","prepared","etsy_created"].includes(s)?"good":s==="error"?"bad":s==="review"?"warn":"";
export function showGeneration(text,id=""){
  $("generation").hidden=!text;$("generationText").textContent=text;$("generationOpen").hidden=!id;$("generation").dataset.job=id;
}
export const viewing=id=>!$("review").hidden&&state.job?.id===id;
