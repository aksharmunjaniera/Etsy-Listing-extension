import test from "node:test";
import assert from "node:assert/strict";
import {backendUrl,localApi} from "../extension/etsy.mjs";
test("only exact local or Railway HTTPS backend origins",()=>{
 assert.equal(backendUrl("https://era-backend.up.railway.app/"),"https://era-backend.up.railway.app");
 assert.equal(backendUrl(),"http://127.0.0.1:8765");
 for(const value of ["https://bad.example.com","http://era.up.railway.app","https://era.up.railway.app/evil","https://bad@era.up.railway.app","https://era.up.railway.app.evil.net"])assert.throws(()=>backendUrl(value));
});
test("backend requests never follow redirects",async()=>{
 const old=globalThis.fetch;
 try{
 globalThis.fetch=async(url,opts)=>{assert.equal(url,"https://era.up.railway.app/status");assert.equal(opts.redirect,"error");assert.equal(opts.headers["X-Studio-Key"],"test-only");return{ok:true,json:async()=>({cloud:true})}};
 assert.deepEqual(await localApi("test-only","/status",undefined,"https://era.up.railway.app"),{cloud:true});
 await assert.rejects(localApi("test-only","//evil.com"));
 }finally{globalThis.fetch=old}
});
test("backend reads are repeated once, writes never",async()=>{
 const real=globalThis.fetch;let calls=0;const answers=list=>{calls=0;globalThis.fetch=async()=>{const x=list[calls++];if(x instanceof Error)throw x;return new Response(x[1],{status:x[0]})}},wait=async()=>{};
 try{
  answers([new TypeError("Failed to fetch"),[200,"{\"a\":1}"]]);assert.deepEqual(await localApi("k","/status",undefined,undefined,wait),{a:1});assert.equal(calls,2);
  answers([[503,"down"],[200,"[]"]]);assert.deepEqual(await localApi("k","/drafts",undefined,undefined,wait),[]);
  answers([new TypeError("Failed to fetch")]);await assert.rejects(localApi("k","/drafts",{},undefined,wait),/cannot be reached/);assert.equal(calls,1);
  answers([[409,"{\"error\":\"SKU used\"}"]]);await assert.rejects(localApi("k","/drafts",{},undefined,wait),e=>e.status===409&&e.message==="SKU used");
  answers([Object.assign(Error("x"),{name:"TimeoutError"})]);await assert.rejects(localApi("k","/status",undefined,undefined,wait),/did not answer within 90/);assert.equal(calls,1);
 }finally{globalThis.fetch=real}
});
