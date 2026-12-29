// Existing Etsy listings: which product facts they state, and which ones still need the standard description. No page access.
import {categoryInfo,categoryNames} from "./categories.mjs";
import {choicesOf,describe,fieldOf,isStandard} from "./description.mjs";
import {categoriesIn,sourceConflicts} from "./etsy.mjs";
import {standardDescription} from "./template.mjs";
export const listingStates=[["active","Active"],["draft","Draft"],["inactive","Inactive"],["sold-out","Sold out"],["expired","Expired"]];
export const stateLabel=value=>listingStates.find(([id])=>id===String(value).replace("_","-"))?.[1]||value;
export const sameText=(a,b)=>String(a??"").split(/\s+/).filter(Boolean).join(" ")===String(b??"").split(/\s+/).filter(Boolean).join(" ");
// The seller's own category match first, then the deepest part of Etsy's category path, then the title.
export function categoryOf(row,leaves=[],mapping={}){
  const own=categoryNames.filter(name=>String(mapping[name]||"")===row.taxonomy_id&&row.taxonomy_id);if(own.length===1)return own[0];
  const path=(leaves.find(([id])=>id===row.taxonomy_id)?.[1]||"").toLowerCase().split(" / ").reverse(),titled=categoriesIn(row.title);
  for(const part of path){const found=categoryNames.find(name=>name!=="Other"&&(part===name.toLowerCase()||part===categoryInfo(name).also));if(found)return found}
  const named=[...new Set(path.flatMap(categoriesIn))];
  return named.length===1?named[0]:/\bset\b/i.test(row.title)&&titled.length>1?"Sets":titled[0]||"Other";
}
const OTHER_SECTION=/^(?:shipping|delivery|processing|production time|returns?|refunds?|exchanges?|(?:shop )?polic|(?:jewelry |product )?care|about (?:us|our|the shop)|payment|custom|gift|packaging|why |faq|(?:please )?note|important|our |contact|message|how to|order|disclaimer|thank)/i;
const OTHER_LABEL=/ship|deliver|processing|production|return|refund|polic|\bcare\b|price|sale|discount|\bsku\b|contact|payment/i;
const OFFER=/\b(?:up)?on request\b|\balso available\b|\bcustom (?:order|design|made)/i,TALK=/\bship|\bdeliver|\breturn|\brefund|\bexchange|discount|coupon|\bon sale\b|% off|order now|add to cart|(?:message|contact) (?:us|me)|feel free|follow us|visit (?:our|my)|https?:|www\.|business days|warranty|gift (?:box|wrap)|clean (?:with|it|your|gently)|soapy|tarnish|identical to|same as|compared to|store (?:it )?separately/i;
const SPEC=/\d\s*k(?:t|arat)?\b|\d\s*(?:cts?|ctw|tcw|carats?|mm)\b|platinum|silver/i;
const LETTERS=/^[D-M](?:\s*[-–/]?\s*[D-M]){0,3}(?:\s*colou?r)?$/i;
// Product facts of an old description. Shipping, care, offers and advertising are no facts of the piece.
export function factsFrom(description,category){
  const text=String(description||"").replace(/\r\n/g,"\n"),lab=/\blab\b|lab[- ]|laborator|\bcvd\b|\bhpht\b/i.test(text),out=[],quality={};let other=false;
  // "Identical to natural diamonds" in a lab grown listing says nothing about this piece.
  const sober=lab?text.replace(/\b(?:natural|mined|earth[- ]mined|genuine|real)\s+(?=(?:[\w-]+\s+){0,2}diamonds?\b)/gi,""):text;
  for(const raw of sober.split("\n")){
    const line=raw.replace(/\*\*/g,"").replace(/^[^\p{L}\p{Nd}"(]+/u,"").trim();if(!line)continue;
    const pair=/^([^:]{2,40}):\s*(.+)$/.exec(line)||/^([\p{L} /&]{3,30})\s+[-–=]\s+(.+)$/u.exec(line);
    if(!pair){
      // A short line without a sentence is a heading.
      if(line.length<=60&&line.split(/\s+/).length<=7&&!/[.!?,]$/.test(line)&&(line.endsWith(":")||OTHER_SECTION.test(line)||line===line.toUpperCase()||/ details:?$/i.test(line))&&!SPEC.test(line)){other=OTHER_SECTION.test(line);continue}
      if(!other)out.push(...line.split(/(?<=[.!?])\s+/).filter(x=>!OFFER.test(x)&&(!TALK.test(x)||SPEC.test(x))));
      continue;
    }
    const label=pair[1].trim(),value=pair[2].replace(/\s*\(?\bcustom\b[^)]*\bon request\)?/i,"").trim(),field=fieldOf(label,category);
    if(!value||OTHER_LABEL.test(label)||other&&!field)continue;
    // Separate lines for color and clarity of the stones belong together. "Color: G" is no metal color.
    if(/^(?:diamond |stone )?colou?r(?: grade)?$/i.test(label)&&LETTERS.test(value)){quality.color||=value.toUpperCase().replace(/\s*COLOU?R$/,"");continue}
    if(/^(?:diamond |stone )?clarity(?: grade)?$/i.test(label)){quality.clarity||=value;continue}
    if(field==="Care instructions")continue;
    if(field==="Adjustability"){if(/^no/i.test(value))out.push(label+": no");continue}
    if(field==="Personalization"){if(/engrav/i.test(line)&&!/^no/i.test(value))out.push("Engraving: yes");continue}
    if(field==="Included items"&&!categoryInfo(category).pieces)continue;
    out.push(label+": "+value);
  }
  if(quality.color||quality.clarity)out.unshift("Color / clarity: "+[quality.color,quality.clarity].filter(Boolean).join(" / "));
  return out.join("\n").slice(0,6000);
}
// The product as the description generator expects it. Facts typed in this tool are better than an old text.
export function productFrom(row,{category,saved}={}){
  const weights=row.variations.filter(v=>/carat|\bct|weight/i.test(v.name)).flatMap(v=>v.values.map(x=>/\d\s*$/.test(x)?x+" ct":x));
  const title=row.title.replace(/:/g," -"),facts=saved?saved.facts:title+"\n"+factsFrom(row.description,category);
  return {product:{category,name:saved?.name||title.split(/\s*[,|–—]\s*|\s+-\s+/)[0].slice(0,120),facts:[weights.length&&"Total diamond weight: "+weights.join(", "),facts].filter(Boolean).join("\n"),materials:saved?.materials||row.materials.join(", "),listing:!saved},
    options:choicesOf(row.variations.filter(v=>!/carat|\bct|weight/i.test(v.name)))};
}
// A description that already has every value needs no AI: the new format is filled from its own introduction and details.
export function reuse(row,product,format){
  const parts=standardDescription(row.description,product.category).split("\n"+categoryInfo(product.category).heading+"\n");
  if(parts.length!==2||parts[0].trim().length<80||/\n\n/.test(parts[0].trim()))return null;
  const made=describe({description:row.description},product,format);return made.open.length?null:made;
}
export const needsText=(row,category,shipping)=>!isStandard(row.description,category,shipping);
export const conflictsOf=(row,text)=>row.skus.length?sourceConflicts({sku:row.skus[0]},{description:text}):[];
// Shop standards that the old text did not state. The seller confirms them with the approval.
export function addedStandards(row,text){
  const old=row.title+" "+row.description,added=[[/IGI certified/,/\bigi\b/i,"IGI certified"],[/E-F \/ VS-VVS/,/\b(?:VVS|VS)\d?\b/,"E-F / VS-VVS"],[/Box clasp with safety latch/,/\bbox\b/i,"Box clasp with safety latch"],[/Solid 9K, 14K & 18K Gold/,/\b9\s?k/i,"Solid 9K, 14K & 18K Gold"]].filter(([now,before])=>now.test(text)&&!before.test(old)).map(x=>x[2]);
  return added.length?["Shop standards that the old text does not state: "+added.join(", ")+". Approve only if they are true for this piece."]:[];
}
export function matches(row,query,skus=row.skus){
  const words=query.toLowerCase().split(/\s+/).filter(Boolean),text=[row.title,...skus,row.id].join(" ").toLowerCase();
  return words.every(w=>text.includes(w));
}
