import test from "node:test";
import assert from "node:assert/strict";
import {ASK,NONE,SHIPPING_LINES,describe,detailLabels,offered} from "../extension/description.mjs";
import {listingPrompt} from "../extension/ai.mjs";
import {categoryInfo,categoryNames} from "../extension/categories.mjs";
import {sourceConflicts} from "../extension/etsy.mjs";
const entries=o=>Object.entries(o).map(([label,value])=>({label,value}));
const value=(made,label)=>new RegExp("^• "+label+": (.*)$","m").exec(made.text)?.[1];
const bracelet={category:"Bracelets",name:"Emerald Cut Diamond Tennis Bracelet",materials:"Gold",facts:"Gemstone: LGD\nStone shape: Emerald cut\nTotal diamond weight: 15.00 ct, 58 stones\nColor/clarity: F/VS1\nSetting: Prong\nLength: 7 inches\nClosure: Box clasp\nAdjustable: no"};
const answer={"Product type":"Tennis bracelet",Design:"Line of emerald cut stones",Style:"Classic",Role:"Anniversary gift",Gemstone:"Lab grown diamonds","Stone shape":"Emerald cut","Total diamond weight":"15.00 ctw (58 diamonds)","Color/clarity":"F color, VS1 clarity",Setting:"Prong setting",Material:"14K or 18K gold",Color:"Yellow gold or white gold",Length:"7 inches",Closure:"Box clasp",Adjustability:"Not adjustable",Personalization:"","Included items":"One bracelet",Care:"Clean with a soft brush"};
const options={metals:["14K Yellow Gold","14K White Gold","18K Yellow Gold","18K White Gold"],sizes:[]};
test("the whole description has the exact reference format",()=>{
  const made=describe({intro:"A bracelet with 58 lab grown diamonds.",details:entries(answer).reverse()},bracelet,{options});
  assert.equal(made.text,`A bracelet with 58 lab grown diamonds.

Bracelet Details
• Product type: Tennis bracelet
• Design: Line of emerald cut stones
• Style: Classic
• Role: Anniversary gift
• Gemstone: Lab grown diamonds
• Stone shape: Emerald cut
• Total diamond weight: 15.00 ctw (58 diamonds)
• Color/clarity: F color, VS1 clarity
• Setting: Prong setting
• Material: 14K or 18K gold
• Color: Yellow gold or white gold
• Length: 7 inches
• Closure: Box clasp
• Adjustability: Not adjustable
• Personalization: ${ASK}
• Included items: One bracelet
• Care: Clean with a soft brush

Shipping
Made to order items ship in 10 to 20 days.
In stock items ship in 5 to 10 days.
Our team member will assist you through the shipping process.`);
  assert.deepEqual(made.open,["Personalization"]);assert.equal(made.notes.length,1);
});
test("every category has all fields once, in order, whatever the model returns",()=>{
  for(const category of categoryNames)for(const raw of [{},null,{intro:"x",details:"bad"},{description:"Plain **text**"},{intro:"Intro.",details:[{label:"Closure",value:"[TBD]"},{label:"Shipping",value:"Free"},{label:"Care",value:"a"},{label:"Care",value:"b"}]}]){
    const text=describe(raw,{...bracelet,category}).text,[intro,details,shipping,...rest]=text.split("\n\n");
    assert.ok(intro&&!rest.length);assert.equal(shipping,"Shipping\n"+SHIPPING_LINES);
    const [heading,...lines]=details.split("\n");assert.equal(heading,categoryInfo(category).heading);
    assert.deepEqual(lines.map(l=>/^• ([^:]+): \S/.exec(l)[1]),detailLabels(category));assert.equal(lines.length,17);
    assert.deepEqual(sourceConflicts({...bracelet,category,images:[]},{description:text}),[]);
  }
});
test("fields adapt to the category",()=>{
  const ring=describe({},{category:"Rings",name:"Ring",facts:"Ring size: US 7\nBand width: 2 mm\nResizable: yes\nGemstone: Ruby\nTotal weight: 1.2 ct"});
  assert.deepEqual(["Ring size","Band width","Adjustability","Total gemstone weight"].map(l=>value(ring,l)),["US 7","2 mm","Adjustable","1.2 ct"]);
  const hoop=describe({},{category:"Earrings",name:"Hoops",facts:"Hoop diameter: 18 mm; Backing type: Hinged"});assert.deepEqual([value(hoop,"Size"),value(hoop,"Backing"),value(hoop,"Adjustability")],["18 mm","Hinged",NONE]);
  const bangle=describe({},{category:"Bangles",name:"Bangle",facts:"Inner diameter: 2.4 in\nOpen or closed: Open"});assert.deepEqual([value(bangle,"Inner diameter"),value(bangle,"Closure")],["2.4 in","Open"]);
  const pendant=describe({},{category:"Pendants",name:"Pendant",facts:"Pendant size: 12 mm"},{options:{sizes:["Pendant only","With 16 in chain"]}});assert.deepEqual([value(pendant,"Pendant size"),value(pendant,"Chain")],["12 mm","Pendant only, With 16 in chain"]);
});
test("nothing unproven reaches the description",()=>{
  const p={category:"Bracelets",name:"Bracelet",materials:"",facts:"14K gold bracelet with emeralds"};
  const made=describe({intro:"A 2 ct diamond bracelet.",details:entries({Gemstone:"Natural diamond","Total diamond weight":"5 ct","Color/clarity":"VVS1",Material:"18K gold",Length:"7 inches",Closure:"Lobster clasp",Adjustability:"Adjustable",Personalization:"Engraving available","Included items":"Gift box",Color:"Rose gold"})},p);
  for(const label of ["Gemstone","Total diamond weight","Color/clarity","Length","Closure","Adjustability","Personalization"])assert.equal(value(made,label),ASK,label);
  assert.equal(value(made,"Material"),"14K gold");
  assert.equal(value(made,"Included items"),"One bracelet");assert.match(made.notes.join("\n"),/introduction states/);assert.match(made.notes.join("\n"),/"Lobster clasp" is not in your facts/);
  // Facts win over a value that leaves out or changes a number.
  assert.equal(value(describe({details:entries({Length:"about 7 inches"})},{...p,facts:"Length: 7.25 inches"}),"Length"),"7.25 inches");
});
test("the proven part of a value and unlabeled facts are used",()=>{
  const p={category:"Pendants",name:"Heart Pendant",materials:"Gold",facts:"14k gold, CZ stone, box clasp"},made=describe({intro:"A pendant.",details:entries({Gemstone:"Cubic zirconia",Chain:"Box clasp with safety lock"})},p);
  assert.deepEqual(["Material","Gemstone","Chain"].map(l=>value(made,l)),["14k gold","Cubic zirconia","Box clasp"]);assert.match(made.notes.join(),/only partly/);
});
test("a piece without stones says so and asks for a check",()=>{
  const p={category:"Chains",name:"Rope Chain",materials:"Gold",facts:"14K gold rope chain\nClasp: Lobster clasp"},made=describe({intro:"A chain.",details:entries({Setting:"Prong",Gemstone:""})},p);
  for(const label of ["Gemstone","Stone shape","Total diamond weight","Color/clarity","Setting"])assert.equal(value(made,label),NONE);
  assert.match(made.notes.join(),/name no stone/);
  // The model saw a stone in the photos: not stated as absent.
  assert.equal(value(describe({details:entries({Gemstone:"Diamond"})},p),"Gemstone"),ASK);
});
test("variations fill material, colour and size",()=>{
  const o=offered({dimensions:["Material","Length"],rows:["14K Yellow Gold/6 in","14K Rose Gold/7 in","Platinum/7 in"].map(x=>({values:x.split("/")}))});
  assert.deepEqual(o,{metals:["14K Yellow Gold","14K Rose Gold","Platinum"],sizes:["6 in","7 in"]});
  const made=describe({details:entries({Material:"14K gold",Color:"Yellow gold",Length:"6 in"})},{...bracelet,facts:"Diamond"},{options:o});
  assert.deepEqual(["Material","Color","Length"].map(l=>value(made,l)),["14K Gold, Platinum","Yellow Gold, Rose Gold","6 in, 7 in"]);
  assert.deepEqual(offered(),{metals:[],sizes:[]});
});
test("the prompt names the fields of the category",()=>{
  assert.match(listingPrompt({...bracelet,category:"Rings"}),/Material, Color, Ring size, Band width, Adjustability, Personalization, Included items, Care\./);
  assert.match(listingPrompt(bracelet,{},options),/"materialOptions":\["14K Yellow Gold"/);
});
