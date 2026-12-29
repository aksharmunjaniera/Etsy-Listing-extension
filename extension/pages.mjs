// Navigation between the pages of the panel.
import {$,currentPage,showSaveState} from "./ui.mjs";
import {updateErrorBar} from "./errorbar.mjs";
import {refresh,syncDrafts} from "./home.mjs";
import {applyDefault} from "./newlisting.mjs";
import {renderFolders} from "./folders.mjs";
import {showQueue} from "./queue.mjs";
import {flushReview} from "./reviewstate.mjs";
import {openNextStep} from "./settings.mjs";
import {showListings} from "./update.mjs";
export function page(id){flushReview();showSaveState("");if(id!==currentPage()){$("errorBar").open=false;scrollTo(0,0)}document.querySelectorAll(".page").forEach(e=>e.hidden=e.id!==id);document.querySelectorAll("nav button").forEach(e=>{e.classList.toggle("selected",e.dataset.page===id);if(e.dataset.page===id)e.setAttribute("aria-current","page");else e.removeAttribute("aria-current")});$("notice").hidden=true;if(id==="home"){refresh();syncDrafts()}if(id==="bulk")renderFolders();if(id==="new")applyDefault();if(id==="listings")showListings();showQueue();if(id==="settings")openNextStep();updateErrorBar();}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>page(b.dataset.page)));
$("full").onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("index.html")});
