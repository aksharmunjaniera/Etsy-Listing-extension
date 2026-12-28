import {templateDetails,parseLengths} from "./template.mjs";
import {emptyChoices,readVariants} from "./variants.mjs";
// Reusable listing settings. SKU, photos, video, photo classification and confirmations are never copied.
const etsyFields=["taxonomy_id","shipping_profile_id","readiness_state_id","who_made","when_made","return_policy_id","shop_section_id","gpsr_manufacturer","gpsr_responsible","gpsr_safety_warnings"];
const trim=x=>String(x??"").trim();
export function variantSkuTemplate(variants,sku){
  const base=trim(sku).replace(/-(?:14K|18K)-(?:YG|RG|WG)$/i,"");
  return trim(variants).split("\n").filter(x=>x.trim()).map((line,n)=>{
    const [first,...rest]=line.split("|"),own=trim(first);if(own.startsWith("{SKU}"))return line.trim();
    const prefix=[trim(sku),base].find(x=>x&&(own===x||own.startsWith(x+"-")));
    return [(prefix?"{SKU}"+own.slice(prefix.length):"{SKU}-"+(n+1))+" ",...rest].join("|");
  }).join("\n");
}
export const applyVariantSku=(variants,sku)=>trim(variants).replaceAll("{SKU}",trim(sku));
// Products saved with the former six-material switch keep their rows; the switch itself is gone.
export function currentDetails(details={},sku=""){
  const {materialTemplate,price14,price18,...kept}=details;
  if(!materialTemplate)return kept;
  try{const {materialTemplate:_,...rows}=templateDetails(kept,sku,price14,price18);return rows}catch{return {...kept,sharedQuantity:true}}
}
export function buildPreset({product={},details={},etsyDetails={}}){
  details=currentDetails(details,product.sku);
  const preset={category:trim(product.category),name:trim(product.name),facts:trim(product.facts),materials:trim(product.materials),
    price:trim(details.price),quantity:trim(details.quantity),production:trim(details.production),shipping:trim(details.shipping),
    lengthOptions:trim(details.lengthOptions),sharedQuantity:!!details.sharedQuantity,dimensions:"",variants:"",etsy:{}};
  if(trim(details.variants)){preset.dimensions=trim(details.dimensions);preset.variants=variantSkuTemplate(details.variants,product.sku)}
  for(const key of etsyFields)if(trim(etsyDetails[key]))preset.etsy[key]=trim(etsyDetails[key]);
  return preset;
}
// Builder choices for any saved template, also one made with the former six-material switch or bracelet length list.
// Returns null when the template has rows that only typing can produce.
export function presetChoices(preset){
  if(preset.choices)return {choices:{...emptyChoices(),...structuredClone(preset.choices)},quantity:preset.quantity};
  let read={choices:emptyChoices(),quantity:trim(preset.quantity)};
  if(preset.materialTemplate)read={choices:{...emptyChoices(),purities:["14K","18K"],colours:["Yellow Gold","Rose Gold","White Gold"],prices:{"14K":trim(preset.price14),"18K":trim(preset.price18)},shared:true},quantity:read.quantity||"10"};
  else if(trim(preset.variants))read=readVariants(preset.dimensions,applyVariantSku(preset.variants,"X"),preset.sharedQuantity);
  if(read&&!read.choices.sizes.length)try{read.choices.sizes=parseLengths(preset.lengthOptions).map(x=>x.replace(/ ?inch(es)?$/i," in"))}catch{}
  return read;
}
// One default per category. Marking a second one moves the mark.
export const defaultTemplate=(templates,category)=>templates.find(t=>t.isDefault&&t.preset.category===category);
export function toggleDefault(templates,name){
  const chosen=templates.find(t=>t.name===name);if(!chosen)return templates;
  return templates.map(({isDefault,...t})=>({...t,...((t.name===name?!isDefault:isDefault&&t.preset.category!==chosen.preset.category)?{isDefault:true}:{})}));
}
// Adds restored templates without replacing a local one of the same name.
export function mergeTemplates(local=[],incoming=[]){
  const names=new Set(local.map(t=>t.name.toLowerCase()));
  return [...local,...incoming.filter(t=>t?.name&&t.preset&&!names.has(t.name.toLowerCase()))];
}
