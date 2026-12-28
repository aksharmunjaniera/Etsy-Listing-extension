import test from "node:test";
import assert from "node:assert/strict";
import {taxonomyLeaves,profileNames,choices} from "../extension/etsynames.mjs";
test("Etsy IDs get readable names and are never lost",()=>{
  const leaves=taxonomyLeaves([{id:1,name:"Jewelry",children:[{id:2,name:"Rings"}]},{id:3,name:"Art"}]);
  assert.deepEqual(leaves,[["2","Jewelry / Rings"],["3","Art"]]);
  assert.deepEqual(choices(leaves,"","Rings","taxonomy"),[["2","Jewelry / Rings"]]);
  assert.equal(choices(leaves,"3","Rings","taxonomy")[0][1],"Art");
  assert.equal(choices(leaves,"9","Rings","taxonomy")[0][1],"Unknown ID 9");
  assert.equal(choices(leaves,"","Other","taxonomy").length,2);
  assert.deepEqual(profileNames([{readiness_state_definition_id:7,readiness_state:"made_to_order"},{}],"processing"),[["7","made to order"]]);
});
