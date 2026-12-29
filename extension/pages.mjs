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
// An open product belongs to Products, so that menu entry stays marked in Review.
function showMenu(id){
  for(const b of document.querySelectorAll("nav button")){
    const mine=b.dataset.page===(id==="review"?"home":id);b.classList.toggle("selected",mine);
    if(mine)b.setAttribute("aria-current",id==="review"?"true":"page");else b.removeAttribute("aria-current");
  }
}
export function page(id){flushReview();showSaveState("");if(id!==currentPage()){$("errorBar").open=false;scrollTo(0,0)}document.querySelectorAll(".page").forEach(e=>e.hidden=e.id!==id);showMenu(id);$("notice").hidden=true;if(id==="home"){refresh();syncDrafts()}if(id==="bulk")renderFolders();if(id==="new")applyDefault();if(id==="listings")showListings();showQueue();if(id==="settings")openNextStep();updateErrorBar();}
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>page(b.dataset.page)));
$("full").onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("index.html")});
