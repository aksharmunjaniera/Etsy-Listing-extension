# ERA Listing Studio: full audit and recommendations

Version audited: `main` at `45a7b58`. No product code was changed.

## 1. Result in brief

- The full path from photo upload to Etsy draft **works** in simulation, for a bracelet with 8 photos and 36 variations.
- **38 improvements** are listed below: 13 High, 15 Medium, 10 Low.
- The most serious problem is a **wrong Etsy attribute**. "Emerald Eternity Bracelet" with diamonds gets the gemstone **Emerald**.
- Next come **lost work** (edits disappear without warning) and **half-finished drafts** (one failed photo upload cannot be resumed).
- The largest time savings come from filling details from photos, a faster variation builder and a shorter Review screen.

### How it was tested

| Checked | Method |
|---|---|
| All extension and backend code | Read in full |
| Overview, New listing and Settings at 320, 360, 400, 800 and 1280 px; Review at 320, 400 and 1280 px | Real extension in headless Edge |
| Photos → generation → review → variations → Etsy draft | Real extension and real backend code, with Etsy and Gemini **simulated** |
| Failure cases | Failed photo upload, invalid tags, unsaved edits, panel reopened |
| Existing tests | 34 JavaScript tests, 4 Python test files and the browser smoke test pass |

**Not tested:** live Etsy, live Gemini output quality, the Etsy sign-in window, video upload in the browser, the real folder picker (simulated files were used), and the real Chrome side panel. Reference import, and cloud backup and restore, are covered only by unit tests. Items marked "code" below were found by reading, not by running.

## 2. Audit by module

| Module | Works | Problems found (recommendation no.) |
|---|---|---|
| Overview | Search, open, duplicate, delete | Etsy status is not updated until a product is opened (19) |
| New listing | Photos, drag and drop, templates, generation | Form lost when the panel closes (5); everything typed by hand (11) |
| Photos and video | Resize, order, genuine flag | No alt text (20); video length not checked (33) |
| Folders | Groups photos by SKU folder | One product at a time, no "done" mark (23) |
| AI generation | Title, 13 tags, fixed description format, retry | Page jumps (17); all-or-nothing regeneration (21); unused output (34) |
| Review | Editing, attribute preview | Edits lost (3, 4); very long (13); sideways scrolling (16) |
| Variations | 36 correct rows built | Three overlapping methods (14); slow pricing, no 9K (12) |
| Etsy attributes | Matched for all jewellery categories | Wrong or missing values (1, 2) |
| Etsy draft creation | Creates, uploads and verifies | No resume (9); no retry (8); late checks (18) |
| Settings | Saves, connects, shows names | 3.8 screens long, three save buttons (25, 26) |
| Error center | Lists issues, links to fields | Always open, takes 190 to 360 px (15) |
| Reference import | Read-only and safe | Only useful for bracelets (10, 31) |
| Local simulator, copy, export, diagnostics | Work | Rarely needed, yet prominent (30) |
| Cloud backup, migration | Unit test passes | No automatic clean-up of stored photos (37) |
| Backend security | Access key, origin check, draft-only writes, encrypted session | No problem found |

### Measured size of the main screens (400 px wide panel)

| Screen | Height in screens | Visible fields | Visible buttons |
|---|---|---|---|
| New listing, 8 photos | 3.9 | 27 | 36 |
| Review, 8 photos | 5.1 | 39 | 68 |
| Settings | 3.8 | 18 | 13 |

"Create Etsy Draft" sits about 2,770 px down, above the photos. The highlighted button at the bottom is "Run local draft test".

## 3. Numbered recommendations

S = small, M = medium, L = large. "Confirmed" means reproduced in the test run.

### High priority

