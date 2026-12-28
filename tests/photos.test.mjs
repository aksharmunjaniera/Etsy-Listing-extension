import test from "node:test";
import assert from "node:assert/strict";
import {moveItem,fittedSize,preparePhotos,altText,applyAltTexts} from "../extension/photos.mjs";
const MB=1024*1024;
const file=(name,size,type="image/png")=>({name,size,type});
const tools={check:async()=>{},resize:async(f,limit)=>file(f.name.replace(".png",".jpg"),limit-1,"image/jpeg")};
test("photos move to the requested position",()=>{
  assert.deepEqual(moveItem([1,2,3],2,0),[3,1,2]);
  assert.deepEqual(moveItem([1,2,3],0,2),[2,3,1]);
  assert.deepEqual(moveItem([1,2,3],0,9),[1,2,3]);
  assert.deepEqual(fittedSize(6000,3000,3000),[3000,1500]);
  assert.deepEqual(fittedSize(100,50,3000),[100,50]);
});
test("large photos are resized and never marked genuine",async()=>{
  const one=await preparePhotos([file("a.png",9*MB),file("b.png",MB)],[],tools);
  assert.equal(one.resized,1);
  assert.deepEqual(one.images.map(i=>[i.name,i.kind]),[["a.jpg","render"],["b.png","render"]]);
  const many=await preparePhotos(Array.from({length:8},(_,n)=>file(n+".png",6*MB)),[],tools);
  assert.equal(many.resized,8);
  await assert.rejects(preparePhotos(Array.from({length:21},()=>file("x.png",1)),[],tools),/20 photos/);
  await assert.rejects(preparePhotos([file("empty.png",0)],[],tools),/empty/);
});
test("every photo has an alt text, and the seller's own words win",()=>{
  const product={name:"Tennis bracelet"};
  assert.equal(altText(product,{name:"rose-gold-2.jpg",kind:"original"}),"Tennis bracelet in rose gold");
  assert.equal(altText(product,{name:"box.jpg",kind:"packaging"}),"Packaging of Tennis bracelet");
  assert.equal(altText(product,{name:"a.jpg",alt:" My  text "}),"My text");
  assert.equal(altText({name:"x".repeat(300)},{name:"a.jpg"}).length,250);
  const photo=(name,more)=>({name,blob:{size:1},...more}),sent=[photo("a"),photo("b"),photo("c")];
  const now=[photo("c",{alt:"old",altBy:"ai"}),photo("a",{alt:"mine"}),photo("b"),photo("d")];
  applyAltTexts(now,sent,["A","B",""]);
  assert.deepEqual(now.map(x=>[x.alt,x.altBy]),[[undefined,undefined],["mine",undefined],["B","ai"],[undefined,undefined]]);
});
