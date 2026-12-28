# ERA Listing Studio 0.9.0: R&D report

Date: 28 December 2026. Status: for review. No product code was changed.

**Basis.** I reviewed the extension, the backend and the current working tree, including the uncommitted staged changes. 20 JavaScript tests pass and the Python tests pass. I did not run the panel in a browser, run `tests/browser-smoke.mjs`, or call live Etsy or Gemini. UI findings come from the code.

**Complexity:** S = one or two files, small change. M = several files. L = new subsystem or data model.

## 1. Summary

1. **Only bracelets get the automation.** Etsy attributes, length options and the reference import are bracelet-only. Rings, earrings and others get text generation and little else.
2. **Each product is typed by hand, one at a time.** There are no product templates, no duplicate action and no batch queue.
3. **A small AI mistake throws away the whole generation.** 12 tags instead of 13, or one tag over 20 characters, fails the job.
4. **A failed photo upload leaves a partial draft** that the tool cannot finish.
5. **Two dates matter.** "When made" is hard-coded to `2020_2026`, so check it before listing in 2027. The default model `gemini-3.1-flash-lite` shuts down no earlier than 7 May 2027.

## 2. Current workflow

1. Each browser session: enter the backend key and Gemini key. After a local backend restart, authorize Etsy again.
2. Once: import the reference, set profiles, map each category to a taxonomy ID.
3. Per product: add photos, set each photo's type, type SKU, name, category, facts, materials, price and quantity.
4. Generate. The panel jumps to Overview, then to Review.
5. Review a long page: content, sale details, Etsy settings, images, actions.
6. Tick confirm and create the draft. Keep the panel open while it polls.
7. Finish unmapped attributes and compliance fields in Etsy.

## 3. Problems and limitations

### 3.1 Usability

| # | Problem | Where |
|---|---|---|
| U1 | Every photo defaults to "CAD render", so at least one must be changed on every product before a draft is allowed. | `app.mjs:99` |
| U2 | Production and shipping free-text fields appear in the sale details but are never sent to Etsy. They duplicate "Who made", "When made" and the profile settings. | `etsy.mjs` `livePayload` |
| U3 | Taxonomy, shipping and processing are shown as raw ID numbers. Names appear only in Settings dropdowns. | `index.html` |
| U4 | Variations are typed as `SKU \| options \| price \| quantity` lines. The only generator is the six-metal template. | `index.html` |
| U5 | Review is one very long form. "Create Etsy Draft" sits mid-page, while "Run local draft test" is the highlighted button at the bottom. | `index.html` |
| U6 | The error center is open by default above every page and pushes the form down. | `index.html` |
| U7 | Local products cannot be deleted, so a wrong SKU stays. `db.remove` is never called. | `store.mjs` |
| U8 | Photos move up one step at a time. There is no drag and drop, no "make primary" and no dropping files onto the panel. | `app.mjs` `photoList` |
| U9 | "Folders" groups photos, but each group still needs "Prepare" and full manual entry. | `app.mjs:103-111` |
| U10 | Tags are one text box with a count only. A too-long tag is found only through the error list. | `index.html` |
| U11 | Some text is 10 to 11 px. There are only two layout breakpoints (310 px and 760 px). | `style.css` |

### 3.2 Functionality and reliability

