import test from "node:test";
import assert from "node:assert/strict";
import {verifiedVideo,videoSeconds} from "../extension/video.mjs";
const box=(type,...parts)=>{const body=Buffer.concat(parts.map(p=>Buffer.from(p))),head=Buffer.alloc(8);head.writeUInt32BE(body.length+8);head.write(type,4,"latin1");return Buffer.concat([head,body])};
function mvhd(seconds,long=false){
  const b=Buffer.alloc(long?112:100);b[0]=long?1:0;
  if(long){b.writeUInt32BE(600,20);b.writeBigUInt64BE(BigInt(Math.round(seconds*600)),24)}else{b.writeUInt32BE(1000,12);b.writeUInt32BE(Math.round(seconds*1000),16)}
  return box("mvhd",b);
}
const film=(...parts)=>new File([box("ftyp",Buffer.from("isom0000")),...parts],"a.mp4",{type:"video/mp4"});
test("length is read wherever the header is",async()=>{
  assert.equal(await videoSeconds(film(box("moov",mvhd(7.5)))),7.5);
  assert.equal(await videoSeconds(film(box("mdat",Buffer.alloc(5000)),box("moov",box("udta",[1,2]),mvhd(12,true)))),12);
  for(const broken of [film(),film(box("moov")),film(box("moov",box("mvhd",[0]))),film([0,0,0,3,1,1,1,1])])assert.equal(await videoSeconds(broken),null);
});
test("only 5 to 15 seconds are accepted, an unknown length is left to Etsy",async()=>{
  for(const ok of [5,15,4.95,15.05])assert.equal((await verifiedVideo(film(box("moov",mvhd(ok))))).kind,"video");
  await assert.rejects(verifiedVideo(film(box("moov",mvhd(4)))),/4 seconds long. Etsy accepts 5 to 15/);
  await assert.rejects(verifiedVideo(film(box("moov",mvhd(31.24)))),/31.2 seconds/);
  assert.equal((await verifiedVideo(film())).mime,"video/mp4");
  await assert.rejects(verifiedVideo(new File(["not a video file"],"a.mp4",{type:"video/mp4"})),/Invalid MP4/);
});
