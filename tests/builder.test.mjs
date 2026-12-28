import test from "node:test";
import assert from "node:assert/strict";
import {emptyChoices,choiceVariants,readVariants,hasChoices} from "../extension/variants.mjs";
import {parseVariants} from "../extension/logic.mjs";
import {safeSuggestions,suggestDetails} from "../extension/ai.mjs";
import {livePayload} from "../extension/etsy.mjs";
const colours=["Yellow Gold","Rose Gold","White Gold"];
test("one price per purity fills every colour and size",()=>{
  const c={...emptyChoices(),purities:["9K","14K","18K"],colours,sizes:["6 in","7 in"],prices:{"9K":"900","14K":"1200","18K":"1500"},extras:{"7 in":"50"},shared:true};
  const built=choiceVariants(c,{sku:"ERA-1",quantity:"10",sizeName:"Length"}),{rows}=parseVariants(built.variants,built.dimensions);
  assert.deepEqual([rows.length,built.price,built.shared,rows[0].sku],[18,"900",true,"ERA-1-9KYG-6in"]);
  assert.deepEqual([...new Set(rows.filter(r=>r.values[0].startsWith("14K")).map(r=>r.price))],[1200,1250]);
  const read=readVariants(built.dimensions,built.variants,true);
  assert.deepEqual([read.choices,read.quantity],[c,"10"]);
});
test("missing builder input is named",()=>{
  const run=c=>()=>choiceVariants({...emptyChoices(),...c},{sku:"A",quantity:"1",sizeName:"Size"});
  assert.throws(run({purities:["9K"]}),/gold colour/);assert.throws(run({colours}),/gold purity/);
  assert.throws(run({purities:["9K"],colours}),/price for 9K gold/);assert.equal(hasChoices(emptyChoices()),false);
});
test("saved rows return to the builder only when nothing is lost",()=>{
  const read=(rows,dims="Material")=>readVariants(dims,rows)?.choices;
  const own=read("A | 14K Yellow Gold | 100 | 1\nB | 14K White Gold | 110 | 1");
  assert.deepEqual([own.purities,own.metals],[[],["14K Yellow Gold","14K White Gold"]]);
  assert.deepEqual(read("A | US 7 | 60 | 2\nB | US 6 | 50 | 2","Ring size").extras,{"US 7":"10"});
  assert.equal(read("A | 14K Yellow Gold | 100 | 1\nB | 14K White Gold | 100 | 2"),undefined);
  assert.equal(read("A | Platinum / 6 | 1 | 1\nB | Platinum / 7 | 2 | 1\nC | Sterling Silver / 6 | 1 | 1","Material, Size"),undefined);
  assert.equal(read("A | Polished / 6 | 1 | 1","Finish, Size"),undefined);
  assert.equal(read("","")??null,null);
});
test("suggestions never state weight, purity, origin or certificates on their own",()=>{
  const raw={category:"Rings",name:"14K Gold Oval Ring",stoneShape:"Oval",metalColour:"Rose Gold",style:"Halo",materials:"Solid gold, lab-grown diamond, gold"};
  assert.deepEqual(safeSuggestions(raw),{category:"Rings",stoneShape:"Oval",metalColour:"Rose Gold",style:"Halo",materials:"gold"});
  const known=safeSuggestions(raw,"solid 14 K gold, lab-grown diamond");
  assert.deepEqual([known.name,known.materials],["14K Gold Oval Ring","Solid gold, lab-grown diamond, gold"]);
  for(const name of ["2.5ct Ring","IGI Certified Ring","Natural Ruby Ring","925 Ring"])assert.equal(safeSuggestions({name}).name,undefined,name);
  assert.deepEqual(safeSuggestions({category:"Hats",metalColour:"Blue",name:7}),{});assert.deepEqual(safeSuggestions(null),{});
});
test("suggestions need Gemini, a key and consent",async()=>{
  const ask=s=>suggestDetails({images:[],notes:"x"},{model:"m",...s});
  await assert.rejects(ask({mode:"mock",key:"k",consent:true}),/Choose Gemini/);
  await assert.rejects(ask({mode:"gemini",key:"k"}),/Allow sending/);
});
test("return policy and section are optional in the Etsy payload",()=>{
  const job={product:{sku:"A",category:"Rings",name:"Ring",images:[{kind:"original",name:"a"}]},details:{price:"1",quantity:"1"},result:{title:"Ring",description:"d",tags:[]}};
  const live={taxonomy_id:"1",shipping_profile_id:"2",readiness_state_id:"3",who_made:"i_did",when_made:"made_to_order",confirm:true};
  assert.equal("return_policy_id" in livePayload(job,{...live,return_policy_id:""}),false);
  const p=livePayload(job,{...live,return_policy_id:"4",shop_section_id:"5"});assert.deepEqual([p.return_policy_id,p.shop_section_id],["4","5"]);
});