| # | Problem | Where |
|---|---|---|
| F1 | Categories are limited to Rings, Earrings, Bracelets, Necklaces, Pendants, Other. Bangles and Chains are missing, and the list is repeated in at least five places. | `logic.mjs`, `index.html`, `template.mjs`, `etsy.mjs`, `server.py` |
| F2 | Structured attributes are written for bracelets only. | `app.mjs:241`, `server.py:569` |
| F3 | All variations are sent as custom properties (513, 514, 516). Ring size is therefore not an Etsy standard size property. | `server.py:379` |
| F4 | No resume after a failed upload, inventory or attribute step. The job becomes "uncertain" and is finished by hand. | `server.py` `process` |
| F5 | No handling of HTTP 429. Etsy asks clients to back off using `retry-after`. | `server.py` `request` |
| F6 | A good draft with one unmapped attribute gets status "uncertain" and shows as an error. | `server.py:599-600` |
| F7 | Panel and server check tags differently, so a tag can pass review and then fail on submit. | `logic.mjs`, `server.py:470` |
| F8 | The "reference attributes" checkbox is always disabled, unchecked and hidden. It is dead code. | `app.mjs:294-295` |
| F9 | Each draft downloads the full taxonomy and both profile lists again, and checks draft state before every photo. | `server.py` |
| F10 | A photo over 8 MB is rejected instead of resized. | `app.mjs` `addFiles` |
| F11 | Video is checked for size and format, not for Etsy's 5 to 15 second length. | `app.mjs` `verifiedVideo` |
| F12 | The extension does not request `unlimitedStorage`, although it keeps photos in local storage. | `manifest.json` |

### 3.3 AI and cost

| # | Problem |
|---|---|
| A1 | No response schema. Output rules are only described in the prompt. |
| A2 | No automatic retry or repair. Only the title is repaired. |
| A3 | No single-field regeneration. Changing source facts means regenerating everything. |
| A4 | The prompt assumes diamonds and gold ("stone shape", "gold options"), which fits other jewellery poorly. |
| A5 | The prompt allows a 140-character, comma-separated title. Etsy now suggests fewer than 15 words. |
| A6 | Three images are sent at default resolution. Token use is shown as raw JSON. |

**Cost in perspective.** My estimate is about $0.002 to $0.003 per listing at current Flash-Lite prices (about 4,000 input and 800 output tokens). At 1,000 listings that is a few dollars. Token savings are worth little money. Avoiding failed generations saves real time.

## 4. Research findings

