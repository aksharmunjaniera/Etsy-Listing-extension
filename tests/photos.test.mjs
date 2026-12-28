import test from "node:test";
import assert from "node:assert/strict";
import {moveItem,fittedSize,preparePhotos} from "../extension/photos.mjs";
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
