import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {count,draftText,explain,stepText,noteField} from "../extension/messages.mjs";
import {statusLabels} from "../extension/logic.mjs";
const html=readFileSync(new URL("../extension/index.html",import.meta.url),"utf8");
test("technical errors become plain ones and keep the original",()=>{
  for(const [raw,text,field] of [
    ["Gemini HTTP 403. Check model, key, billing and quota.",/did not accept your key/,"key"],
    ["Gemini HTTP 429. Check model, key, billing and quota.",/reached its limit/],
    ["Gemini HTTP 503. Check model, key, billing and quota.",/not available at the moment/],
    ["Etsy HTTP 401: {\"error\":\"invalid_token\"}",/Authorize the shop again/,"connectEtsy"],
    ["Server not ready (HTTP 502). Check the Railway deployment.",/still starting/,"backendKey"],
  ]){
    const found=explain(raw);assert.match(found.text,text,raw);assert.equal(found.detail,raw);assert.equal(found.action?.field,field,raw);assert.doesNotMatch(found.text,/HTTP/);
  }
});
test("a missing key leads to its field and needs no second text",()=>{
  for(const [raw,field] of [["Enter your Gemini key in Settings.","key"],["Allow sending product data to Gemini in Settings.","key"],["Connect your server in Settings first.","backendKey"],["Enter your server key first.","backendKey"]])
    assert.deepEqual([explain(raw).text,explain(raw).action?.field,explain(raw).detail],[raw,field,""]);
});
test("the reason of a stopped draft stays readable",()=>{
  const found=explain("Failed at: Creating Etsy draft: Etsy HTTP 400: Shipping profile is invalid");
  assert.match(found.text,/Etsy did not accept the data: Shipping profile is invalid\./);assert.match(found.detail,/HTTP 400/);
  assert.match(explain("Draft 123 exists in Etsy but is not finished. Cause: Etsy HTTP 503").text,/Resume draft.*Reason: Etsy is not available/);
});
test("an unknown message is shown as it is",()=>{
  assert.deepEqual(explain("The video is 31 seconds long."),{text:"The video is 31 seconds long.",action:null,detail:""});
  assert.equal(explain("").text,"Something went wrong.");
});
test("every button in a message leads to an existing field",()=>{
  const source=readFileSync(new URL("../extension/messages.mjs",import.meta.url),"utf8"),fields=[...source.matchAll(/go\("[^"]+","(\w+)"/g)].map(m=>m[1]);
  assert.ok(fields.length>4);for(const id of fields)assert.ok(html.includes('id="'+id+'"'),id);
});
test("steps, states and numbers are words for the seller",()=>{
  assert.equal(stepText("Uploading photo 2/8"),"Uploading photo 2 of 8");assert.equal(stepText("Failed at: Creating Etsy draft"),"Stopped at: Creating the draft");
  assert.equal(draftText({status:"writing",progress:"Uploading photo 2/8"}),"Uploading photo 2 of 8");
  assert.match(draftText({status:"created",progress:""}),/complete/);assert.match(draftText({status:"created",error:"Check rank"}),/points are left/);
  assert.deepEqual([count(1,"photo"),count(2,"photo"),count(2,"match","matches")],["1 photo","2 photos","2 matches"]);
  assert.deepEqual(Object.keys(statusLabels).sort(),["error","etsy_created","generating","prepared","queued","review","simulated"]);
});
test("a note leads to the field it is about",()=>{
  assert.deepEqual(["The title is long","Only 9 tags were written","The introduction states a number","Tagged photo"].map(noteField),["title","tags","description","description"]);
});
