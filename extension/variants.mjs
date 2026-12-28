import {parseVariants} from "./logic.mjs";
// Builds the existing "SKU | options | price | quantity" rows from ticked metals and sizes.
export const PURITIES=["9K","10K","14K","18K","22K"],COLOURS=["Yellow Gold","Rose Gold","White Gold"],OTHER_METALS=["Sterling Silver","Platinum"];
const known={"Sterling Silver":"SS","Platinum":"PT"};
function metalCode(name){
  const gold=name.match(/^(\d+K) (Yellow|Rose|White) Gold$/);
  return gold?gold[1]+gold[2][0]+"G":known[name]||name.replace(/[^A-Za-z0-9]+/g,"").slice(0,8).toUpperCase();
}
const sizeCode=name=>name.replace(/^US /,"").replace(/[^A-Za-z0-9.]+/g,"");
export function buildVariants({sku,metals=[],sizes=[],prices={},extras={},basePrice="",quantity,sizeName="Size"}){
  if(!metals.length&&!sizes.length)throw Error("Tick at least one metal or size.");
  if([...metals,...sizes].some(x=>/[\/|\n]/.test(x)||x.length>45))throw Error("Option names must be 45 characters or fewer, without / or |.");
  if(!/^\d+$/.test(String(quantity))||Number(quantity)<1||Number(quantity)>999)throw Error("Enter a quantity from 1-999 for each variation.");
  const count=(metals.length||1)*(sizes.length||1);
  if(count>400)throw Error(count+" combinations. Etsy allows at most 400 with their own price or SKU.");
  const base=String(sku).trim().replace(/-(?:14K|18K)-(?:YG|RG|WG)$/i,""),rows=[],skus=new Set();
  let lowest=Infinity;
  for(const metal of metals.length?metals:[""])for(const size of sizes.length?sizes:[""]){
    const start=Number(metal?prices[metal]:basePrice),extra=Number(extras[size]||0),price=Math.round((start+extra)*100)/100;
    if(!(start>0))throw Error("Enter a price"+(metal?" for "+metal:" in the Price field")+".");
    if(!(extra>=0))throw Error("Size surcharges must be zero or more.");
    const id=[base,metal&&metalCode(metal),size&&sizeCode(size)].filter(Boolean).join("-");
    if(!/^[\w.-]{1,80}$/.test(id)||skus.has(id.toLowerCase()))throw Error("Variant SKU "+id+" is too long or repeated. Shorten the base SKU or rename the option.");
    skus.add(id.toLowerCase());lowest=Math.min(lowest,price);
    rows.push(id+" | "+[metal,size].filter(Boolean).join(" / ")+" | "+price+" | "+quantity);
  }
  return {dimensions:[metals.length&&"Material",sizes.length&&sizeName].filter(Boolean).join(", "),variants:rows.join("\n"),price:String(lowest),count};
}
// Builder choices. Prices belong to a purity ("14K") or another metal ("Platinum"), extras to a size.
export const emptyChoices=()=>({purities:[],colours:[],metals:[],sizes:[],prices:{},extras:{},shared:false});
export const hasChoices=c=>["purities","colours","metals","sizes"].some(k=>c?.[k]?.length);
export function choiceVariants(c,{sku,basePrice,quantity,sizeName}){
  if(!c.purities.length!==!c.colours.length)throw Error(c.colours.length?"Tick at least one gold purity.":"Tick at least one gold colour.");
  const prices={...c.prices},metals=[];
  for(const purity of c.purities){
    if(!(Number(c.prices[purity])>0))throw Error("Enter a price for "+purity+" gold.");
    for(const colour of c.colours){const name=purity+" "+colour;metals.push(name);prices[name]=c.prices[purity]}
  }
  return {...buildVariants({sku,metals:[...metals,...c.metals.filter(m=>!metals.includes(m))],sizes:c.sizes,prices,extras:c.extras,basePrice,quantity,sizeName}),shared:!!c.shared};
}
// Reads saved rows back into builder choices. Returns null when the builder could not produce the same options and prices.
export function readVariants(dimensions,variants,shared=false){
  let plan;try{plan=parseVariants(variants,dimensions)}catch{return null}
  const {rows,dimensions:dims}=plan,metal=dims[0]==="Material",hasSize=dims.length===(metal?2:1);
  if(!rows.length||dims.length>2||!metal&&dims.length>1)return null;
  const metalOf=r=>metal?r.values[0]:"",sizeOf=r=>hasSize?r.values.at(-1):"",key=r=>JSON.stringify([r.values,r.price,r.quantity]);
  const metals=[...new Set(rows.map(metalOf))],sizes=[...new Set(rows.map(sizeOf))],lowest=list=>Math.min(...list.map(r=>r.price));
  const wanted=rows.map(key).sort().join(),quantity=String(rows[0].quantity),base=lowest(rows.filter(r=>metalOf(r)===metals[0]));
  // First as purities and colours, then as separate metals with their own prices.
  for(const grouped of metal?[true,false]:[false]){
    const c={...emptyChoices(),shared:!!shared,sizes:hasSize?sizes:[]};
    for(const size of c.sizes){const extra=Math.round((rows.find(r=>metalOf(r)===metals[0]&&sizeOf(r)===size)?.price-base)*100)/100;if(extra>0)c.extras[size]=String(extra)}
    for(const name of metal?metals:[]){
      const purity=grouped&&PURITIES.find(p=>name.startsWith(p+" ")&&COLOURS.includes(name.slice(p.length+1)));
      c.prices[purity||name]=String(lowest(rows.filter(r=>metalOf(r)===name)));
      if(!purity)c.metals.push(name);
    }
    if(grouped){c.purities=PURITIES.filter(p=>c.prices[p]);c.colours=COLOURS.filter(x=>metals.some(m=>PURITIES.some(p=>m===p+" "+x)))}
    try{
      const built=choiceVariants(c,{sku:"X",basePrice:String(base),quantity,sizeName:"Size"});
      if(parseVariants(built.variants,built.dimensions).rows.map(key).sort().join()===wanted)return {choices:c,quantity};
    }catch{/* Not a complete grid. */}
  }
  return null;
}
