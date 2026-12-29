import test from "node:test";
import assert from "node:assert/strict";
import {addedStandards,categoryOf,conflictsOf,factsFrom,matches,needsText,productFrom,reuse,sameText,stateLabel} from "../extension/listings.mjs";
import {choicesOf,describe,isStandard} from "../extension/description.mjs";
import {partPrompt} from "../extension/ai.mjs";
const row=(extra={})=>({id:"5000",title:"Round Lab Grown Diamond Tennis Bracelet, 14K Solid Gold",description:"Lovely piece with 5.00 ct lab grown diamonds.",state:"active",skus:["ERA-5CT"],materials:["Gold"],taxonomy_id:"22",variations:[],url:"",updated:1,...extra});
const details={"Product type":"Tennis bracelet",Design:"Line of round stones",Style:"Classic",Role:"Anniversary gift","Stone shape":"Round",Setting:"Prong setting"};
const raw={intro:"A round lab grown diamond tennis bracelet with 58 stones and 5.00 CTW, made for anniversaries and daily wear.",details:Object.entries(details).map(([label,value])=>({label,value}))};
const facts="Total diamond weight: 5.00 CTW\nNumber of diamonds: 58\nGemstone: Lab grown diamond\nShape: Round\nMaterial: 14K solid gold\nColor: Yellow gold";
test("category comes from the seller's match, then Etsy's path, then the title",()=>{
  const leaves=[["22","Jewelry / Bracelets / Tennis Bracelets"],["20","Jewelry / Rings / Engagement Rings"]];
  assert.equal(categoryOf(row(),leaves),"Bracelets");
  assert.equal(categoryOf(row({taxonomy_id:"20",title:"Diamond piece"}),leaves),"Rings");
  assert.equal(categoryOf(row({taxonomy_id:"99"}),[],{Rings:"99"}),"Rings");
  assert.equal(categoryOf(row({taxonomy_id:"",title:"Diamond Stud Earrings"})),"Earrings");
  assert.equal(categoryOf(row({taxonomy_id:"",title:"Something else"})),"Other");
});
test("facts keep the specifications and leave shop texts out",()=>{
  const text=factsFrom("Our best seller! Free shipping today.\n\nDETAILS\nDiamond Weight: 5.00 ctw\nColor: F\nClarity: VS1\nClasp: Lobster clasp\n\nSHIPPING\nShips in 10 to 20 days.\n\nCARE INSTRUCTIONS\nClean with warm water.","Bracelets");
  assert.match(text,/5\.00 ctw/);assert.match(text,/^Color \/ clarity: F \/ VS1$/m);assert.match(text,/Lobster clasp/);
  assert.doesNotMatch(text,/ships|shipping|warm water/i);
});
test("a comparison with natural diamonds does not make a lab grown stone natural",()=>{
  assert.doesNotMatch(factsFrom("Lab grown diamond ring. Same sparkle as natural diamonds.","Rings"),/natural/i);
  assert.match(factsFrom("A natural sapphire ring.","Rings"),/natural sapphire/i);
});
test("saved product facts win over the old text",()=>{
  const own=productFrom(row(),{category:"Bracelets",saved:{facts:"Verified facts",name:"Bracelet",materials:"Gold"}}).product;
  assert.equal(own.facts,"Verified facts");assert.equal(own.listing,false);
  assert.equal(productFrom(row(),{category:"Bracelets"}).product.listing,true);
});
test("a carat choice becomes the weight, other choices become options",()=>{
  const {product,options}=productFrom(row({variations:[{name:"Carat weight",scale:"",values:["3","5"]},{name:"Material",scale:"",values:["14K Yellow Gold","18K Yellow Gold"]}]}),{category:"Bracelets"});
  assert.match(product.facts,/^Total diamond weight: 3 ct, 5 ct$/m);assert.deepEqual(options,choicesOf([{name:"Material",scale:"",values:["14K Yellow Gold","18K Yellow Gold"]}]));
  assert.match(describe(raw,product,{options}).text,/Solid 14K & 18K Gold/);
});
test("bracelets get the box clasp unless the listing names another closure",()=>{
  const closure=text=>/^• Closure: (.*)$/m.exec(describe(raw,productFrom(row({description:text}),{category:"Bracelets"}).product,{}).text)[1];
  assert.equal(closure("DETAILS\nDiamond Weight: 5.00 ctw"),"Box clasp with safety latch");
  assert.match(closure("DETAILS\nDiamond Weight: 5.00 ctw\nClasp: Lobster clasp"),/lobster/i);
});
test("a missing value is never invented",()=>{
  const made=describe(raw,productFrom(row({title:"Round Lab Grown Diamond Tennis Bracelet",description:"Lovely piece."}),{category:"Bracelets"}).product,{});
  assert.ok(made.open.length);assert.doesNotMatch(made.text,/\d+(?:\.\d+)? CTW \(/);
});
test("a new description is recognised as standard and needs no second text",()=>{
  const product={category:"Bracelets",name:"Tennis bracelet",facts,materials:"Gold"},{text}=describe(raw,product,{});
  assert.ok(isStandard(text,"Bracelets"));assert.equal(needsText(row({description:text}),"Bracelets"),false);
  assert.equal(needsText(row(),"Bracelets"),true);
  assert.equal(reuse(row(),product,{}),null);
});
test("standards the old text does not state are named for the approval",()=>{
  const note=addedStandards(row(),"Lab grown diamond, IGI certified\nE-F / VS-VVS\nBox clasp with safety latch").join();
  assert.match(note,/IGI certified/);assert.match(note,/E-F \/ VS-VVS/);assert.match(note,/Box clasp/);
  assert.deepEqual(addedStandards(row({description:"IGI report, VS1, box clasp"}),"IGI certified E-F / VS-VVS Box clasp with safety latch"),[]);
});
test("search covers title, every SKU and the listing number",()=>{
  const r=row({skus:["ERA-1","ERA-2-18K"]});
  for(const q of ["","tennis round","era-2","5000"])assert.ok(matches(r,q),q);
  assert.equal(matches(r,"necklace"),false);
});
test("small helpers",()=>{
  assert.ok(sameText("a  b\r\n c","a b c"));assert.equal(sameText("a","b"),false);assert.equal(stateLabel("sold_out"),"Sold out");
  assert.deepEqual(conflictsOf(row({skus:[]}),"anything"),[]);
});
test("the request for an existing listing asks for the description only and sends the old text once",()=>{
  const {product,options}=productFrom(row({description:"DETAILS\nUnique marker value: 58 stones"}),{category:"Bracelets"});
  const prompt=partPrompt("description",product,{title:"Old title",description:"Unique marker"},{},options);
  assert.equal(prompt.split("Unique marker").length,2);assert.doesNotMatch(prompt,/currentDescription/);
});
