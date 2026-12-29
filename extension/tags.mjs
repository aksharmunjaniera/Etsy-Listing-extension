import {tagCharacters} from "./logic.mjs";
export const splitTags=text=>String(text||"").split(/[,;\n]/).map(t=>t.trim()).filter(Boolean);
export const tagWrong=(tag,i,all)=>tag.length>20||!tagCharacters(tag)||all.findIndex(t=>t.toLowerCase()===tag.toLowerCase())!==i;
// Tags as chips. The text area stays the stored list, so typing there and using the chips give the same result.
export function tagEditor({list,input,counter,add,source}){
  let editing=-1;
  const tags=()=>source.value.split("\n").map(t=>t.trim()).filter(Boolean);
  const write=next=>{source.value=next.join("\n");source.dispatchEvent(new Event("input",{bubbles:true}))};
  function count(){const n=input.value.trim().length;counter.textContent=n+"/20";counter.classList.toggle("over",n>20);add.textContent=editing<0?"Add":"Change"}
  function draw(){
    const all=tags();if(editing>=all.length)editing=-1;
    list.replaceChildren(...all.map((tag,i)=>{
      const chip=document.createElement("span"),edit=document.createElement("button"),size=document.createElement("small"),del=document.createElement("button");
      chip.className="tag"+(tagWrong(tag,i,all)?" bad":"")+(i===editing?" editing":"");
      edit.type=del.type="button";edit.disabled=del.disabled=source.readOnly;size.textContent=tag.length;edit.append(tag+" ",size);edit.setAttribute("aria-label","Edit tag "+tag+", "+tag.length+" of 20 characters");
      del.textContent="×";del.setAttribute("aria-label","Remove tag "+tag);
      // Without this, leaving the input would redraw the chips before the click arrives.
      edit.onmousedown=del.onmousedown=e=>e.preventDefault();
      edit.onclick=()=>{commit();const now=tags().indexOf(tag);if(now<0)return;editing=now;input.value=tag;draw();input.focus()};
      del.onclick=()=>{stop();write(tags().filter((_,n)=>n!==i))};
      chip.append(edit,del);return chip;
    }));count();
  }
  function stop(){editing=-1;input.value=""}
  function commit(){
    const typed=splitTags(input.value),next=tags(),at=editing;stop();
    if(!typed.length){draw();return}
    if(at<0)next.push(...typed);else next.splice(at,1,...typed);
    write(next);
  }
  input.oninput=e=>{e.stopPropagation();count()};
  input.onkeydown=e=>{if(e.key==="Enter"||e.key===","){e.preventDefault();commit()}else if(e.key==="Escape"){stop();draw()}};
  input.onpaste=e=>{const text=e.clipboardData.getData("text");if(splitTags(text).length>1){e.preventDefault();input.value+=text;commit()}};
  input.onblur=()=>{if(input.value)commit()};
  add.onclick=()=>{commit();input.focus()};
  return {draw,clear(){stop();draw()}};
}
