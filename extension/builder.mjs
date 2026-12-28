import {PURITIES,COLOURS,OTHER_METALS,emptyChoices,hasChoices,choiceVariants} from "./variants.mjs";
import {categoryInfo} from "./categories.mjs";
const node=(tag,text="",props={})=>Object.assign(document.createElement(tag),{textContent:text},props);
// The one variation builder, used by New listing and Review. Nothing is ticked until the seller ticks it.
export function createBuilder(root,{usualSizes=()=>[],changed=()=>{}}={}){
  let choices=emptyChoices(),category="Other",lists={};
  const chips={},prices=node("div"),extras=node("details"),extraFields=node("div"),sizeTitle=node("strong"),total=node("p","",{className:"hint"}),usual=node("button","",{type:"button",className:"secondary small"}),shared=node("input","",{type:"checkbox"});
  const group=name=>chips[name]=node("div","",{className:"chips"});
  const adder=(name,label)=>{
    const row=node("div","",{className:"copyrow"}),field=node("input","",{maxLength:45,placeholder:label}),button=node("button","Add",{type:"button",className:"secondary"});
    field.setAttribute("aria-label",label);
    button.onclick=()=>{const value=field.value.trim();if(!value)return;if(!lists[name].includes(value))lists[name].push(value);if(!choices[name].includes(value))choices[name].push(value);field.value="";draw();changed()};
    field.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();button.click()}};
    row.append(field,button);return row;
  };
  const sharedLabel=node("label","",{className:"check"});sharedLabel.append(shared," One stock quantity shared by all variations");
  extras.append(node("summary","Extra charge per size (optional)"),extraFields);
  root.replaceChildren(node("p","Tick only options you really offer.",{className:"hint"}),
    node("strong","Gold purity"),group("purities"),node("strong","Gold colour"),group("colours"),node("strong","Other metals"),group("metals"),adder("metals","Other metal"),prices,
    sizeTitle,usual,group("sizes"),adder("sizes","Other size"),extras,sharedLabel,total);
  shared.onchange=()=>{choices.shared=shared.checked;changed()};
  usual.onclick=()=>{for(const size of usualSizes(category))if(!lists.sizes.includes(size))lists.sizes.push(size);choices.sizes=lists.sizes.filter(x=>usualSizes(category).includes(x));draw();changed()};
  function money(store,name,label){
    const line=node("label",label),input=node("input","",{type:"number",min:"0",step:"0.01",value:choices[store][name]||""});
    input.oninput=()=>{choices[store][name]=input.value;changed()};line.append(input);return line;
  }
  function fields(){
    prices.replaceChildren(...choices.purities.map(p=>money("prices",p,"Price for "+p+" gold")),...choices.metals.map(m=>money("prices",m,"Price for "+m)));
    extraFields.replaceChildren(...choices.sizes.map(s=>money("extras",s,"Extra charge for "+s)));extras.hidden=!choices.sizes.length;
    const mine=usualSizes(category);usual.hidden=!mine.length||mine.join()===choices.sizes.join();usual.textContent="Use my usual sizes: "+mine.join(", ");
    const metals=choices.purities.length*choices.colours.length+choices.metals.length,count=(metals||1)*(choices.sizes.length||1);
    total.textContent=hasChoices(choices)?[metals&&metals+" metal option"+(metals>1?"s":""),choices.sizes.length&&choices.sizes.length+" size"+(choices.sizes.length>1?"s":"")].filter(Boolean).join(" × ")+" = "+count+" variation"+(count>1?"s":""):"No variations ticked.";
  }
  function draw(){
    for(const [name,list] of Object.entries(lists))chips[name].replaceChildren(...list.map(value=>{
      const b=node("button",value,{type:"button",className:"secondary small"});b.setAttribute("aria-pressed",String(choices[name].includes(value)));
      b.onclick=()=>{const on=!choices[name].includes(value);choices[name]=list.filter(x=>x===value?on:choices[name].includes(x));b.setAttribute("aria-pressed",String(on));fields();changed()};
      return b;
    }));
    sizeTitle.textContent=categoryInfo(category).sizeName;shared.checked=choices.shared;fields();
  }
  function load(name,next=emptyChoices()){
    category=name;choices=structuredClone(next);const all=(base,own)=>[...new Set([...base,...own])];
    lists={purities:all(PURITIES,choices.purities),colours:all(COLOURS,choices.colours),metals:all(OTHER_METALS,choices.metals),sizes:all(categoryInfo(name).sizes,choices.sizes)};
    extras.open=Object.values(choices.extras).some(Boolean);draw();
  }
  load(category);
  return {load,value:()=>structuredClone(choices),
    // Sizes belong to a category; metals and their prices do not.
    setCategory:name=>load(name,{...choices,sizes:[],extras:{}}),
    build:product=>choiceVariants(choices,{...product,sizeName:categoryInfo(category).sizeName})};
}
