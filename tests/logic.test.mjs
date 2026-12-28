import test from "node:test";
import assert from "node:assert/strict";
import {prepareGeneratedListing} from "../extension/ai.mjs";
import {validateProduct,mockGenerate,cleanResult,parseVariants,verifyDraft,productIssues,draftIssues,autofillSaleDetails,localSimulationDetails} from "../extension/logic.mjs";
const photo={name:"test.png",mime:"image/png",kind:"original",blob:new Blob(["test"],{type:"image/png"})};
const p={sku:"ERA-25346",name:"Oval Diamond Hoop Earrings",category:"Earrings",facts:"Verified test details",materials:"Gold",images:[photo]};
test("Gemini title repairs preserve review content and strict manual validation",()=>{
  const raw=mockGenerate(p);
  const prepare=title=>prepareGeneratedListing({...raw,title},p);
  for(const missing of [undefined,"  ",null]){
    const result=prepare(missing);
    assert.equal(result.title,p.name);
    assert.match(result.warnings[0],/product name/);
    assert.deepEqual(result.tags,raw.tags);
  }
  const full="A".repeat(140);
  assert.equal(prepare(full).title,full);
  assert.equal(prepare(full+" more").title,full);
  const shortened=prepare("A".repeat(134)+", earrings");
  assert.equal(shortened.title,"A".repeat(134));
  assert.match(shortened.warnings[0],/shortened/);
  assert.equal(prepare("A".repeat(139)+"💎").title,"A".repeat(139));
  assert.throws(()=>cleanResult({...raw,title:"  "}),/Enter a listing title/);
  assert.throws(()=>cleanResult({...raw,title:full+"a"}),/141 characters/);
});
const d={confirm:true,price:"100",quantity:"2",production:"Owner made, made to order",shipping:"Verified test shipping",dimensions:"Gold purity, Metal colour",variants:"A | 14K / Yellow | 100 | 2\nB | 14K / Rose | 100 | 2"};
test("product and image constraints",()=>{assert.equal(validateProduct(p),p);assert.throws(()=>validateProduct({...p,images:[]}));assert.throws(()=>validateProduct({...p,sku:"bad sku"}));assert.throws(()=>validateProduct({...p,images:[{...photo,kind:"fake"}]}))});
test("mock output is not claimed as image analysis",()=>{const r=mockGenerate(p);assert.equal(r.tags.length,13);assert.match(r.observations,/not analyzed/);assert.match(r.description,/Verified test details/);assert.throws(()=>cleanResult({...r,tags:Array(13).fill("same")}));assert.throws(()=>cleanResult({...r,title:"a".repeat(141)}))});
test("variants and duplicate checks",()=>{assert.equal(parseVariants(d.variants,d.dimensions).rows.length,2);assert.throws(()=>parseVariants(d.variants+"\nA | 18K / Yellow | 100 | 2",d.dimensions));assert.throws(()=>parseVariants("A | 14K | 0 | 2","Purity"));assert.throws(()=>parseVariants("A | 14K | 20 | 2","Purity,Size"))});
test("simulated draft gates",()=>{assert.equal(verifyDraft(p,mockGenerate(p),d).rows.length,2);assert.equal(verifyDraft(p,mockGenerate(p),{...d,confirm:false}).rows.length,2);const withoutConfirmation={...d};delete withoutConfirmation.confirm;assert.equal(verifyDraft(p,mockGenerate(p),withoutConfirmation).rows.length,2);assert.equal(verifyDraft({...p,images:[{...photo,kind:"render"}]},mockGenerate(p),d).rows.length,2);assert.equal(verifyDraft({...p,images:[{...photo,kind:"generated"}]},mockGenerate(p),d).rows.length,2);assert.throws(()=>verifyDraft({...p,images:[{...photo,kind:"invalid"}]},mockGenerate(p),d));assert.throws(()=>verifyDraft({...p,images:[]},mockGenerate(p),d));assert.throws(()=>verifyDraft(p,mockGenerate(p),{...d,price:"0"}));assert.throws(()=>verifyDraft(p,mockGenerate(p),{...d,production:""}))});

test("all missing and invalid fields are reported together",()=>{const issues=draftIssues({...p,images:[]},{title:"",description:"",tags:["same","same"]},{price:"",quantity:"",production:"",shipping:"",dimensions:"Gold",variants:"bad"});for(const f of ["photos","title","description","tags","price","quantity","production","shipping","variants"])assert.ok(issues.some(i=>i.field===f),f);assert.equal(draftIssues(p,mockGenerate(p),{...d,confirm:false}).length,0);assert.equal(productIssues({...p,sku:"",name:"",facts:"",images:[]}).length,4);assert.throws(()=>verifyDraft(p,mockGenerate(p),{...d,price:"",quantity:"",production:"",shipping:""}),e=>e.issues.length===4)});

test("autofill precedence and isolated demo fixtures",()=>{let actual=autofillSaleDetails({price:"125.50",quantity:"2"},{quantity:"3"});assert.equal(actual.price,"125.50");assert.equal(actual.quantity,"3");assert.equal(actual.production,"");let sim=localSimulationDetails(actual);assert.deepEqual(sim.demoFields,["production","shipping"]);assert.equal(actual.production,"");assert.match(sim.details.production,/DEMO ONLY/);assert.equal(sim.details.price,"125.50");assert.equal(draftIssues(p,mockGenerate(p),sim.details).length,0);assert.equal(localSimulationDetails({price:"0"}).details.price,"0");assert.equal(draftIssues(p,mockGenerate(p),localSimulationDetails({price:"0"}).details).some(x=>x.field==="price"),true)});
