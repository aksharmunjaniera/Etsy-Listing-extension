// Builds the stored product from a filled form or from a product folder. No page access.
import {categoryInfo,categoryLabel,categoryNames} from "./categories.mjs";
import {autofillSaleDetails,parseVariants,validateProduct} from "./logic.mjs";
import {mergeFacts} from "./details.mjs";
import {applyVariantSku,presetChoices} from "./presets.mjs";
import {OTHER_METALS,choiceVariants,emptyChoices,hasChoices} from "./variants.mjs";
const trim=x=>String(x??"").trim();
// Used by New listing and by the folder queue, so both create the same product.
export function buildJob({product,sale={},saleDefaults={},choices=emptyChoices(),rows={},defaults={},etsy={},taxonomy=""}){
  validateProduct(product);
  const details=autofillSaleDetails(saleDefaults,sale),variants=trim(rows.variants),dimensions=trim(rows.dimensions);
  if(hasChoices(choices)){
    if(variants)throw Error("Use either the ticked variations or the typed rows, not both.");
    const built=choiceVariants(choices,{sku:product.sku,basePrice:details.price,quantity:details.quantity,sizeName:categoryInfo(product.category).sizeName});
    Object.assign(details,{dimensions:built.dimensions,variants:built.variants,price:built.price,sharedQuantity:built.shared});
  }else if(variants||dimensions){
    Object.assign(details,{dimensions,variants:applyVariantSku(variants,product.sku),sharedQuantity:!!rows.shared});parseVariants(details.variants,details.dimensions);
  }
  const settings={...defaults,...etsy};
  return {id:crypto.randomUUID(),product,status:"queued",result:null,details,etsyDetails:{...settings,taxonomy_id:taxonomy||settings.taxonomy_id,confirm:false},created:Date.now()};
}
// CSV as Excel and Google Sheets write it: comma, semicolon or tab, quoted fields, any line ending.
export function parseCsv(text){
  text=String(text).replace(/^\uFEFF/,"");
  const first=text.split(/\r?\n/,1)[0],delimiter=[",",";","\t"].sort((a,b)=>first.split(b).length-first.split(a).length)[0],rows=[[]];
  let field="",quoted=false;
  const add=()=>{rows.at(-1).push(field.trim());field=""};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c!=='"')field+=c;else if(text[i+1]==='"'){field+='"';i++}else quoted=false}
    else if(c==='"'&&!field.trim()){quoted=true;field=""}
    else if(c===delimiter)add();
    else if(c==="\n"){add();rows.push([])}
    else if(c!=="\r")field+=c;
  }
  add();if(quoted)throw Error("The CSV has a text that starts with a quotation mark and never ends.");
  return {delimiter,rows:rows.filter(r=>r.some(Boolean))};
}
const columns={sku:"sku",name:"name","product name":"name",category:"category",price:"price",quantity:"quantity",qty:"quantity",facts:"facts",specifications:"facts","product specifications":"facts",materials:"materials",template:"template"};
// Prices and facts per SKU. A wrong number stops only its own product.
export function readSheet(text,metals=[]){
  const {delimiter,rows}=parseCsv(text);if(rows.length<2)throw Error("The CSV needs a heading row and at least one product row.");
  const named=new Map([...OTHER_METALS,...metals].map(m=>[m.toLowerCase(),m])),unused=[];
  const heads=rows[0].map(head=>{
    const key=head.toLowerCase().replace(/\s+/g," "),metal=key.replace(/^price (for )?/,"");
    if(columns[key])return {field:columns[key]};
    if(/^\d+ ?k( gold)?$/.test(metal))return {metal:metal.match(/^\d+/)[0]+"K"};
    if(named.has(metal))return {metal:named.get(metal)};
    if(head)unused.push(head);return {};
  });
  if(!heads.some(h=>h.field==="sku"))throw Error("The CSV needs a column named sku.");
  const products=new Map(),problems=[];
  rows.slice(1).forEach((cells,i)=>{
    const row={prices:{},problems:[]};
    heads.forEach((h,n)=>{
      let value=cells[n]||"";if(!value||!h.field&&!h.metal)return;
      if(h.metal||h.field==="price"){
        if(delimiter!==","&&/^\d+,\d{1,2}$/.test(value))value=value.replace(",",".");
        if(!/^\d+(\.\d{1,2})?$/.test(value)||!(Number(value)>0))row.problems.push("CSV: the price \""+value.slice(0,30)+"\" must be a plain number such as 1299.50.");
      }
      if(h.field==="quantity"&&!(/^\d{1,3}$/.test(value)&&Number(value)>0))row.problems.push("CSV: the quantity must be a whole number from 1-999.");
      if(h.metal)row.prices[h.metal]=value;else row[h.field]=value;
    });
    if(!row.sku){problems.push("Row "+(i+2)+" has no SKU.");return}
    const key=row.sku.toLowerCase();
    if(products.has(key))products.get(key).problems.push("CSV: this SKU has more than one row.");else products.set(key,row);
  });
  return {products,problems,unused};
}
export function sampleSheet(skus=[]){
  const quote=x=>/[",\n]/.test(x)?'"'+x.replaceAll('"','""')+'"':x;
  return "\uFEFF"+[["sku","name","price","quantity","facts","materials","template","14K","18K","Platinum"],...skus.map(sku=>[sku,...Array(9).fill("")])].map(r=>r.map(quote).join(",")).join("\r\n")+"\r\n";
}
// Adds what the product details image states. The CSV was filled in for this product by hand, so it wins.
export function addDetails(sku,row={},found){
  const problems=[...row.problems||[]],own=found.form.sku,plain=x=>x.toLowerCase().replace(/[^\p{L}\p{Nd}]/gu,"");
  if(own&&plain(own)!==plain(sku))problems.push("The details image shows the SKU "+own+". Rename the folder, or check that the image belongs to this product.");
  const filled=Object.fromEntries(Object.entries(row).filter(([,v])=>v!==""&&v!=null)),form={...found.form};
  if(Object.keys(row.prices||{}).length)delete form.price;
  return {...form,...filled,prices:{...found.choices?.prices,...row.prices},imageFacts:found.facts,imageChoices:found.choices,problems};
}
// Joins template, CSV row and folder name. The template gives what is the same for all products, the CSV what differs.
export function planFolder({sku,row={},template=null,templates=[]}){
  const problems=[...row.problems||[]];
  if(row.template){const found=templates.find(t=>t.name.toLowerCase()===row.template.toLowerCase());if(found)template=found;else problems.push("CSV: there is no template named \""+row.template+"\".")}
  const preset=template?.preset||{},read=template?presetChoices(preset):{choices:row.imageChoices||emptyChoices()},choices=structuredClone(read?.choices||emptyChoices()),prices=Object.entries(row.prices||{});
  const wanted=trim(row.category).toLowerCase(),category=wanted?categoryNames.find(n=>[n,categoryLabel(n)].some(x=>x.toLowerCase()===wanted)):preset.category;
  if(wanted&&!category)problems.push("Unknown category \""+row.category+"\".");
  else if(!category)problems.push("Choose a template, or add a category column to the CSV. A product details image can state it too.");
  const ownPrices=!read||choices.purities.length+choices.metals.length>0;
  if(row.price&&ownPrices)problems.push("There are prices per metal already, so the single price "+row.price+" would be ignored. Use CSV columns such as 14K.");
  for(const [metal,price] of prices){
    if(choices.purities.includes(metal)||choices.metals.includes(metal))choices.prices[metal]=price;
    else problems.push("There is a price for "+metal+", but the template does not offer "+metal+".");
  }
  // Etsy settings of a template belong to its category.
  const same=category===preset.category;if(template&&category&&!same)problems.push("The category "+category+" differs from the category of the template.");
  return {problems,product:{sku,name:row.name||trim(preset.name),category:category||"",facts:[mergeFacts(preset.facts,row.imageFacts||[]),row.facts].filter(Boolean).join("\n"),materials:row.materials||trim(preset.materials)},
    sale:{price:row.price||trim(preset.price),quantity:row.quantity||trim(read?.quantity||preset.quantity),production:preset.production,shipping:preset.shipping},
    choices,rows:read?{}:{dimensions:preset.dimensions,variants:preset.variants,shared:preset.sharedQuantity},etsy:same?{...preset.etsy}:{}};
}
// Everything that can be checked before the photos are read.
export function folderProblems(plan,photos,context){
  // Before the details image is read, only what it cannot change is checked.
  const problems=context.unread?[...context.unread.problems||[],...(/^[\w.-]{1,80}$/.test(plan.product.sku)?[]:["Enter a valid SKU as the folder name (letters, numbers, dots, underscores or hyphens)."])]:[...plan.problems];
  if(!photos)problems.push("No JPG, PNG or WebP photos.");else if(photos>20)problems.push(photos+" photos. Etsy accepts at most 20.");
  if(context.unread||!plan.product.category)return problems;
  try{buildJob({...plan,...context,product:{...plan.product,images:[{mime:"image/png",kind:"render",blob:{size:1}}]}})}catch(e){problems.push(...e.message.split("\n"))}
  return problems;
}
