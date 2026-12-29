import test from "node:test";
import assert from "node:assert/strict";
import {ASK,NONE,SHIPPING_LINES,describe,detailLabels,offered,plan,shippingText} from "../extension/description.mjs";
import {listingPrompt} from "../extension/ai.mjs";
import {categoryInfo,categoryNames} from "../extension/categories.mjs";
import {sourceConflicts} from "../extension/etsy.mjs";
const entries=o=>Object.entries(o).map(([label,value])=>({label,value}));
const value=(made,label)=>new RegExp("^• "+label+": (.*)$","m").exec(made.text)?.[1];
const bracelet={category:"Bracelets",name:"Emerald Cut Diamond Tennis Bracelet",materials:"Gold",facts:"Gemstone: LGD\nStone shape: Emerald cut\nTotal diamond weight: 15.00 ct, 58 stones\nColor/clarity: F/VS1\nSetting: Prong\nLength: 7 inches\nClosure: Box clasp\nAdjustable: no"};
const answer={"Product type":"Tennis bracelet",Design:"Line of emerald cut stones",Style:"Classic",Role:"Anniversary gift",Gemstone:"Lab grown diamonds","Stone shape":"Emerald cut","Total diamond weight":"15.00 ctw (58 diamonds)","Color/clarity":"F color, VS1 clarity",Setting:"Prong setting",Material:"14K or 18K gold",Color:"Yellow gold or white gold",Length:"7 inches",Closure:"Box clasp",Adjustability:"Not adjustable",Personalization:"","Included items":"One bracelet",Care:"Clean with a soft brush"};
const options={metals:["9K","14K","18K"].flatMap(k=>["White","Yellow","Rose"].map(c=>k+" "+c+" Gold")),sizes:["6 in","6.5 in","7 in","7.5 in"]};
const care="Remove before swimming, workouts or cleaning. Clean with warm soapy water and a soft brush, and store separately to avoid scratches.";
test("the whole description has the exact reference format",()=>{
  const wrong={Gemstone:"Moissanite",Length:"9 inches",Closure:"Lobster clasp",Care:"Wash it"};
  const made=describe({intro:"A bracelet with 58 lab grown diamonds.",details:entries({...answer,...wrong}).reverse()},bracelet,{options});
  assert.equal(made.text,`A bracelet with 58 lab grown diamonds.

Bracelet details
• Product type: Tennis bracelet
• Design: Line of emerald cut stones
• Style: Classic
• Role: Anniversary gift
• Gemstone: Lab grown diamond, IGI certified
• Stone shape: Emerald cut
• Total diamond weight: 15.00 CTW (58 diamonds)
• Color / clarity: E-F / VS-VVS
• Setting: Prong setting
• Material: Solid 9K, 14K & 18K Gold
• Color: White gold, yellow gold or rose gold
• Length: 6", 6.5", 7", 7.5" (custom on request)
• Closure: Box clasp with safety latch
• Adjustability: Choose your length at checkout, and we'll make a custom length on request.
• Personalization: Custom length and 18K gold on request. Message us before ordering.
• Included items: Bracelet, IGI certificate, gift box
• Care instructions: ${care}

Shipping
Made to order and shipped from India in 5 to 10 business days with insured, tracked shipping.`);
  assert.deepEqual([made.open,made.notes],[[],[]]);
});
test("every category has all fields once, in order, whatever the model returns",()=>{
  for(const category of categoryNames)for(const raw of [{},null,{intro:"x",details:"bad"},{description:"Plain **text**"},{intro:"Intro.",details:[{label:"Setting",value:"[TBD]"},{label:"Shipping",value:"Free"},{label:"Style",value:"a"},{label:"Style",value:"b"}]}]){
    const text=describe(raw,{...bracelet,category}).text,[intro,details,shipping,...rest]=text.split("\n\n");
    assert.ok(intro&&!rest.length);assert.equal(shipping,"Shipping\n"+SHIPPING_LINES);
    const [heading,...lines]=details.split("\n");assert.equal(heading,categoryInfo(category).heading);
    assert.deepEqual(lines.map(l=>/^• ([^:]+): \S/.exec(l)[1]),detailLabels(category));assert.equal(lines.length,17);
    assert.deepEqual(sourceConflicts({...bracelet,category,images:[]},{description:text}),[]);
    assert.equal(value({text},"Gemstone"),"Lab grown diamond, IGI certified");
  }
});
test("fields adapt to the category",()=>{
  const ring=describe({},{category:"Rings",name:"Ring",facts:"Band width: 2 mm\nResizable: no\nGemstone: Ruby\nTotal weight: 1.2 ct"},{options:{sizes:["US 6","US 7"]}});
  assert.deepEqual(["Ring size","Band width","Adjustability","Total gemstone weight","Included items","Personalization"].map(l=>value(ring,l)),["US 6, US 7 (custom on request)","2 mm","Not resizable. Choose your size at checkout, and we'll make a custom size on request.","1.2 CTW","Ring, gift box","Custom size and 18K gold on request. Message us before ordering."]);
  const hoop=describe({},{category:"Earrings",name:"Hoops",facts:"Hoop diameter: 18 mm; Backing type: Hinged"});assert.deepEqual(["Size","Backing","Adjustability","Personalization"].map(l=>value(hoop,l)),["18 mm","Hinged",NONE,"18K gold on request. Message us before ordering."]);
  const bangle=describe({},{category:"Bangles",name:"Bangle",facts:"Inner diameter: 2.4 in\nOpen or closed: Open"});assert.deepEqual([value(bangle,"Inner diameter"),value(bangle,"Closure")],['2.4" (custom on request)',"Open"]);
  const pendant=describe({},{category:"Pendants",name:"Pendant",facts:"Pendant size: 12 mm"},{options:{sizes:["Pendant only","With 16 in chain"]}});assert.deepEqual([value(pendant,"Pendant size"),value(pendant,"Chain")],["12 mm","Pendant only, With 16 in chain"]);
  const set=describe({details:entries({"Included items":"Ring, earrings"})},{category:"Sets",name:"Ring and earrings set",facts:"Diamonds"});assert.equal(value(set,"Included items"),"Ring, earrings, IGI certificate, gift box");
  // One stated length is not a choice at checkout.
  const chain=describe({},{category:"Chains",name:"Rope Chain",facts:"14K gold\nLength: 18 inches"});assert.deepEqual(["Length","Adjustability","Material"].map(l=>value(chain,l)),['18" (custom on request)',"We'll make a custom length on request.","Solid 14K Gold"]);
});
test("a closure in the facts replaces the usual box clasp",()=>{
  const closure=(facts,details={})=>value(describe({details:entries(details)},{category:"Bracelets",name:"Bracelet",facts}),"Closure"),usual="Box clasp with safety latch";
  for(const facts of ["Diamond","Closure: Box clasp","Clasp: box clasp with safety lock","Closure: yes","14K gold, box clasp"])assert.equal(closure(facts),usual,facts);
  assert.equal(closure("Closure: Lobster clasp"),"Lobster clasp");
  assert.equal(closure("Diamond, lobster clasp",{Closure:"Lobster clasp"}),"Lobster clasp");
  assert.equal(closure("Stretch bracelet",{Closure:"Box clasp"}),ASK);
});
test("shop standards give way to facts that contradict them",()=>{
  const made=facts=>describe({},{category:"Bracelets",name:"Bracelet",facts});
  for(const [grade,shown] of [["F/VS1","E-F / VS-VVS"],["E-F color, VVS clarity","E-F / VS-VVS"],["G/SI1","G/SI1"],["D/VVS1","D/VVS1"],["Fancy pink / VS1","Fancy pink / VS1"]])assert.equal(value(made("Diamond\nColor/clarity: "+grade),"Color / clarity"),shown);
  assert.match(made("Diamond\nColor/clarity: G/SI1").notes.join(),/outside the shop standard/);
  assert.equal(value(made("Diamond, G SI1"),"Color / clarity"),"G SI1");
  assert.equal(value(made("Black diamonds"),"Color / clarity"),ASK);
  const natural=made("0.5 ct natural diamonds");assert.doesNotMatch(natural.text,/lab grown|IGI|E-F/i);assert.match(natural.notes.join(),/natural diamond/);
  assert.equal(value(made("Diamond\nCertificate: GIA 12"),"Gemstone"),"Lab grown diamond, GIA certified");
  assert.doesNotMatch(made("Diamond\nCertificate: none").text,/IGI/);
  assert.equal(value(made("Gemstone: Ruby and diamond"),"Gemstone"),"Ruby and lab grown diamond");
  assert.doesNotMatch(made("Moissanite").text,/diamond, IGI|E-F/);
  const plated=made("Diamond\nMaterial: 14K gold plated silver");assert.equal(value(plated,"Material"),"14K gold plated silver");assert.doesNotMatch(plated.text,/Solid|18K/);
  assert.equal(value(made("Diamond\nEngraving: yes"),"Personalization"),"Engraving available. Custom length and 18K gold on request. Message us before ordering.");
  // An emerald shape is not an emerald.
  assert.equal(value(describe({},{category:"Bracelets",name:"Emerald Eternity Bracelet",facts:"Gemstone: LGD\nStone shape: Emerald"}),"Gemstone"),"Lab grown diamond, IGI certified");
});
test("weight and number of stones",()=>{
  const weight=facts=>value(describe({},{category:"Bracelets",name:"Bracelet",facts}),"Total diamond weight");
  assert.equal(weight("Diamond\nTotal diamond weight: 5.00 ct\nNumber of stones: 58"),"5.00 CTW (58 diamonds)");
  assert.equal(weight("5 ctw, 58 round lab grown diamonds, 14K gold"),"5 CTW (58 diamonds)");
  assert.equal(weight("Diamond\nTotal diamond weight: approx. 5 ct"),"Approx. 5 CTW");
  assert.equal(weight("Diamond\nTotal diamond weight: 3-5 ct"),"3-5 ct");
  assert.equal(weight("0.10 ct diamonds each"),ASK);
});
test("nothing unproven reaches the description",()=>{
  const p={category:"Necklaces",name:"Necklace",materials:"",facts:"14K gold necklace with emeralds"};
  const made=describe({intro:"A 2 ct diamond necklace.",details:entries({Gemstone:"Natural diamond","Total diamond weight":"5 ct","Color / clarity":"VVS1",Material:"18K gold",Length:"7 inches",Closure:"Lobster clasp"})},p);
  for(const label of ["Gemstone","Total diamond weight","Color / clarity","Length","Closure"])assert.equal(value(made,label),ASK,label);
  assert.equal(value(made,"Material"),"Solid 14K Gold");assert.doesNotMatch(value(made,"Care instructions"),/soapy/);
  assert.match(made.notes.join("\n"),/introduction states/);assert.match(made.notes.join("\n"),/"Lobster clasp" is not in your facts/);
  // A fact wins over a value that leaves out or changes it.
  const shape=v=>value(describe({details:entries({"Stone shape":v})},{...p,facts:"Stone shape: Oval"}),"Stone shape");
  assert.deepEqual([shape("Round"),shape("Oval cut")],["Oval","Oval cut"]);
});
test("the proven part of a value and unlabeled facts are used",()=>{
  const p={category:"Pendants",name:"Heart Pendant",materials:"Gold",facts:"14k gold, CZ stone, box clasp"},made=describe({intro:"A pendant.",details:entries({Gemstone:"Cubic zirconia",Chain:"Box clasp with safety lock"})},p);
  assert.deepEqual(["Material","Gemstone","Chain"].map(l=>value(made,l)),["Solid 14K Gold","Cubic zirconia","Box clasp"]);assert.match(made.notes.join(),/only partly/);
});
test("a piece without stones says so and asks for a check",()=>{
  const p={category:"Chains",name:"Rope Chain",materials:"Gold",facts:"14K gold rope chain\nClasp: Lobster clasp"},made=describe({intro:"A chain.",details:entries({Setting:"Prong",Gemstone:""})},p);
  for(const label of ["Gemstone","Stone shape","Total diamond weight","Color / clarity","Setting"])assert.equal(value(made,label),NONE);
  assert.match(made.notes.join(),/name no stone/);assert.equal(value(made,"Included items"),"Chain, gift box");
  // The model saw a stone in the photos: not stated as absent.
  assert.equal(value(describe({details:entries({Gemstone:"Diamond"})},p),"Gemstone"),ASK);
});
test("variations fill material, colour and size; missing ones are named",()=>{
  const o=offered({dimensions:["Material","Length"],rows:["14K Yellow Gold/6 in","18K Rose Gold/7 in","Platinum/7 in"].map(x=>({values:x.split("/")}))});
  assert.deepEqual(o,{metals:["14K Yellow Gold","18K Rose Gold","Platinum"],sizes:["6 in","7 in"]});
  const made=describe({},{...bracelet,facts:"Diamond"},{options:o});
  assert.deepEqual(["Material","Color","Length"].map(l=>value(made,l)),["Solid 14K & 18K Gold, Platinum","Yellow gold or rose gold",'6", 7" (custom on request)']);
  assert.doesNotMatch(made.notes.join(),/no variations/);
  assert.match(describe({},{...bracelet,facts:"Diamond"}).notes.join(),/several metals, gold colors and lengths, but this listing has no variations/);
  assert.deepEqual(offered(),{metals:[],sizes:[]});
});
test("own shipping text is kept, the former standard is replaced",()=>{
  assert.equal(shippingText("Made to order items ship in 10 to 20 days.\r\nIn stock items ship in 5 to 10 days.\r\nOur team member will assist you through the shipping process."),SHIPPING_LINES);
  assert.equal(shippingText(""),SHIPPING_LINES);assert.equal(shippingText(" Ships in 3 days. "),"Ships in 3 days.");
});
test("the prompt asks only for open fields and states the settled ones",()=>{
  const {labels,settled}=plan(bracelet,options);
  assert.deepEqual(labels,["Product type","Design","Style","Role","Stone shape","Setting"]);assert.equal(settled.Closure,"Box clasp with safety latch");
  assert.match(listingPrompt({...bracelet,category:"Rings",facts:"Diamond"}),/in this order: Product type, Design, Style, Role, Stone shape, Total diamond weight, Setting, Ring size, Band width\./);
  assert.match(listingPrompt(bracelet,{},options),/"materialOptions":\["9K White Gold"/);
});
