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
export function choices(list=[],current="",category="",kind=""){
  const shown=kind==="taxonomy"&&category!=="Other"?list.filter(([,label])=>/jewelry|jewellery/i.test(label)):list;
  if(!current||shown.some(([id])=>id===current))return shown;
  return [list.find(([id])=>id===current)||[current,"Unknown ID "+current],...shown];
}
