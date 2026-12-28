import {categoryInfo} from "./categories.mjs";
// Readable names for the Etsy ID fields. The stored values remain the IDs.
export function taxonomyLeaves(rows=[],parent=""){
  return rows.flatMap(r=>r.children?.length?taxonomyLeaves(r.children,parent+r.name+" / "):[[String(r.id),parent+r.name]]);
}
export const profileNames=(rows=[],kind)=>rows.map(r=>kind==="shipping"
  ?[r.shipping_profile_id,r.title||"Shipping profile"]
  :[r.readiness_state_id??r.readiness_state_definition_id,String(r.name||r.readiness_state||"Processing").replaceAll("_"," ")])
  .filter(([id])=>id!=null).map(([id,label])=>[String(id),label]);
export const policyNames=(rows=[])=>rows.filter(r=>r.return_policy_id!=null).map(r=>{
  const allowed=[r.accepts_returns&&"returns",r.accepts_exchanges&&"exchanges"].filter(Boolean).join(" and ");
  return [String(r.return_policy_id),allowed?allowed[0].toUpperCase()+allowed.slice(1)+(r.return_deadline?" within "+r.return_deadline+" days":""):"No returns or exchanges"];
});
export const sectionNames=(rows=[])=>rows.filter(r=>r.shop_section_id!=null).map(r=>[String(r.shop_section_id),r.title||"Section "+r.shop_section_id]);
// Records for EU product safety. The shop itself can take both roles.
export const operatorNames=(rows=[])=>[["seller","My shop"],...rows.filter(r=>r.economic_operator_id!=null).map(r=>[String(r.economic_operator_id),r.operator_name+(r.country_iso?" ("+r.country_iso+")":"")])];
// Path parts of an Etsy category, so "Jewelry / Rings / Bands" belongs to Rings but not to Earrings.
const parts=label=>label.toLowerCase().split(" / ");
const belongs=(label,category)=>parts(label).some(p=>p===category.toLowerCase()||p===categoryInfo(category).also);
const jewellery=label=>/jewelry|jewellery/i.test(label);
// Only a clear match is suggested: one category or section of that name. Everything else is the seller's choice.
export function suggestMatch(category,leaves=[],sections=[]){
  const name=category.toLowerCase(),own=category==="Other"?[]:leaves.filter(([,label])=>jewellery(label)&&belongs(label,category));
  const exact=own.filter(([,label])=>belongs(parts(label).at(-1),category)),one=list=>list.length===1?list[0][0]:"";
  const word=new RegExp("\\b"+name.replace(/s$/,"")+"s?\\b","i");
  return {taxonomy_id:one(exact)||one(own),shop_section_id:category==="Other"?"":one(sections.filter(([,title])=>word.test(title)))};
}
export function choices(list=[],current="",category="",kind=""){
  const own=([,label])=>belongs(label,category);
  let shown=list;
  if(kind==="taxonomy"&&category!=="Other"){shown=list.filter(([,label])=>jewellery(label));shown=[...shown.filter(own),...shown.filter(x=>!own(x))]}
  if(!current||shown.some(([id])=>id===current))return shown;
  return [list.find(([id])=>id===current)||[current,"Unknown ID "+current],...shown];
}