**Etsy**
- A title can be 140 characters. Etsy suggests under 15 words, with no subjective words, price or shipping text. ([Etsy Help](https://help.etsy.com/hc/en-us/articles/115015628707))
- A listing allows up to 20 photos (2,000 px wide recommended) and 2 videos of 5 to 15 seconds. ([Etsy Help](https://help.etsy.com/hc/en-us/articles/115015628707))
- Up to 3 variation types. Separate price, SKU and quantity work for up to 400 combinations. ([Etsy Help](https://help.etsy.com/hc/en-us/articles/115015664047))
- A variation can use a taxonomy property with predefined values, which helps search filters. ([Etsy developer docs](https://developer.etsy.com/documentation/tutorials/third-variation/))
- Rate limits are per second and per day. Exceeding one returns 429 with `retry-after`, and exponential backoff is recommended. ([Etsy developer docs](https://developer.etsy.com/documentation/essentials/rate-limits))
- Draft creation and image upload steps: [Listings tutorial](https://developer.etsy.com/documentation/tutorials/listings).

**Gemini** (read from documentation summaries; confirm before building)
- `gemini-3.1-flash-lite` costs $0.25 input and $1.50 output per million tokens. Its replacement, `gemini-3.5-flash-lite`, costs $0.30 and $2.50. ([pricing](https://ai.google.dev/gemini-api/docs/pricing), [deprecations](https://ai.google.dev/gemini-api/docs/deprecations))
- A schema can enforce item counts (`minItems`, `maxItems`) but not `maxLength`, so tag length still needs a check in code. ([structured output](https://ai.google.dev/gemini-api/docs/structured-output))
- Image tokens per image: 1,120 by default, 560 at medium, 280 at low. ([media resolution](https://ai.google.dev/gemini-api/docs/media-resolution))
- Flash-Lite already defaults to minimal thinking, so there is nothing to save there. ([thinking](https://ai.google.dev/gemini-api/docs/thinking))
- These pages now describe a newer "Interactions" API. The extension uses `generateContent`, so check the matching field names during implementation.

**Similar tools**

| Tool | Useful idea | Confidence |
|---|---|---|
| [Vela](https://help.getvela.com/en/collections/2643890-profiles) | Listing profiles, variation profiles, bulk editing, CSV, photos linked to variations | Help article titles only |
| [BulkListingPro](https://smythmyke.github.io/BulkListingPro/) | CSV/XLSX import, grid editor, bulk AI generation, pause, skip and resume | Vendor page |
| [ListingBrief](https://listingbrief.tiraisoft.com/blog/bulk-listing-on-etsy) | Batch drafting from a product list, removal of unsupported claims | Vendor page |

The common pattern is **reusable profiles plus a bulk grid**. ERA already has something many drafting tools may lack: verified-fact rules, draft-only writes and read-back verification. Keep these.

**Not verified:** Etsy's API terms and seller handbook blocked automated reading. Ring-size scale support and the exact taxonomy property fields need a live authenticated call.

## 5. Supporting all jewellery categories

**Approach: one category configuration file, not separate screens.** Each entry holds the label, description heading, detection words, size preset, variation preset, fact fields and prompt hints. The user picks a category and sees only the relevant fields. Etsy attribute fields come from the live taxonomy properties of the mapped category, which the backend already reads for bracelets.

| Category | Main size or option | Typical variations | Extra facts to ask |
|---|---|---|---|
| Rings | Ring size (US) | Metal, size | Stone, setting, band width, resizable |
| Earrings | Hoop diameter or drop length | Metal, size | Pair or single, backing type |
| Bracelets | Length | Metal, length | Clasp, width, adjustable |
| Bangles | Inner diameter | Metal, size | Open or closed, width |
| Necklaces | Chain length | Metal, length | Clasp, pendant size |
| Pendants | Pendant size | Metal, with or without chain | Bail type, chain included |
| Chains | Length | Metal, length, width | Link style, clasp |
| Other | Free entry | Free entry | Free entry |

**Interface rules**
- Show size choices as selectable chips (for example ring sizes 4 to 10 in half steps), not typed text.
- Build the variant grid from the chips. Set price per metal or purity and fill all sizes, with optional size surcharges.
- Warn above 400 combinations when price, SKU or quantity differ.
- Hide fields that do not apply. Keep "Advanced" collapsed.
- Never pre-select sizes or facts the seller has not confirmed.

## 6. Recommendations

### High priority

| ID | Recommendation | Reason and benefit | Size |
|---|---|---|---|
| H1 | Check and update the "When made" values for 2027, preferably from one shared list. | Avoids blocked or inaccurate drafts. | S |
| H2 | Add a response schema, repair bad tags in code (trim, dedupe) and retry once for missing tags. Retry 429 and 503 with backoff. | Far fewer failed generations (A1, A2). | S |
| H3 | Show category, shipping and processing by name everywhere. Remember backend settings per session better. Remove U2 fields from the main view. | Less typing and fewer wrong IDs. | M |
| H4 | Add a one-tap "Genuine photo" control on each thumbnail, plus drag and drop and "make primary". Auto-resize large photos. Keep the seller as the one who marks a photo genuine. | Removes a repeated step (U1, U8, F10). | S–M |
| H5 | Add product templates and "Duplicate product". A template holds category, facts skeleton, materials, variation preset, prices, profiles and attributes. | The largest cut in typing. Never copy SKU, photos or the genuine flag. | M |
| H6 | Move categories into one configuration file and add Bangles and Chains. | Base for all category work (F1). | M |
| H7 | Extend attribute matching to every category, and show the matched and unmatched fields for review before creating. | Removes manual work in Etsy (F2, F6). | M |
| H8 | Add "Resume draft": continue from the failed step on the same listing ID, after reading what Etsy already holds. | No more half-finished drafts (F4). Must never create a second listing. | M–L |
| H9 | Update the prompt: short natural title, category-specific hints, no diamond or gold assumptions. | Matches Etsy guidance (A4, A5). | S |

### Medium priority

| ID | Recommendation | Benefit | Size |
|---|---|---|---|
| M1 | Variant builder with size chips and a price grid, replacing typed lines (keep the text box as "Advanced"). | Fast, error-free variations. | M |
| M2 | Use Etsy's standard size properties for variations where the category offers them. | Better buyer filtering (F3). Needs live testing. | M |
| M3 | Batch queue: CSV/XLSX plus SKU folders, matched by SKU, with pause, skip and retry. Review each before draft creation. | Many products per sitting (U9). | L |
| M4 | Reorder Review into collapsible steps with one sticky primary action. Collapse the error center to a count badge. | Less scrolling (U5, U6). | M |
| M5 | Regenerate title, tags or description separately. Tag chips with live character counts. | Fewer full regenerations (A3, U10). | S–M |
| M6 | Delete and archive local products, with confirmation. | Cleaner list (U7). | S |
| M7 | Back off on 429, cache taxonomy and profiles, and keep tag rules identical on both sides. | Fewer failures (F5, F7, F9). | S |
| M8 | Test `gemini-3.5-flash-lite` on a few real products before the shutdown date. | Planned switch instead of an outage. | S |

### Low priority

| ID | Recommendation | Benefit | Size |
|---|---|---|---|
| L1 | Medium image resolution and skip regeneration when inputs are unchanged. Show token use and estimated cost. | Small saving. Compare output quality first. | S |
| L2 | Video length check, `unlimitedStorage`, remove dead reference code. | Robustness (F8, F11, F12). | S |
| L3 | Larger small text and checks at narrow and wide widths. | Readability (U11). | S |
| L4 | Split `app.mjs` and `server.py` into modules, update the outdated README. | Easier, safer changes. | M |

**Not recommended:** automatic publishing, scraping Etsy or competitor listings, page-filling automation of Etsy's site, and letting AI decide facts, prices or photo authenticity.

## 7. Suggested workflow

1. Drop a product folder. The SKU comes from the folder name and photo order from filenames.
2. Pick a template, for example "Ring, lab diamond, 14K/18K".
3. Mark the genuine photo and fill only what differs: facts, price, sizes.
4. Generate. Stay on the page while it runs.
5. Check one screen: content, variant grid, attributes, photos and a short issue list.
6. Confirm and create the draft. Resume it if a step fails.
7. Complete Etsy's manual compliance fields and publish in Etsy.

For batches, steps 1 to 3 happen in a grid and steps 5 and 6 are repeated per item.

## 8. Roadmap

| Phase | Items | Result | Done when |
|---|---|---|---|
| 0. Now | H1, H2, H9 | No 2027 surprise, fewer failed generations | Tests pass and one real generation and draft succeed |
| 1. Less typing | H3, H4, H5, M6 | Repeat products take far fewer steps | A duplicated product needs only SKU, photos and changes |
| 2. All jewellery | H6, H7, M1, M2 | Every category works the same way | One controlled draft per category verified in Etsy |
| 3. Reliability | H8, M7, M8, L2 | Failures are recoverable | A forced upload failure resumes without a duplicate |
| 4. Scale and polish | M3, M4, M5, L1, L3, L4 | Batch listing and a cleaner panel | 10 products processed in one queue |

**Protecting existing behaviour**
- Commit the current staged changes first.
- Keep existing saved jobs readable. New fields are optional and there is no destructive storage migration.
- Keep the draft-only, reference read-only and duplicate-SKU protections and their tests.
- Reuse the current colours, cards and button styles.
- Add tests with each phase and run the browser smoke test.

## 9. Decisions needed

1. Which phases to approve.
2. Which categories you sell now, so phase 2 starts with them.
3. Typical batch size. Under about 10 products a week, M3 can be dropped.
4. Whether all products use the six-metal gold options, or also silver, platinum or other metals.
