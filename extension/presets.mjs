// Reusable listing settings. SKU, photos, video, photo classification and confirmations are never copied.
const etsyFields=["taxonomy_id","shipping_profile_id","readiness_state_id","who_made","when_made"];
const trim=x=>String(x??"").trim();
export function variantSkuTemplate(variants,sku){
  const base=trim(sku).replace(/-(?:14K|18K)-(?:YG|RG|WG)$/i,"");
  return trim(variants).split("\n").filter(x=>x.trim()).map((line,n)=>{
    const [first,...rest]=line.split("|"),own=trim(first);
    const prefix=[trim(sku),base].find(x=>x&&(own===x||own.startsWith(x+"-")));
    return [(prefix?"{SKU}"+own.slice(prefix.length):"{SKU}-"+(n+1))+" ",...rest].join("|");
  }).join("\n");
}
export const applyVariantSku=(variants,sku)=>trim(variants).replaceAll("{SKU}",trim(sku));
export function buildPreset({product={},details={},etsyDetails={}}){
  const material=!!details.materialTemplate;
  const preset={category:trim(product.category),name:trim(product.name),facts:trim(product.facts),materials:trim(product.materials),
    price:material?"":trim(details.price),quantity:trim(details.quantity),production:trim(details.production),shipping:trim(details.shipping),
    materialTemplate:material,price14:material?trim(details.price14):"",price18:material?trim(details.price18):"",lengthOptions:trim(details.lengthOptions),
    sharedQuantity:!!details.sharedQuantity,dimensions:"",variants:"",etsy:{}};
  if(material){
    for(const line of trim(details.variants).split("\n")){
      const [,option,price]=line.split("|").map(trim);
      for(const [purity,key] of [["14K","price14"],["18K","price18"]])if(!preset[key]&&option?.startsWith(purity))preset[key]=price;
    }
  }else if(trim(details.variants)){preset.dimensions=trim(details.dimensions);preset.variants=variantSkuTemplate(details.variants,product.sku)}
  for(const key of etsyFields)if(trim(etsyDetails[key]))preset.etsy[key]=trim(etsyDetails[key]);
  return preset;
}
// Adds restored templates without replacing a local one of the same name.
export function mergeTemplates(local=[],incoming=[]){
  const names=new Set(local.map(t=>t.name.toLowerCase()));
  return [...local,...incoming.filter(t=>t?.name&&t.preset&&!names.has(t.name.toLowerCase()))];
}