| No. | Feature/Module | Current Issue | Recommended Change | Expected Benefit | Priority | Complexity |
|---|---|---|---|---|---|---|
| 1 | Etsy attributes | A product name such as "Emerald Eternity Bracelet" sets the gemstone Emerald on a diamond piece. "Topaz blue" and "pearl white" do the same. Confirmed. | Accept a stone only when stated as the stone, not when used as a cut, colour or name. Ask when unclear. | No false product claims | High | S |
| 2 | Etsy attributes | "White, yellow or rose gold" is read as rose gold only. "Silver, 925" is not recognised. Confirmed. | Read colour lists and common silver wording. | Correct search filters | High | S |
| 3 | Review | Edits are lost without warning when you leave the page. Confirmed. | Save edits automatically and show "Saved". | No lost work | High | S–M |
| 4 | Review | "Save corrected source and regenerate" replaces edited text and resets the chosen processing profile without asking. Confirmed. | Ask first and keep the Etsy settings. | No lost work, no wrong profile | High | S |
| 5 | New listing | Closing the panel clears the form and photos. Confirmed. | Keep one unfinished form and offer to continue it. | No retyping | High | M |
| 6 | Validation | Review shows "No issues", then the backend rejects a tag such as `gold/ring`. A title with two `&` is sent, although Etsy allows one. Materials such as "Gold (14K)" fail late. Confirmed. | Check title, tag and material rules while typing, using the same rules on both sides. | Fewer failed drafts | High | S |
| 7 | When made | `2020_2026` is hard-coded in two files. | Recheck Etsy's list for 2027 and keep it in one place per side. | Drafts keep working in 2027 | High | S |
| 8 | Etsy requests | A short Etsy outage (429 or 503) fails the job at once. Panel requests to the backend have no time limit (code; AI requests already stop after 90 seconds). | Retry safe requests with a pause, and add a time limit. | Fewer failures | High | S–M |
| 9 | Draft creation | One failed photo upload left a draft with 1 photo and no variations, and no way to continue. Confirmed. | "Resume draft" continues on the same Etsy listing after checking what already exists. | No manual repair | High | L |
| 10 | Etsy settings | Return policy and shop section are set only through the bracelet reference import. Etsy requires a return policy to publish most physical listings. | Load both from Etsy and save a default, with a section per category. | One less manual step per listing | High | M |
| 11 | Product input | Name, category, facts and materials are typed, although photos and notes already contain much of it. | "Fill from photos and notes": suggest category, name, stone shape, metal colour, style and materials for you to accept. Never guess weight, purity, origin or certificates. | Less typing | High | M |
| 12 | Variation builder | 9K must be typed as a custom metal. Nine metals need nine prices. Confirmed. | Tick purities and colours separately, enter one price per purity, add 9K, 10K and 22K, remember usual sizes, offer shared quantity. | 9 prices become 3 | High | M |
| 13 | Review layout | 5.1 screens, with the main action in the middle. | Order: photos, content, variations, Etsy settings. Collapse finished sections. Keep one fixed bar with status and "Create Etsy Draft". | Much less scrolling | High | M |

### Medium priority

| No. | Feature/Module | Current Issue | Recommended Change | Expected Benefit | Priority | Complexity |
|---|---|---|---|---|---|---|
| 14 | Variations | Three methods overlap: six-material template, bracelet length list and builder. | Use the builder only, also on New listing. Keep typed rows under "Advanced". Old products still open. | One clear method | Medium | M |
| 15 | Error center | Reopens on every page change, even after you close it. An empty new form already shows 4 errors. Confirmed. | Show a small count. Open it on request or after a failed action. | Saves 190 to 360 px | Medium | S |
| 16 | Display | Review scrolls sideways on narrow panels because of raw token data. The shop connection is shown as raw code. Confirmed. | Show "Connected: shop name (USD)" and "AI: 4,900 tokens". Wrap long text. | Clean, responsive layout | Medium | S |
| 17 | Generation | You are moved to Overview, then pulled into Review even if you went elsewhere. Confirmed. | Generate in the background and show a "Ready" link. | Keep working while it runs | Medium | S |
| 18 | Draft creation | Wrong category or profile is found only after the job is queued. You must then confirm that no draft exists. | Run these read-only checks before queuing. | Faster, clearer errors | Medium | S |
| 19 | Overview | A draft finished while the panel was closed still shows "Review needed" (code). | Update Etsy job status when Overview opens. | Reliable list | Medium | S |
| 20 | Photos | No alt text is sent, although Etsy's API accepts it. | Create short alt text and allow editing. | Accessibility, image search | Medium | S–M |
| 21 | AI content | Changing one part means regenerating all of it. Tags are plain text. | Separate buttons for title, tags and description. Tag chips with length counters. | Fewer tokens, faster fixes | Medium | M |
| 22 | Categories | "Ring and earrings set" and "necklace with spring ring clasp" are blocked as category conflicts. Confirmed. No option for sets or anklets. | Turn name conflicts into a warning you can accept. Add Jewellery Sets and Anklets. | Supports all jewellery | Medium | S–M |
| 23 | Folders | One product at a time, and prepared folders are not marked. | A queue: pick several folders, apply a template, generate, then review each. Optional CSV for prices and facts. | Many products per sitting | Medium | L |
| 24 | Variations | Sizes are sent as custom text, not as Etsy's own size properties. | Use Etsy's properties when the category offers them. Needs a preview result from your shop first. | Buyers can filter by size | Medium | M |
| 25 | Category mapping | Categories are mapped and saved one by one. | One table with suggested matches and one save. | Faster setup | Medium | M |
| 26 | Settings | Long page, three save buttons, no setup guide. | Group into AI, Etsy, Defaults and Backup. Add a short setup checklist. | Easier first use | Medium | M |
| 27 | Templates | You must pick a template every time. | Allow a default template per category. | One less step | Medium | S |
| 28 | Duplicate protection | If you delete a draft in Etsy, its SKU can never be submitted again (code). | Check Etsy, and release the SKU only if the draft is really gone. | No blocked SKUs | Medium | S–M |

