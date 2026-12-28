import test from "node:test";
import assert from "node:assert/strict";
import {taxonomyLeaves,profileNames,policyNames,sectionNames,choices,suggestMatch} from "../extension/etsynames.mjs";
test("Etsy IDs get readable names and are never lost",()=>{
  const leaves=taxonomyLeaves([{id:1,name:"Jewelry",children:[{id:2,name:"Rings"}]},{id:3,name:"Art"}]);
  assert.deepEqual(leaves,[["2","Jewelry / Rings"],["3","Art"]]);
  assert.deepEqual(choices(leaves,"","Rings","taxonomy"),[["2","Jewelry / Rings"]]);
  assert.equal(choices(leaves,"3","Rings","taxonomy")[0][1],"Art");
  assert.equal(choices(leaves,"9","Rings","taxonomy")[0][1],"Unknown ID 9");
  assert.equal(choices(leaves,"","Other","taxonomy").length,2);
  assert.deepEqual(profileNames([{readiness_state_definition_id:7,readiness_state:"made_to_order"},{}],"processing"),[["7","made to order"]]);
});
test("return policies and shop sections are readable",()=>{
  assert.deepEqual(policyNames([{return_policy_id:4,accepts_returns:true,accepts_exchanges:true,return_deadline:30},{return_policy_id:5,accepts_returns:false,accepts_exchanges:false,return_deadline:null}]),[["4","Returns and exchanges within 30 days"],["5","No returns or exchanges"]]);
  assert.deepEqual(sectionNames([{shop_section_id:8,title:"Rings"},{}]),[["8","Rings"]]);
});
test("only clear category matches are suggested",()=>{
  const leaves=[["1","Jewelry / Earrings / Stud Earrings"],["2","Jewelry / Rings / Bands"],["3","Jewelry / Rings / Signet Rings"],["4","Jewelry / Bracelets / Bangles"],["5","Craft / Chains"],["6","Jewelry / Necklaces / Chains"]];
  const sections=[["8","Diamond Rings"],["9","Hoop Earrings"],["10","Stud Earrings"]];
  assert.deepEqual(suggestMatch("Rings",leaves,sections),{taxonomy_id:"",shop_section_id:"8"});
  assert.deepEqual(suggestMatch("Bangles",leaves),{taxonomy_id:"4",shop_section_id:""});
  assert.equal(suggestMatch("Chains",leaves).taxonomy_id,"6");
  assert.deepEqual(suggestMatch("Earrings",leaves,sections),{taxonomy_id:"1",shop_section_id:""});
  assert.deepEqual(suggestMatch("Other",leaves,sections),{taxonomy_id:"",shop_section_id:""});
  // The matching type comes first, and nothing disappears from the list.
  assert.deepEqual(choices(leaves,"","Rings","taxonomy").map(x=>x[0]),["2","3","1","4","6"]);
});
