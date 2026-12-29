// Turns technical error texts into plain ones and names the place that solves them. Used for display only: stored jobs keep
// the original text, because retry and stop rules read the HTTP status from it. Imports nothing.
const go=(label,field,page="settings")=>({label,page,field});
export const AI=go("Open AI settings","key"),SERVER=go("Open connection settings","backendKey"),SHOP=go("Open connection settings","connectEtsy");
const HISTORY=go("Open draft history","loadHistory");
// The first rule that matches is used. The more specific one comes first.
const rules=[
  [/Gemini HTTP (?:400|401|403)\b/,"Gemini did not accept your key or the chosen model. Check both in Settings, and check that billing is active in your Google account.",AI],
  [/Gemini HTTP 404\b/,"Gemini does not know the chosen model. Choose another one in Settings.",go("Open AI settings","modelChoice")],
  [/Gemini HTTP 429\b/,"Gemini has reached its limit for your key. Wait a few minutes and try again. If it keeps happening, check quota and billing in your Google account."],
  [/Gemini HTTP 5\d\d\b/,"Gemini is not available at the moment. Nothing is lost. Try again in a few minutes."],
  [/Gemini HTTP \d+/,"Gemini could not answer. Try again in a few minutes."],
  [/Gemini returned (?:no|an invalid)|JSON (?:input|at position)|in JSON\b|is not valid JSON/,"Gemini sent no usable answer. Try again. If it happens again, add more product details."],
  [/Invalid Gemini model/,"The Gemini model name is not valid. Choose a model in Settings.",go("Open AI settings","modelChoice")],
  [/(?:Gemini (?:API )?key|consent|product data to Gemini).*Settings|Gemini API key in Settings|product data to Gemini first/,"",AI],
  [/Choose Gemini in Settings/,"",go("Open AI settings","mode")],
  [/Etsy HTTP 401\b/,"Etsy no longer accepts the sign-in of your shop. Authorize the shop again.",SHOP],
  [/Etsy HTTP 403\b/,"Etsy refused access. Authorize the shop again. If it keeps happening, check the Etsy app on your server.",SHOP],
  [/Etsy HTTP 404\b/,"Etsy cannot find this listing or setting. It may have been deleted in Etsy."],
  [/Etsy HTTP (?:409|412)\b/,"Etsy is still working on this listing. Try again in a minute."],
  [/Etsy HTTP 429\b/,"Etsy's request limit is reached. Wait a while and try again."],
  [/Etsy HTTP 5\d\d\b/,"Etsy is not available at the moment. Try again in a few minutes."],
  [/Etsy HTTP \d+:?\s*([^;]*)/,m=>"Etsy did not accept the data"+(plain(m[1])?": "+plain(m[1])+".":". Technical details show the reason.")],
  [/(?:Connect (?:your )?(?:server|backend)|Enter your server key)/i,"",SERVER],
  [/Invalid backend access key|HTTP 401\b/,"The server key is not correct. Enter it again.",SERVER],
  [/(?:server|backend) cannot be reached|Failed to fetch|NetworkError/i,"The server cannot be reached. Check your internet connection. If the server runs on this computer, start it with START.bat.",SERVER],
  [/(?:server|backend) did not answer within/i,"The server took too long to answer. Try again in a minute. If you were creating a draft, look at the draft history first.",HISTORY],
  [/(?:Server|Backend) not ready/i,"The server is still starting or not available. Wait a minute and try again.",SERVER],
  [/Connect your Etsy shop via OAuth first|Authorize your Etsy shop/,"Your Etsy shop is not connected yet. Authorize it in Settings.",SHOP],
  [/OAuth redirect or state|authorization cancelled|Consent was not approved|did not approve access/i,"The Etsy sign-in was not finished. Click Authorize Etsy shop again and accept the access.",SHOP],
  [/not found in connected shop/,m=>plain(m.input.replace(/ not found in connected shop[\s\S]*/,"").replace(/^[\s\S]*: /,""))+" no longer exists in your shop. Choose it again under Etsy settings."],
  [/Reference listing is permanently read-only/,"This listing is your protected reference listing. It cannot be changed here."],
  [/(?:Photo count|Video|Bracelet length|rank) .*verification mismatch/,"Etsy did not store everything as it was sent. Open the draft in Etsy and compare it."],
];
// A readable part of Etsy's own answer. JSON and codes stay in the technical details.
function plain(text){const t=String(text||"").replace(/["{}[\]]/g,"").replace(/^\s*error(?:_description)?\s*:\s*/i,"").replace(/[.\s]+$/,"").trim();return t.length>3&&t.length<220?t:""}
const drafts=[
  [/Draft \d+ exists in Etsy but is not finished|Draft ID \d+ exists/,"The draft is in Etsy, but not complete. Click Resume draft: only what is missing is added."],
  [/Etsy may have created the draft/,"The draft was not finished, and Etsy may already have it. Check your drafts in Etsy first."],
  [/Server (?:re)?st(?:opped|arted) before the draft was finished/,"The server stopped before the draft was finished. Click Resume draft."],
  [/Server restarted before write/,"The server stopped before anything was sent. Check your drafts in Etsy, then click Retry rejected draft."],
];
// Returns {text, action, detail}. The detail is the original text and is only set when the plain text differs from it.
export function explain(message){
  const raw=String(message||"Something went wrong.").trim(),lead=drafts.find(([test])=>test.test(raw)),rule=rules.find(([test])=>test.test(raw));
  let text="",action=null;
  if(rule){const [test,words,act]=rule;text=typeof words==="function"?words(raw.match(test)):words;action=act||null}
  if(lead){text=lead[1]+(text?" Reason: "+text:/Cause: (.+)$/s.test(raw)?" Reason: "+raw.match(/Cause: (.+)$/s)[1]:"");action=null}
  text||=raw.replace(/^Failed at: [^:]+: /,"");
  return {text,action,detail:text===raw?"":raw};
}
// The steps of a draft job as the server reports them, in words for the seller.
const steps=[
  [/^Uploading photo (\d+)\/(\d+)/,m=>"Uploading photo "+m[1]+" of "+m[2]],[/^Uploading product video/,"Uploading the video"],[/^Creating Etsy draft/,"Creating the draft"],[/^Setting SKU and inventory/,"Saving prices and variations"],
  [/^Applying verified product attributes/,"Saving the product attributes"],[/^Setting bracelet length/,"Saving the length options"],[/^Verifying draft/,"Checking the finished draft"],[/^Checking the existing draft/,"Checking what the draft already has"],[/^Queued/,"Waiting for the server"],
];
export function stepText(progress){
  const text=String(progress||"").trim(),failed=/^Failed at: /.test(text),step=text.replace(/^Failed at: /,""),found=steps.find(([test])=>test.test(step)),words=found?typeof found[1]==="function"?found[1](step.match(found[0])):found[1]:step;
  return failed?"Stopped at: "+words:words;
}
export function draftText(job){
  const step=stepText(job.progress);
  if(job.status==="created")return job.error?"The draft is in Etsy. Some points are left for you to check there.":"The draft is in Etsy and complete.";
  return {queued:"Waiting for the server",blocked:"Nothing was created in Etsy"+(step?" ("+step+")":""),uncertain:"Not finished"+(step?" ("+step+")":"")}[job.status]||step||job.status;
}
// The Review field that a note about the written text is about.
export const noteField=text=>/\btags?\b/i.test(text)?"tags":/\btitle\b/i.test(text)?"title":"description";
export const count=(n,one,many=one+"s")=>n+" "+(n===1?one:many);
