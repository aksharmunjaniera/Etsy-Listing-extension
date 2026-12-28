// Generates waiting products one after another. The waiting list is stored with the products, so it survives closing the panel.
import * as db from "./store.mjs";
import {$,currentPage,notice,state} from "./ui.mjs";
import {run} from "./generate.mjs";
let stopping=false;
const waiting=async()=>(await db.summaries()).filter(j=>j.status==="queued").sort((a,b)=>(a.first||Infinity)-(b.first||Infinity)||a.created-b.created);
export function aiProblem(){return state.mode==="gemini"&&(!state.key||!state.consent)?"Set your Gemini API key and consent in Settings.":""}
export async function showQueue(){
  const rows=await waiting().catch(()=>[]),n=rows.length;
  // A single product of New listing is on its way already and needs no queue.
  $("queueBox").hidden=!["home","bulk"].includes(currentPage())||!n&&!state.queue||!state.queue&&state.busy;
  $("queueText").textContent=stopping&&state.queue?"Stopping after the current product…":n+" product"+(n===1?" waits":"s wait")+" for generation";
  $("queueRun").textContent=state.queue?"Stop":"Continue";$("queueRun").disabled=stopping&&state.queue;
  window.dispatchEvent(new Event("era-queue"));
}
export async function runQueue(){
  if(state.queue)return;
  if(aiProblem()){notice(aiProblem(),true);return}
  // A product is tried once per run, also when its new status could not be stored.
  state.queue=true;stopping=false;const tried=new Set();let failed=0,ready=0,message="";
  try{
    for(;;){
      if(state.busy&&!stopping){await new Promise(done=>setTimeout(done,500));continue}
      await showQueue();if(stopping)break;
      const next=(await waiting()).find(j=>!tried.has(j.id+":"+(j.first||"")));if(!next)break;
      tried.add(next.id+":"+(next.first||""));
      const job=await db.get(next.id);if(job?.status!=="queued")continue;
      if(!await run(job,true)){ready++;failed=0}
      else if(++failed===3){message="Generation stopped after 3 failures in a row. The error center names the cause. The other products still wait.";break}
    }
  }catch(e){message="Generation stopped: "+e.message}
  finally{state.queue=stopping=false;await showQueue()}
  if(message)notice(message,true);else if(ready)notice(ready+" product"+(ready===1?" is":"s are")+" ready. Open them from Overview, then use Next to review.");
}
$("queueRun").onclick=()=>{if(state.queue){stopping=true;showQueue()}else runQueue()};