### Low priority

| No. | Feature/Module | Current Issue | Recommended Change | Expected Benefit | Priority | Complexity |
|---|---|---|---|---|---|---|
| 29 | Review | The second confirmation checkbox has no effect, and the reference attributes checkbox is always hidden. | Remove both. | Less clutter | Low | S |
| 30 | Extra tools | Local test, Copy all, JSON export, diagnostics and Demo mode compete with main actions. | Move them to "Advanced". | Clear main path | Low | S |
| 31 | Reference import | Tied to one bracelet listing. It blocks drafts if that listing changes (code). | Remove after no. 10 replaces it. | Simpler settings | Low | S |
| 32 | Performance | An 8-photo draft made 36 Etsy requests, 15 of them repeated draft checks. | Check at key points and reuse category data. | About one third fewer requests | Low | S |
| 33 | Media and manifest | No video length check (Etsy: 5 to 15 seconds), no `unlimitedStorage`, no icon. | Add all three. | Fewer surprises | Low | S |
| 34 | AI cost | Unused text output is requested. Images use the default resolution. | Drop unused output. Test medium resolution on real pieces. | Fewer tokens | Low | S |
| 35 | AI model | The default model retires no earlier than 7 May 2027. The model name is typed by hand. | Offer a tested list and switch in time. | No outage | Low | S |
| 36 | Readability | About 50 text items on Review are under 12 px. | Raise the minimum size, check labels and keyboard use. | Easier to read | Low | S |
| 37 | Maintainability | `app.mjs` is 61 KB and `server.py` 61 KB. README describes old versions. Stored photos are never cleaned up. | Split by feature, rewrite README, add clean-up and automatic tests on GitHub. | Safer changes | Low | M |
| 38 | Compliance | Production partners and EU product safety fields are not supported, although Etsy's API has them. | Add as saved defaults, only if you need them. | Less manual work | Low | M |

## 4. Summary by group

| Group | Numbers |
|---|---|
| Total | 38: High 13 (1–13), Medium 15 (14–28), Low 10 (29–38) |
| Add | 5, 9, 10, 11, 20, 23, 24, 27, 28, 38 |
| Modify or fix | 1, 2, 3, 4, 6, 7, 8, 17, 18, 19, 21, 22, 32, 33, 34, 35, 36, 37 |
| Simplify | 12, 13, 15, 16, 25, 26, 30 |
| Remove or merge | 14, 29, 31 |
| Quick wins (S) | 1, 2, 4, 6, 7, 15, 16, 17, 18, 19, 27, 29, 30, 32, 33, 34, 35, 36 |
| Long-term | 9, 23, 24, 37 |

## 5. Jewellery categories

One screen can serve all types. The category decides which size list, fact hints and Etsy attributes appear.

| Category | Size option | Supported now | Still needed |
|---|---|---|---|
| Rings | US ring size | Sizes 4 to 10 in half steps | Etsy size property (24), usual sizes (12) |
| Earrings | Diameter or drop | 10 to 30 mm | Pair or single, backing type as facts (11) |
| Bracelets | Length | 6 to 8 in | Merge the separate length list (14) |
| Necklaces | Chain length | 14 to 24 in | Etsy length property (24) |
| Pendants | Chain option | Pendant only or with chain | None |
| Bangles | Inner diameter | 2.25 to 2.75 in | Confirm the sizes you use |
| Chains | Length | 16 to 30 in | Width as a second size option |
| Sets, anklets | Varies | Only as "Other", without attributes | Own categories (22) |

## 6. Workflow comparison

Example: one bracelet, 8 photos, 9K/14K/18K in 3 colours, 4 lengths.

| Step | Now | Proposed |
|---|---|---|
| 1. Photos | Choose files, mark genuine | Drop the folder (it gives the SKU), mark genuine |
| 2. Details | Type SKU, name, category, facts, materials | Accept or correct suggestions, add weight and purity |
| 3. Variations | After generation: 13 taps, 3 typed metals, 9 prices | Before generation: usual metals and sizes, 3 prices |
| 4. Generate | Page jumps | Runs in the background |
| 5. Review | 5 screens | One short page listing only what needs attention |
| 6. Create | Scroll to find the button | Fixed button, resume if it fails |
| 7. In Etsy | Return policy, section, alt text, missing attributes, compliance | Compliance and publishing |

