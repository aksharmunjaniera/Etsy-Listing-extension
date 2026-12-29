import test from "node:test";
import assert from "node:assert/strict";
import {buildJob,folderProblems,parseCsv,planFolder,readSheet,sampleSheet} from "../extension/jobs.mjs";
const template={name:"Ring",preset:{category:"Rings",name:"Diamond Ring",facts:"Solid gold.",materials:"Gold",price:"",quantity:"5",production:"",shipping:"",etsy:{shipping_profile_id:"2",gpsr_manufacturer:"seller"},
  choices:{purities:["14K","18K"],colours:["Yellow Gold"],metals:["Platinum"],sizes:["US 6","US 7"],prices:{"14K":"900","18K":"1100",Platinum:"1500"},extras:{},shared:false}}};
const plain={name:"Plain",preset:{category:"Chains",name:"Gold Chain",facts:"14K gold.",materials:"Gold",price:"500",quantity:"3",dimensions:"",variants:"",etsy:{}}};
test("CSV of Excel and Sheets is read",()=>{
  assert.deepEqual(parseCsv('\uFEFFsku;price\r\nA;"1;2"\r\n\r\nB;"say ""hi""\nthere"\r\n'),{delimiter:";",rows:[["sku","price"],["A","1;2"],["B",'say "hi"\nthere']]});
  assert.deepEqual(parseCsv("a\tb\n1\t2").rows,[["a","b"],["1","2"]]);
  assert.throws(()=>parseCsv('a,b\n"open,1'),/never ends/);
});
test("CSV columns, numbers and problems",()=>{
  const s=readSheet('SKU;Product Name;Price;14k gold;Price for platinum;Colour\nA;"Ring; oval";1299,50;1000;;red\nB;;"1.299,00";;;\nb;;1;;;\n;x;;;;\n');
  assert.deepEqual([s.products.size,s.unused,s.problems],[2,["Colour"],["Row 5 has no SKU."]]);
  const a=s.products.get("a");assert.deepEqual([a.name,a.price,a.prices,a.problems],["Ring; oval","1299.50",{"14K":"1000"},[]]);
  assert.equal(s.products.get("b").problems.length,2);
  assert.throws(()=>readSheet("name,price\nA,1"),/named sku/);assert.throws(()=>readSheet("sku"),/at least one/);
  // The comma is no decimal sign in a comma-separated file.
  assert.match(readSheet('sku,price\nA,"12,50"').products.get("a").problems[0],/plain number/);
  assert.match(readSheet("sku,price,quantity\nA,$5,0").products.get("a").problems.join(),/price.*quantity/);
});
test("the downloaded CSV can be read back",()=>{
  const s=readSheet(sampleSheet(["ERA-1","ERA-2"]));assert.deepEqual([[...s.products.keys()],s.unused,s.problems],[["era-1","era-2"],[],[]]);
});
test("template and CSV make one product",()=>{
  const row=readSheet("sku,name,facts,18K\nERA-1,Oval Ring,1.20 ct oval.,1250").products.get("era-1"),plan=planFolder({sku:"ERA-1",row,template});
  assert.deepEqual(folderProblems(plan,3,{}),[]);
  const job=buildJob({...plan,defaults:{shipping_profile_id:"9",taxonomy_id:"20"},product:{...plan.product,images:[{mime:"image/png",kind:"render",blob:{size:1}}]}});
  assert.deepEqual([job.status,job.product.name,job.product.facts,job.details.price,job.details.quantity],["queued","Oval Ring","Solid gold.\n1.20 ct oval.","900","5"]);
  assert.equal(job.details.variants.split("\n").length,6);assert.match(job.details.variants,/ERA-1-18KYG-6 \| 18K Yellow Gold \/ US 6 \| 1250 \| 5/);
  assert.deepEqual(job.etsyDetails,{shipping_profile_id:"2",taxonomy_id:"20",gpsr_manufacturer:"seller",confirm:false});
  // The template itself is not changed.
  assert.equal(template.preset.choices.prices["18K"],"1100");
});
test("what would be ignored or wrong is named before the start",()=>{
  const problems=(csv,t,photos=1)=>folderProblems(planFolder({sku:"X",row:csv?readSheet(csv).products.get("x"):{},template:t,templates:[template,plain]}),photos,{}).join("|");
  assert.match(problems("sku,price\nX,5",template),/would be ignored/);
  assert.match(problems("sku,10K\nX,5",template),/does not offer 10K/);
  assert.match(problems("sku,14K\nX,5",plain),/does not offer 14K/);
  assert.match(problems("sku,template\nX,nope",plain),/no template named/);
  assert.match(problems("sku,category\nX,Shoes",null),/unknown category/i);
  assert.match(problems("sku,category\nX,rings",plain),/differs/);
  assert.match(problems("",null),/Choose a template/);
  assert.match(problems("sku,category\nX,Rings",null),/product name.*Enter the product details/);
  assert.equal(problems("sku,template,price\nX,plain,650",template),"");
  assert.match(problems("",plain,0),/No JPG/);assert.match(problems("",plain,21),/at most 20/);
  assert.match(folderProblems(planFolder({sku:"bad sku",template:plain}),1,{}).join(),/valid SKU/);
});
