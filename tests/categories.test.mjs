import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {categoryNames,sameFamily} from "../extension/categories.mjs";
import {buildVariants} from "../extension/variants.mjs";
import {parseVariants,productIssues} from "../extension/logic.mjs";
import {sourceConflicts} from "../extension/etsy.mjs";
import {standardDescription} from "../extension/template.mjs";
test("every category is accepted by the panel and the backend",()=>{
  const server=readFileSync(new URL("../backend/server.py",import.meta.url),"utf8");
  for(const name of categoryNames){
    assert.equal(productIssues({category:name}).some(i=>i.field==="category"),false);
    if(name!=="Other")assert.ok(server.includes('"'+name+'"'),name);
  }
  assert.equal(standardDescription("Chain Details:\n- Length: 18 in","Chains"),"Chain Details\n• Length: 18 in");
});
test("related categories do not conflict",()=>{
  const check=(category,name)=>sourceConflicts({category,name,sku:"A",images:[]}).length;
  assert.equal(check("Bangles","Gold bangle bracelet"),0);
  assert.equal(check("Chains","Cuban chain necklace"),0);
  assert.equal(check("Pendants","Heart pendant with chain"),0);
  assert.equal(check("Bracelets","Chain bracelet"),0);
  assert.equal(check("Rings","Gold bangle"),1);
  assert.equal(sameFamily("Rings","Chains"),false);
});
test("variant builder writes rows the parser accepts",()=>{
  const built=buildVariants({sku:"ERA-9",metals:["14K Yellow Gold","Sterling Silver"],sizes:["US 6","US 6.5"],prices:{"14K Yellow Gold":"500","Sterling Silver":"90"},extras:{"US 6.5":"10"},quantity:"3",sizeName:"Ring size"});
  const {rows}=parseVariants(built.variants,built.dimensions);
  assert.equal(built.dimensions,"Material, Ring size");
  assert.deepEqual(rows.map(r=>[r.sku,r.price]),[["ERA-9-14KYG-6",500],["ERA-9-14KYG-6.5",510],["ERA-9-SS-6",90],["ERA-9-SS-6.5",100]]);
  assert.equal(built.price,"90");
  assert.equal(buildVariants({sku:"A",sizes:["7 in"],basePrice:"20",quantity:1,sizeName:"Length"}).variants,"A-7in | 7 in | 20 | 1");
  assert.throws(()=>buildVariants({sku:"A",quantity:1}),/at least one/);
  assert.throws(()=>buildVariants({sku:"A",metals:["Platinum"],quantity:1}),/price for Platinum/);
  assert.throws(()=>buildVariants({sku:"A",sizes:Array.from({length:401},(_,n)=>String(n)),basePrice:1,quantity:1}),/400/);
});
