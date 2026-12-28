import test from "node:test";import assert from "node:assert/strict";
import {draftMediaOrder,identifiableMedia,standardDescription,materialRows,templateDetails,parseLengths,mediaOrder,referenceEligibility,referencePayload} from "../extension/template.mjs";
import {parseVariants} from "../extension/logic.mjs";
import {sourceConflicts} from "../extension/etsy.mjs";
test("ERA six material variants use input prices and same quantity",()=>{
 const d=templateDetails({quantity:"10"},"EJB7008-5.0CT-14K-YG",500,800);
 const v=parseVariants(d.variants,d.dimensions);
 assert.equal(v.rows.length,6);assert.equal(v.dimensions[0],"Material");
 assert.deepEqual(v.rows.map(x=>x.price),[500,500,500,800,800,800]);
 assert(v.rows.every(x=>x.quantity===10));assert.equal(v.rows[5].sku,"EJB7008-5.0CT-18K-WG");assert(d.sharedQuantity);
 assert.throws(()=>materialRows("SKU",500,"",10),/verified/);
});
test("lengths and photo order",()=>{
 assert.deepEqual(parseLengths("7 inch, 7.5 inch"),["7 inch","7.5 inch"]);
 assert.throws(()=>parseLengths("7 inch,7 inch"),/unique/);
 let names=["FAQ.jpg","Rose Gold render.png","White Gold model.jpg","Yellow Gold render.png","Yellow Gold model.jpg","White Gold render.png","Rose Gold model.jpg","Packaging.png"];
 let images=names.map(name=>({name,kind:/packaging/i.test(name)?"packaging":/model/i.test(name)?"generated":"render"}));
 assert.deepEqual(mediaOrder(images).map(x=>x.name),[names[3],names[4],names[5],names[2],names[1],names[6],names[7],names[0]]);
});
test("reference error is blocked",()=>{
 let p={sku:"EJB7008-5.0CT-14K-YG",category:"Bracelets",name:"Tennis Bracelet",images:[]};
 assert.equal(sourceConflicts(p,{description:"4.29 ctw in total. [N] diamonds"}).length,2);
});

test("reference only allowed for matching bracelet taxonomy",()=>{
 const ref={listing_id:"4646882900",shop_id:"10",taxonomy_id:1681,attributes:[{property_id:308,values:["Diamond"]}]};
 assert.equal(referenceEligibility("Rings",1681,ref).canCopy,false);
 assert.equal(referenceEligibility("Bracelets",1682,ref).canCopy,false);
 assert.equal(referenceEligibility("Bracelets",1681,null).canCopy,false);
 assert.equal(referenceEligibility("Bracelets",1681,{...ref,attributes:[]}).canCopy,false);
 assert.equal(referenceEligibility("Bracelets","1681",ref).canCopy,true);
 assert.deepEqual(referencePayload("Rings",123,ref,false),{reference_attributes:false});
 assert.deepEqual(referencePayload("Bracelets",1681,null,false),{reference_attributes:false});
 assert.throws(()=>referencePayload("Rings",123,ref,true),/bracelets only/);
 assert.equal(referencePayload("Bracelets",1681,ref,true).reference_attributes,true);
});

test("ERA description uses plain-text category heading and bullets",()=>{
 assert.equal(standardDescription("Intro.\n\n### Product Details\n*   **Gemstone:** Diamond\n- Length: 7 inches","Bracelets"),"Intro.\n\nBracelet Details\n\u2022 Gemstone: Diamond\n\u2022 Length: 7 inches");
});

test("Numbered media stays in seller-selected order",()=>{
 assert.equal(identifiableMedia([{name:"1.png",kind:"original"}]),false);
 assert.equal(identifiableMedia([{name:"Yellow Gold model.png",kind:"generated"},{name:"White Gold product.png",kind:"original"}]),true);
});

test("Quantity rejects a price or values over Etsy limit",()=>{
 assert.throws(()=>materialRows("SKU",1999,2999,2999),/1-999/);
 assert.equal(materialRows("SKU",1999,2999,10).split("\n").length,6);
});
test("Inline master heading becomes separate paragraph",()=>{
 assert.equal(standardDescription("Intro. Bracelet Details\n* Design: Pear","Bracelets"),"Intro.\n\nBracelet Details\n\u2022 Design: Pear");
});
test("Automatic media order prioritizes seller classified original",()=>{
 assert.deepEqual(draftMediaOrder([{name:"1.png",kind:"generated"},{name:"2.png",kind:"original"},{name:"3.png",kind:"packaging"}]).map(x=>x.name),["2.png","1.png","3.png"]);
});
