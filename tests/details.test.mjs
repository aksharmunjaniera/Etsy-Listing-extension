import test from "node:test";
import assert from "node:assert/strict";
import {fingerprint,isDetailsFile,mergeFacts,refuseDetails,removeFacts,safeDetails} from "../extension/details.mjs";
import {readDetails} from "../extension/ai.mjs";
import {addDetails,buildJob,folderProblems,planFolder} from "../extension/jobs.mjs";
import {livePayload} from "../extension/etsy.mjs";
const text="STYLE NO: ERA 25346 | Oval Hoop | 14KT YG | NET WT 3.250 gm | LGD 1.20 cts 24 pcs F/VS1 | Dia 18 mm | Lock: Hinged | Price $1,299.00 | Cost 640 | IGI 5521 | Vendor: Shree";
const raw={text,sku:"ERA 25346",name:"Oval Lab Grown Diamond Hoop Earrings",category:"Earrings",metal:"14K Yellow Gold",metalWeight:"3.25 g",stone:"Lab grown diamond",stoneShape:"Oval",stoneWeight:"1.20 ct",stoneCount:"24",quality:"F/VS1",setting:"",closure:"Hinged",certificate:"IGI 5521",materials:"Gold, lab-grown diamond",measurements:[{label:"Hoop diameter",value:"18 mm"}],price:"1299",priceLabel:"Price",currency:"$",quantity:"",metalPrices:[],colours:[],sizes:[],other:[{label:"Cost",value:"640"},{label:"Vendor",value:"Shree"}],unclear:[]};
test("a sheet fills the form and the facts",()=>{
  const d=safeDetails(raw,"USD");
  assert.deepEqual(d.form,{sku:"ERA-25346",name:"Oval Lab Grown Diamond Hoop Earrings",category:"Earrings",materials:"Gold, lab grown diamond",price:"1299"});
  assert.deepEqual(d.facts,["Metal: 14K Yellow Gold","Metal weight: 3.25 g","Gemstone: Lab grown diamond","Stone shape: Oval","Total diamond weight: 1.20 ct","Number of stones: 24","Color/clarity: F/VS1","Closure: Hinged","Certificate: IGI 5521","Hoop diameter: 18 mm"]);
  assert.deepEqual([d.choices,d.notes],[null,[]]);
});
test("what the image does not say is never filled in",()=>{
  const d=safeDetails({...raw,sku:"ERA-99999",name:"Solid Gold Hoops",metal:"18K Yellow Gold",metalWeight:"3.52 g",stone:"Natural diamond",category:"",price:"1399",unclear:["Second line is blurred"]},"USD");
  assert.equal(d.form.sku||d.form.name||d.form.price||d.form.category,undefined);assert.ok(!d.facts.some(f=>/^Metal|Gemstone/.test(f)));
  const notes=d.notes.join("|");for(const part of ["Category","ERA-99999","Solid Gold Hoops","18K","3.52","Natural","1399","blurred"])assert.ok(notes.includes(part),part);
  assert.throws(()=>safeDetails({...raw,text:""}),/No text/);assert.throws(()=>safeDetails(null),/No text/);
});
test("a purity needs a purity as proof",()=>{
  const metal=(value,sheet)=>safeDetails({...raw,text:sheet,metal:value}).facts.find(f=>f.startsWith("Metal:"));
  assert.equal(metal("18K Gold","18 mm gold"),undefined);assert.equal(metal("8K Gold","18K gold"),undefined);
  for(const sheet of ["18KT gold","18 K gold","18KY","18ct gold","18 carat yellow gold"])assert.equal(metal("18K Gold",sheet),"Metal: 18K Gold",sheet);
});
test("only a selling price in the shop currency is used",()=>{
  const price=(x,shop="USD")=>{const d=safeDetails({...raw,...x},shop);return [d.form.price,d.notes.filter(n=>n.startsWith("Price")).length]};
  assert.deepEqual(price({price:"640",priceLabel:"Cost"}),[undefined,1]);
  assert.deepEqual(price({currency:"₹"}),[undefined,1]);assert.deepEqual(price({currency:"INR"},"INR"),["1299",0]);assert.deepEqual(price({currency:"US$"}),["1299",0]);
  assert.deepEqual(price({},""),["1299",1]);assert.deepEqual(price({currency:""}),["1299",0]);
  assert.equal(safeDetails({...raw,text:"SKU ERA-25346 MRP 1,25,000",price:"125000",currency:"Rs."},"INR").form.price,"125000");
});
test("several priced metals and sizes become variations, one becomes a fact",()=>{
  const many={...raw,text:text+" 14K 900 18K 1,150 Yellow White 6 7 8",category:"Rings",price:"",metalPrices:[{metal:"14KT",price:"900"},{metal:"18K",price:"1150"},{metal:"22K",price:"2000"}],colours:["Yellow Gold","White Gold"],sizes:["6","7","US 8"]};
  const d=safeDetails(many,"USD");
  assert.deepEqual([d.choices.purities,d.choices.colours,d.choices.prices,d.choices.sizes],[["14K","18K"],["Yellow Gold","White Gold"],{"14K":"900","18K":"1150"},["6","7","US 8"]]);assert.match(d.notes.join(),/22K/);
  const one=safeDetails({...many,metalPrices:[{metal:"14K",price:"900"}],sizes:["7"]},"USD");
  assert.equal(one.choices,null);assert.equal(one.form.price,"900");assert.ok(one.facts.includes("Ring size: 7"));
});
test("facts of a template are replaced, typed ones are kept",()=>{
  assert.equal(mergeFacts("Solid gold.\nGemstone: Ruby",["Gemstone: Diamond","Length: 7 in"]),"Solid gold.\nGemstone: Diamond\nLength: 7 in");
  assert.equal(mergeFacts("gemstone: Ruby",["Gemstone: Diamond","Length: 7 in"],true),"gemstone: Ruby\nLength: 7 in");
  assert.equal(removeFacts("Mine\nLength: 7 in",["Length: 7 in"]),"Mine");
});
test("the details image is recognised in a folder and refused as a photo",async()=>{
  for(const n of ["details.jpg","Product-Details.png","spec sheet.webp","specs_1.jpg","specification.png"])assert.ok(isDetailsFile(n),n);
  for(const n of ["detail.jpg","ring-details-closeup.jpg","special.jpg","1.png"])assert.ok(!isDetailsFile(n),n);
  const file=new File(["sheet"],"x.png",{type:"image/png"}),hash=await fingerprint(file);
  await assert.rejects(refuseDetails([new File(["photo"],"a.png"),new File(["sheet"],"renamed.png")],hash),/renamed.png is the product details image/);
  await refuseDetails([new File(["photo"],"a.png")],hash);await refuseDetails([file],undefined);
});
const image={mime:"image/png",kind:"original",name:"a.png",blob:{size:1}};
test("a folder with a details image needs no template, and nothing of the image reaches Etsy",()=>{
  const context={defaults:{taxonomy_id:"20",shipping_profile_id:"2",readiness_state_id:"3",who_made:"i_did",when_made:"made_to_order"}},sku="ERA-25346";
  assert.deepEqual(folderProblems(planFolder({sku}),2,{unread:{}}),[]);assert.match(folderProblems(planFolder({sku:"a b"}),0,{unread:{problems:["CSV wrong"]}}).join(),/CSV wrong.*valid SKU.*No JPG/);
  const found=safeDetails(raw,"USD"),plan=planFolder({sku,row:addDetails(sku,{price:"1200",prices:{},sku,problems:[]},found)});
  assert.deepEqual(folderProblems(plan,2,context),[]);assert.deepEqual([plan.sale.price,plan.product.category],["1200","Earrings"]);
  assert.match(addDetails("OTHER",undefined,found).problems.join(),/shows the SKU ERA-25346/);
  // CSV metal prices replace the single price of the image, and empty CSV cells do not hide what the image says.
  const row=addDetails(sku,{name:"",category:"",prices:{"14K":"900"}},found);assert.deepEqual([row.price,row.category,row.prices],[undefined,"Earrings",{"14K":"900"}]);
  const job=buildJob({...plan,...context,sale:{...plan.sale,quantity:"1"},product:{...plan.product,images:[image],detailsHash:"abc123hash"}});job.detailNotes=["note text"];
  job.result={title:"Oval hoop earrings",description:"Hoops",tags:[]};
  const sent=JSON.stringify(livePayload(job,{...job.etsyDetails,confirm:true}));assert.ok(!/abc123hash|note text|Shree|640/.test(sent),sent);
});
test("reading needs Gemini and consent",async()=>{
  for(const s of [{mode:"mock"},{mode:"gemini"},{mode:"gemini",key:"k"}])await assert.rejects(readDetails({reference:image},s),/Gemini/);
});
