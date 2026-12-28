import test from "node:test";
import assert from "node:assert/strict";
import {buildPreset,variantSkuTemplate,applyVariantSku,mergeTemplates,currentDetails,presetChoices,defaultTemplate,toggleDefault} from "../extension/presets.mjs";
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
const six={materialTemplate:true,price14:"100",price18:"150",quantity:"5",sharedQuantity:true};
test("products with the former six-material switch keep their rows and SKUs",()=>{
  const now=currentDetails(six,"ERA-1");
  assert.equal("materialTemplate" in now,false);assert.equal(now.sharedQuantity,true);assert.equal(now.price,"100");
  assert.deepEqual([now.variants.split("\n").length,now.variants.split("\n")[5]],[6,"ERA-1-18K-WG | 18K White Gold | 150 | 5"]);
  // Without stored prices the saved rows are left alone.
  assert.equal(currentDetails({materialTemplate:true,variants:"A | 14K Yellow Gold | 1 | 1"},"A").variants,"A | 14K Yellow Gold | 1 | 1");
});
test("old and new templates open in the builder",()=>{
  const old=presetChoices({materialTemplate:true,price14:"100",price18:"150",quantity:"",lengthOptions:"7 inch, 7.5 inch"});
  assert.deepEqual([old.choices.purities,old.choices.prices,old.choices.sizes,old.choices.shared,old.quantity],[["14K","18K"],{"14K":"100","18K":"150"},["7 in","7.5 in"],true,"10"]);
  const copy=presetChoices(buildPreset({product,details:six}));
  assert.deepEqual([copy.choices.purities,copy.choices.colours.length,copy.choices.prices["18K"],copy.quantity],[["14K","18K"],3,"150","5"]);
  const choices={purities:["9K"],colours:["Rose Gold"],prices:{"9K":""}};
  assert.equal(presetChoices({choices,quantity:"1"}).choices.purities[0],"9K");
  assert.equal(presetChoices({dimensions:"Stone, Finish",variants:"{SKU}-1 | A / B | 1 | 1"}),null);
  assert.equal(variantSkuTemplate("{SKU}-A | A | 1 | 1",""),"{SKU}-A | A | 1 | 1");
});
test("one default template per category",()=>{
  const list=[{name:"A",preset:{category:"Rings"}},{name:"B",preset:{category:"Rings"}},{name:"C",preset:{category:"Chains"},isDefault:true}];
  const next=toggleDefault(toggleDefault(list,"A"),"B");
  assert.deepEqual(next.filter(t=>t.isDefault).map(t=>t.name),["B","C"]);
  assert.equal(defaultTemplate(next,"Rings").name,"B");assert.equal(defaultTemplate(toggleDefault(next,"B"),"Rings"),undefined);
});
test("restore keeps local templates",()=>{
  const merged=mergeTemplates([{name:"A",preset:{id:1}}],[{name:"a",preset:{id:2}},{name:"B",preset:{}},null]);
  assert.deepEqual(merged.map(t=>t.name),["A","B"]);
  assert.equal(merged[0].preset.id,1);
  assert.equal(mergeTemplates([],undefined).length,0);
});
