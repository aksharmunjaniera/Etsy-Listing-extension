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
