// Builds the existing "SKU | options | price | quantity" rows from ticked metals and sizes.
export const METAL_CHOICES=["14K Yellow Gold","14K Rose Gold","14K White Gold","18K Yellow Gold","18K Rose Gold","18K White Gold","Sterling Silver","Platinum"];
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
