import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {loadGeminiKey,loadServerKey,saveGeminiKey,saveServerKey} from "../extension/keys.mjs";
function area(){
  const data={};
  return {data,get:async names=>Object.fromEntries([].concat(names).filter(n=>n in data).map(n=>[n,data[n]])),set:async next=>{Object.assign(data,next)},remove:async name=>{delete data[name]}};
}
const start=()=>{globalThis.chrome={storage:{session:area(),local:area()}};return chrome.storage};
const restart=()=>{chrome.storage.session=area()};
test("a key is forgotten with Chrome unless it is remembered",async()=>{
  const store=start();await saveGeminiKey("g",false);await saveServerKey("s","https://a.up.railway.app",false);
  assert.deepEqual(store.local.data,{});assert.equal((await loadGeminiKey()).key,"g");
  restart();assert.deepEqual([(await loadGeminiKey()).key,(await loadServerKey("https://a.up.railway.app")).key],["",""]);
  await saveGeminiKey("g",true);await saveServerKey("s","https://a.up.railway.app",true);restart();
  assert.deepEqual(await loadGeminiKey(),{key:"g",remembered:true});assert.deepEqual(await loadServerKey("https://a.up.railway.app"),{key:"s",remembered:true});
});
test("removing the tick and forgetting delete the stored copy",async()=>{
  const store=start();await saveGeminiKey("g",true);await saveGeminiKey("g",false);assert.deepEqual(store.local.data,{});assert.equal((await loadGeminiKey()).key,"g");
  await saveServerKey("s","https://a.up.railway.app",true);await saveServerKey("","https://a.up.railway.app",false);
  assert.deepEqual(store.local.data,{});assert.equal((await loadServerKey("https://a.up.railway.app")).key,"");
});
test("a server key is never used for another address",async()=>{
  start();await saveServerKey("s","https://a.up.railway.app",true);
  assert.deepEqual(await loadServerKey("https://b.up.railway.app"),{key:"",remembered:false});
  restart();assert.deepEqual(await loadServerKey("https://b.up.railway.app"),{key:"",remembered:false});
});
test("a session key of version 0.14 is still found",async()=>{
  start();await chrome.storage.session.set({geminiKey:"g",backendKey:"s"});
  assert.equal((await loadGeminiKey()).key,"g");assert.equal((await loadServerKey("http://127.0.0.1:8765")).key,"s");
});
test("no backup request contains a key",()=>{
  const source=readFileSync(new URL("../extension/backup.mjs",import.meta.url),"utf8");
  assert.doesNotMatch(source,/keys\.mjs|state\.key|remembered/);assert.doesNotMatch(source,/api\([^)]*backendKey/);
});
