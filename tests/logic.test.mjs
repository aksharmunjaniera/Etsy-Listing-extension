import test from "node:test";
import assert from "node:assert/strict";
import {prepareGeneratedListing,repairTags,listingPrompt,generate,generatePart,composeDescription,safeAltTexts,activeModel,MODELS} from "../extension/ai.mjs";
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

test("Gemini tags are repaired without losing the listing",()=>{
  assert.deepEqual(repairTags(["Gold ring","gold  ring","rings & bands","14k, gift","x".repeat(21),"Women’s ring!",7,""]),["Gold ring","rings and bands","14k","gift","Women's ring"]);
  assert.deepEqual(repairTags("gold ring"),[]);
  const raw=mockGenerate(p),result=prepareGeneratedListing({...raw,tags:["gold ring"]},p);
  assert.equal(result.title,raw.title);
  assert.match(result.warnings[0],/Add 12 more/);
  assert.throws(()=>cleanResult(result),/exactly 13 tags/);
});
test("listing prompt follows the category and assumes no material",()=>{
  const prompt=listingPrompt({...p,category:"Rings"});
  assert.match(prompt,/heading Ring Details/);
  assert.match(prompt,/fewer than 15 words/);
  assert.match(prompt,/Do not assume the piece is gold/);
});
test("generation retries, falls back and tops up tags",async()=>{
  const real=globalThis.fetch,settings={mode:"gemini",key:"k",consent:true},input={...p,images:[]},raw=mockGenerate(p);
  const reply=body=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify(body)}]}}],usageMetadata:{totalTokenCount:10}});
  const fail=status=>new Response("{}",{status});
  async function run(replies){
    const bodies=[];globalThis.fetch=async(url,init)=>{bodies.push(JSON.parse(init.body));return replies.shift()};
    return {...await generate(input,settings,undefined,async()=>{}),bodies};
  }
  try{
    const ok=await run([fail(503),fail(400),reply({...raw,tags:raw.tags.slice(0,11)}),reply({tags:["spare one","spare two"]})]);
    assert.equal(ok.result.tags.length,13);
    assert.equal(ok.usage.totalTokenCount,20);
    assert.ok(ok.bodies[0].generationConfig.responseJsonSchema);
    assert.equal(ok.bodies[2].generationConfig.responseJsonSchema,undefined);
    const short=await run([reply({...raw,tags:["one"]}),fail(403)]);
    assert.equal(short.result.tags.length,1);
    await assert.rejects(run([fail(429),fail(429),fail(429)]),/HTTP 429/);
  }finally{globalThis.fetch=real}
});

test("descriptions always follow the ERA format",()=>{
  const text=composeDescription({intro:"Intro sentence.",details:[{label:"Care",value:"Soft brush"},{label:"product type",value:"Tennis bracelet"},{label:"Unknown",value:"x"},{label:"Length",value:" "}]},"Bracelets","Line one\nLine two");
  assert.equal(text,"Intro sentence.\n\nBracelet Details\n• Product type: Tennis bracelet\n• Care: Soft brush\n\nShipping\nLine one\nLine two");
  assert.equal(composeDescription({description:"Plain text"},"Rings"),"Plain text");
});
test("one part is generated alone, without photos",async()=>{
  const real=globalThis.fetch,settings={mode:"gemini",key:"k",consent:true,photoDetail:"medium",shippingNote:"Ships soon"},current={...mockGenerate(p),title:"Old title"},sent=[];
  let answer;globalThis.fetch=async(url,init)=>{sent.push({url,...JSON.parse(init.body)});return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(answer)}]},finishReason:answer.stop}],usageMetadata:{totalTokenCount:5}})};
  try{
    answer={title:"New gold ring"};
    assert.deepEqual(await generatePart("title",p,current,settings),{value:"New gold ring",usage:{totalTokenCount:5}});
    assert.deepEqual(Object.keys(sent[0].generationConfig.responseJsonSchema.properties),["title"]);
    assert.equal(sent[0].contents[0].parts.length,1);
    assert.equal(sent[0].generationConfig.mediaResolution,undefined);
    assert.match(sent[0].contents[0].parts[0].text,/Old title/);
    answer={tags:["fresh tag","second tag"]};
    const tags=(await generatePart("tags",p,current,settings)).value;
    assert.deepEqual([tags.length,...tags.slice(0,3)],[13,"fresh tag","second tag",current.tags[0]]);
    answer={intro:"Intro.",details:[{label:"Material",value:"Gold"}]};
    assert.match((await generatePart("description",{...p,category:"Rings"},current,settings)).value,/^Intro\.\n\nRing Details\n• Material: Gold\n\nShipping\nShips soon$/);
    answer={title:" "};await assert.rejects(generatePart("title",p,current,settings),/no usable title/);
    answer={title:"x",stop:"MAX_TOKENS"};await assert.rejects(generatePart("title",p,current,settings),/cut off/);
    await assert.rejects(generatePart("title",p,current,{...settings,consent:false}),/Allow sending/);
  }finally{globalThis.fetch=real}
});
test("alt texts never state what a photo cannot prove",()=>{
  const facts={name:"Tennis bracelet",facts:"14K gold, lab grown diamond",materials:"Gold"};
  assert.deepEqual(safeAltTexts(["A gold  bracelet on a wrist.","A 2 ct natural diamond bracelet.","A lab grown diamond bracelet in 14K gold.","fourth"],facts),["A gold bracelet on a wrist.","","A lab grown diamond bracelet in 14K gold."]);
  assert.deepEqual(safeAltTexts(["x".repeat(251)],facts),[""]);
  assert.deepEqual(safeAltTexts(undefined,facts),[]);
});
test("a listed model is replaced when Google may switch it off",()=>{
  assert.equal(activeModel(""),MODELS[0].id);
  assert.equal(activeModel(MODELS[0].id,Date.parse("2027-05-06")),MODELS[0].id);
  assert.equal(activeModel(MODELS[0].id,Date.parse("2027-05-08")),"gemini-3.5-flash-lite");
  assert.equal(activeModel("my-model",Date.parse("2030-01-01")),"my-model");
});
