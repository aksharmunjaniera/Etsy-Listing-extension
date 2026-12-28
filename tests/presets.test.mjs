import test from "node:test";
import assert from "node:assert/strict";
import {buildPreset,variantSkuTemplate,applyVariantSku,mergeTemplates} from "../extension/presets.mjs";
const product={sku:"ERA-1",name:"Ring",category:"Rings",facts:"Verified",materials:"Gold",images:[{kind:"original"}],video:{}};
test("presets never carry SKU, media or confirmations",()=>{
  const preset=buildPreset({product,details:{price:"10",quantity:"2",confirm:true},etsyDetails:{taxonomy_id:"5",who_made:"i_did",confirm:true}});
  for(const key of ["sku","images","video","confirm"])assert.equal(key in preset,false);
  assert.deepEqual(preset.etsy,{taxonomy_id:"5",who_made:"i_did"});
  assert.equal(preset.price,"10");
});
test("custom variant SKUs move to the new SKU",()=>{
  const template=variantSkuTemplate("ERA-1-6 | 6 | 10 | 1\nOTHER | 7 | 10 | 1\nERA-10 | 8 | 10 | 1","ERA-1");
  assert.equal(applyVariantSku(template,"ERA-2"),"ERA-2-6 | 6 | 10 | 1\nERA-2-2 | 7 | 10 | 1\nERA-2-3 | 8 | 10 | 1");
});
test("six-material presets keep both prices, not rows",()=>{
  const preset=buildPreset({product,details:{materialTemplate:true,price:"100",dimensions:"Material",variants:"ERA-1-14K-YG | 14K Yellow Gold | 100 | 10\nERA-1-18K-YG | 18K Yellow Gold | 150 | 10"}});
  assert.deepEqual([preset.price14,preset.price18,preset.variants,preset.price],["100","150","",""]);
});
test("restore keeps local templates",()=>{
  const merged=mergeTemplates([{name:"A",preset:{id:1}}],[{name:"a",preset:{id:2}},{name:"B",preset:{}},null]);
  assert.deepEqual(merged.map(t=>t.name),["A","B"]);
  assert.equal(merged[0].preset.id,1);
  assert.equal(mergeTemplates([],undefined).length,0);
});
