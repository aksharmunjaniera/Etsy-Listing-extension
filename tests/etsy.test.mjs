import {readFileSync} from "node:fs";import {titleProblem,repairTitle,tagCharacters,materialsProblem} from "../extension/logic.mjs";
import test from "node:test";import assert from "node:assert/strict";import {categoryConflict,sourceConflicts,whenMadeOptions,livePayload} from "../extension/etsy.mjs";
test("category and carat disagreement",()=>{let p={name:"Oval Diamond Hoop Earrings",category:"Earrings",sku:"ERA-7.00CT-14K-YG",images:[{name:"Emerald Tennis Bracelet 10.00 ct.jpg"}]};const wrong={categorySuggestion:"Bracelets > Tennis Bracelets",title:"Emerald Tennis Bracelet"};assert.equal(sourceConflicts(p,wrong).length,1);assert.match(categoryConflict(p,wrong).message,/Earrings, but the title says Bracelets, the AI suggestion says Bracelets/);assert.equal(sourceConflicts({...p,name:"Tennis Bracelet",category:"Bracelets",images:[{name:"Tennis Bracelet 7.00 ct.jpg"}]},{categorySuggestion:"Bracelets > Tennis Bracelets",title:"Tennis Bracelet"}).length,0)});
test("when made dropdown is bounded",()=>{assert(whenMadeOptions.some(([k])=>k==="2020_2026"));assert(!whenMadeOptions.some(([k])=>k==="ready_to_ship"));});

test("panel applies the same Etsy text rules as the backend",()=>{
  const rules=JSON.parse(readFileSync(new URL("./listing-rules.json",import.meta.url)));
  for(const [title,ok] of rules.titles){assert.equal(!titleProblem(title),ok,title);assert.equal(titleProblem(repairTitle(title)),"",title)}
  for(const [tag,ok] of rules.tags)assert.equal(tag.length>0&&tag.length<=20&&tagCharacters(tag),ok,tag);
  for(const [materials,ok] of rules.materials)assert.equal(!materialsProblem(materials),ok,materials);
});
test("a second & in a generated title is written out",()=>assert.equal(repairTitle("Ring & Band & Gift"),"Ring & Band and Gift"));
test("a draft is refused until a category conflict is confirmed",()=>{
  const live={confirm:true,taxonomy_id:"1",shipping_profile_id:"2",readiness_state_id:"3",who_made:"i_did",when_made:"made_to_order"};
  const job={details:{price:"10",quantity:"1"},product:{category:"Rings",name:"Bangle style band",sku:"A",images:[{kind:"original",name:"a.jpg"}]},result:{title:"Gold Ring",description:"Text",tags:[]}};
  assert.throws(()=>livePayload(job,live),/confirm the category/);
  job.product.categoryChecked="Rings:Bangles";
  assert.equal(livePayload(job,live).title,"Gold Ring");
});