### Estimated savings

| | Now | Proposed | Reduction |
|---|---|---|---|
| First product of a type: actions | about 39 | about 12 | about 70% |
| First product of a type: time | about 7 min | about 3.5 min | about 50% |
| Repeat product with template: actions | about 10 | about 7 | about 30% |
| Repeat product with template: time | about 4 min | about 2.5 min | about 30% |

**Assumptions.** Actions were counted from the steps above; times are estimates, not measurements. I used 3 s per tap, 8 s per short field, 6 s per price, 45 to 90 s for facts, 75 to 120 s for reading the result and 15 to 20 s for AI. Manual work inside Etsy is not included. Time three real listings before and after to confirm.

## 7. Research findings

**Etsy rules**
- The title may contain `%`, `:`, `&` and `+` only once each. Tags and materials allow few symbols. ([Etsy API specification](https://www.etsy.com/openapi/generated/oas/3.0.0.json))
- Photo upload accepts alt text up to 500 characters by API. Etsy's help page says 250, so stay under 250. ([API](https://www.etsy.com/openapi/generated/oas/3.0.0.json), [Etsy Help](https://help.etsy.com/hc/en-in/articles/4406604492823-How-to-Add-a-Text-Alternative-to-Your-Listing-Images))
- A return policy is required for active physical listings, except for shops based in the EU. ([API](https://www.etsy.com/openapi/generated/oas/3.0.0.json))
- Return policies, shop sections and production partners can all be read by API. ([API](https://www.etsy.com/openapi/generated/oas/3.0.0.json))
- Variations can use Etsy's own category properties and scales. ([Listings tutorial](https://developer.etsy.com/documentation/tutorials/listings))
- Titles work best under 15 words. A listing allows 20 photos and 2 videos of 5 to 15 seconds. ([Etsy Help](https://help.etsy.com/hc/en-us/articles/115015628707))
- On error 429, wait and retry. ([Rate limits](https://developer.etsy.com/documentation/essentials/rate-limits))

**Similar tools** (vendor claims, not verified)
- Etsy is reported to be testing a "Quick list" form that suggests title, tags and attributes from photos. ([ListifyAI blog](https://www.listifyai.net/blog/etsy-quick-list-ai-form))
- [ListsGenie](https://listsgenie.com/etsy-ai-listing-generator-jewelry) reads metal colour and gemstones from jewellery photos. [MyShopRender](https://myshoprender.com/blog-etsy-ai-listings.html) fills the form and saves a draft.
- [Vela](https://help.getvela.com/en/collections/2643890-profiles) offers listing and variation profiles. [BulkListingPro](https://smythmyke.github.io/BulkListingPro/) offers spreadsheet import with pause and resume.
- Photo-based filling is now common, which supports no. 11. ERA's fact checking and official API drafts are worth keeping.

**AI cost.** A listing costs roughly $0.002 to $0.003 at [current Flash-Lite prices](https://ai.google.dev/gemini-api/docs/pricing). Filling from photos should add less than $0.001. Time matters far more than tokens here.

**Not found:** I could not read an official Etsy page on AI photo disclosure. Check this yourself before publishing renders or AI images.

## 8. Recommended sequence

| Stage | Numbers | Why in this order |
|---|---|---|
| A. Correct and safe | 1, 2, 3, 4, 6, 7, 15, 16, 17, 29 | Fixes wrong data and lost work with small changes |
| B. Reliable drafts | 8, 18, 9, 19, 28 | Retry first, because resume builds on it |
| C. Less typing | 12, 14, 10, 11, 5, 27, 31 | Largest time saving. 31 only after 10 |
| D. Simpler screens | 13, 30, 25, 26, 36 | Rearrange once the fields are final |
| E. Better listings | 20, 21, 22, 24, 34, 35 | 24 needs your shop's preview result |
| F. Scale and upkeep | 23, 32, 33, 37, 38 | Only if your volume needs it |

**Safeguards for every stage:** saved products and templates must still open, draft-only and duplicate protection stay, the current colours and cards stay, and each stage passes all tests plus one real test draft.

**Not recommended:** automatic publishing, copying competitors' listings, filling Etsy's web pages by script, or letting AI decide weight, purity, origin or price.

## 9. Your approval

Reply with the numbers or stages you approve, for example "Stage A" or "1, 2, 3, 12".

Two answers affect the plan:
1. How many products do you list in a typical week? Below about 10, skip no. 23.
2. Do you use a production partner or sell to the EU? If not, skip no. 38.
