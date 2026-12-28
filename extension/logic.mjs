import {categoryNames} from "./categories.mjs";
export const kinds=[["original","Genuine unedited photograph"],["render","CAD render"],["edited","Edited product photograph"],["generated","AI lifestyle image"],["packaging","Packaging photograph"]];
export const accepted=new Set(["image/jpeg","image/png","image/webp"]);
export const allowedCategories=categoryNames;
export const modes=["mock","gemini"];
const trim=x=>String(x??"").trim();
const issue=(field,message)=>({field,message});
function requireNone(issues){if(issues.length){const error=Error(issues.map(i=>i.message).join("\n"));error.issues=issues;throw error}}
// Etsy's published character rules. tests/listing-rules.json checks that backend/server.py applies the same ones.
export function titleProblem(title){
  if(/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u.test(title))return "Title contains a character Etsy does not allow: "+title.match(/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}™©®]/u)[0];
  const repeated=[..."%:&+"].filter(c=>title.split(c).length>2);
  return repeated.length?"Etsy allows "+repeated.join(" ")+" only once in a title.":"";
}
export function repairTitle(title){
  const seen=new Set(),words={"%":" percent","&":" and ","+":" and ",":":" -"};
  return String(title).replace(/[^\p{L}\p{Nd}\p{P}\p{Sm}\p{Zs}\s™©®]/gu," ").replace(/[%:&+]/g,c=>seen.has(c)?words[c]:(seen.add(c),c)).replace(/\s+/gu," ").trim();
}
export const tagCharacters=tag=>!/[^\p{L}\p{Nd}\p{Zs}\-'™©®]/u.test(tag);
export function materialsProblem(materials){
  for(const entry of String(materials||"").split(",")){
    if(!entry.trim())continue;
    const value=entry.replace(/\p{Pd}/gu," ").trim();
    if(!value||/[^\p{L}\p{Nd}\s]/u.test(value))return "Material \""+entry.trim().slice(0,60)+"\": use only letters, numbers and spaces, with commas between materials.";
  }
  return "";
}
export function productIssues(p={}){
  let out=[];
  if(!/^[\w.-]{1,80}$/.test(trim(p.sku)))out.push(issue("sku","Enter a valid SKU (letters, numbers, dots, underscores or hyphens)."));
  if(!trim(p.name)||trim(p.name).length>180)out.push(issue("name","Enter a product name of 1–180 characters."));
  if(!trim(p.facts)||trim(p.facts).length>8000)out.push(issue("facts","Enter verified product details (1–8,000 characters)."));
  if(!allowedCategories.includes(p.category))out.push(issue("category","Select a product category."));
  if(materialsProblem(p.materials))out.push(issue("materials",materialsProblem(p.materials)));
  let images=Array.isArray(p.images)?p.images:[];
  if(images.length<1||images.length>20)out.push(issue("photos","Select 1–20 photos."));
  let total=0;
  images.forEach((i,n)=>{
    if(!i||!accepted.has(i.mime)||!i.blob||i.blob.size<1||i.blob.size>8*1024*1024||!kinds.some(k=>k[0]===i.kind))
      out.push(issue("photos","Photo "+(n+1)+" is invalid. Use JPG, PNG or WebP, max 8 MB, with a valid classification."));
    total+=i?.blob?.size||0;
  });
  if(total>30*1024*1024)out.push(issue("photos","Total image size exceeds 30 MB."));
  return out;
}
export function validateProduct(p){requireNone(productIssues(p));return p}
export function normalizedResult(r={}){
  return {title:trim(r.title),description:trim(r.description),tags:Array.isArray(r.tags)?r.tags.map(trim):[],categorySuggestion:trim(r.categorySuggestion),attributes:trim(r.attributes),observations:trim(r.observations),warnings:Array.isArray(r.warnings)?r.warnings.map(trim).slice(0,10):[]};
}
export function contentIssues(r){
  if(!r||typeof r!=="object")return [issue("title","Generate listing content first.")];
  let out=[],v=normalizedResult(r);
  if(!v.title)out.push(issue("title","Enter a listing title before saving or creating a draft."));
  else if(v.title.length>140)out.push(issue("title","Title is "+v.title.length+" characters. Shorten it to 140 or fewer."));
  if(titleProblem(v.title))out.push(issue("title",titleProblem(v.title)));
  if(v.description.length<1||v.description.length>12000)out.push(issue("description","Description must contain 1–12,000 characters."));
  if(v.tags.length!==13)out.push(issue("tags","Enter exactly 13 tags (currently "+v.tags.length+")."));
  v.tags.forEach((t,i)=>{if(!t||t.length>20)out.push(issue("tags","Tag "+(i+1)+" must contain 1–20 characters."));else if(!tagCharacters(t))out.push(issue("tags","Tag "+(i+1)+" ("+t+"): use only letters, numbers, spaces, hyphens and apostrophes."))});
  if(new Set(v.tags.map(t=>t.toLowerCase())).size!==v.tags.length)out.push(issue("tags","Remove duplicate tags."));
  return out;
}
export function cleanResult(r,allow=[]){requireNone(contentIssues(r).filter(i=>!allow.includes(i.field)));return normalizedResult(r)}
function inspectVariants(raw,dims){
  let errors=[],dimensions=trim(dims).split(",").map(trim).filter(Boolean),rows=[],skus=new Set(),combos=new Set();
  if(dimensions.length>3||new Set(dimensions.map(x=>x.toLowerCase())).size!==dimensions.length)errors.push(issue("dimensions","Use at most three unique variation dimensions."));
  let lines=trim(raw).split("\n").map((line,i)=>({line,n:i+1})).filter(x=>x.line.trim());
  if((lines.length>0)!==(dimensions.length>0))errors.push(issue(lines.length?"dimensions":"variants","Enter both variation dimensions and rows, or leave both empty."));
  if(lines.length>400)errors.push(issue("variants","Maximum 400 variation rows."));
  for(const {line,n} of lines){
    const parts=line.split("|").map(trim);
    if(parts.length!==4){errors.push(issue("variants","Row "+n+": use SKU | options | price | quantity."));continue}
    let [sku,opts,price,qty]=parts,values=opts.split("/").map(trim);
    if(!/^[\w.-]{1,80}$/.test(sku))errors.push(issue("variants","Row "+n+": invalid SKU."));
    if(values.length!==dimensions.length||values.some(v=>!v))errors.push(issue("variants","Row "+n+": options must match the dimensions."));
    if(!Number.isFinite(Number(price))||Number(price)<=0)errors.push(issue("variants","Row "+n+": enter a positive price."));
    if(!/^\d+$/.test(qty)||Number(qty)>999)errors.push(issue("variants","Row "+n+": quantity must be a whole number from 0-999."));
    let key=sku.toLowerCase(),combo=JSON.stringify(values.map(v=>v.toLowerCase()));
    if(skus.has(key))errors.push(issue("variants","Row "+n+": duplicate variant SKU."));
    if(combos.has(combo))errors.push(issue("variants","Row "+n+": duplicate option combination."));
    skus.add(key);combos.add(combo);rows.push({sku,values,price:Number(price),quantity:Number(qty)});
  }
  return {dimensions,rows,errors};
}
export function parseVariants(raw,dims){let {dimensions,rows,errors}=inspectVariants(raw,dims);requireNone(errors);return {dimensions,rows}}
export function draftIssues(p,r,details={}){
  let out=[...productIssues(p),...contentIssues(r)];
  if(!Number.isFinite(Number(details.price))||Number(details.price)<=0)out.push(issue("price","Enter a verified price greater than zero."));
  if(!/^\d+$/.test(String(details.quantity))||Number(details.quantity)<1||Number(details.quantity)>999)out.push(issue("quantity","Enter a whole-number quantity from 1-999."));
  if(!trim(details.production))out.push(issue("production","Enter verified production details."));
  if(!trim(details.shipping))out.push(issue("shipping","Enter verified shipping and processing details."));
  return [...out,...inspectVariants(details.variants,details.dimensions).errors];
}
export function verifyDraft(p,r,details){
  requireNone(draftIssues(p,r,details));
  return parseVariants(details.variants,details.dimensions);
}
export function mockGenerate(p){
  const category=p.category.toLowerCase();
  const tags=["fine jewelry","jewelry gift","jewelry design","modern jewelry","everyday jewelry","elegant accessory","gift idea","timeless style","occasion jewelry","gift for her","jewelry accessory","jewelry lovers",category==="other"?"personal style":category];
  return cleanResult({title:repairTitle(p.name).slice(0,140).trim(),description:p.name+"\n\n"+p.facts+(p.materials?"\n\nMaterials: "+p.materials:""),tags,categorySuggestion:p.category,attributes:"Not analyzed in demo mode.",observations:"Mock output uses supplied details only; images were not analyzed.",warnings:["Demo tags are illustrative. Edit them for relevance before preparing a real listing."]});
}
export const statusLabels={etsy_created:"Actual Etsy draft",queued:"Queued",generating:"Generating",review:"Review needed",error:"Needs attention",simulated:"Simulated draft",prepared:"Prepared for manual transfer"};

// User-supplied saved defaults, then per-product overrides. No AI-guessed sale values.
export function autofillSaleDetails(defaults={},overrides={}){
  const result={confirm:false};
  for(const field of ["price","quantity","production","shipping","dimensions","variants"]){
    const value=trim(overrides[field]);result[field]=value||trim(defaults[field]);
  }
  return result;
}
// Demo fixtures are ONLY constructed for the extension-owned local simulator.
// Never write these into actual sale details or include them in manual listing exports.
export function localSimulationDetails(details={}){
  const result={...details};const fixtures={price:"1",quantity:"1",production:"DEMO ONLY - production not verified",shipping:"DEMO ONLY - shipping not configured"};
  const demoFields=[];
  for(const [field,value] of Object.entries(fixtures)){if(!trim(result[field])){result[field]=value;demoFields.push(field)}}
  return {details:result,demoFields};
}
