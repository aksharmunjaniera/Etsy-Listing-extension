# ERA Listing Studio

A Chrome side panel that turns product photos and product details into complete Etsy listings, and a small server that saves them in your shop as **unpublished drafts**. It can also replace the descriptions of listings you already have, after you approve each text. Nothing in this project can publish a listing. You publish in Etsy after your own check.

- **Extension** (`extension/`): product entry, text from Gemini, review, folder queue. Products and photos are stored in this Chrome profile.
- **Server** (`backend/`): signs in to Etsy, checks every setting, writes the draft and reads it back. It runs on Railway or on your own computer.

## Install

1. Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose the `extension` folder.
2. Set up the server. For Railway follow [CLOUD_SETUP.md](CLOUD_SETUP.md). For your own computer:
   1. Install Python 3 and copy `backend/config.example.json` to `backend/config.json`.
   2. Enter the keystring and shared secret of your Etsy app and the callback address. The address is shown in the panel under Settings, Etsy, Advanced. Register exactly the same address in your Etsy app. Optionally enter your shop ID.
   3. Start `START.bat` and keep the window open. It shows the server key.
3. In the panel open **Settings** and follow the setup list: connect the server with its key, authorize the Etsy shop, add your Gemini key, choose the shop defaults and match your categories.

The Gemini key and the server key are kept until Chrome closes. With **Remember on this computer** a key stays in this Chrome profile. It is stored unencrypted, so anyone who can use this Windows account could read it. **Forget** removes it completely. Keys are never part of a backup. The Etsy app credentials never enter the extension. Do not share `config.json`, keys or the contents of `backend/data`.

## Create one listing

1. **New:** add the **product photos**. If you have a spec sheet, tag or screenshot of the product, add it as the **product details image**: Gemini reads SKU, name, category, metal, weights, sizes and price from it and fills the form. Check what was filled in, and complete the rest. A template is optional. Tick metals and sizes, and enter one price per gold purity. **Fill from photos and notes** suggests entries, and you accept each one.
2. **Write listing:** Gemini receives the product details and up to three resized photos. Without a Gemini key the panel is in demo mode and writes sample text; a note on the page says so.
3. **Review:** read the text and work through the open points that the bar at the bottom names. Notes under **Please check** lead to the field they are about. Switch on **Real photo of this product** for at least one real, unedited photo; the photo type and the alt text are under **More**. Title, description and tags can each be written again on their own.
4. **Create Etsy Draft:** the button shows how many things are left and leads to the next one. The last step is your confirmation, which appears in the bar at the bottom. The server checks the category, profiles, return policy and section in your shop, creates the draft, adds photos, video, variations and attributes, and compares the result with your data. Points that Etsy has no matching value for are listed for you to complete there. After that the listing is read-only here: use **Open in Etsy** to edit the draft, or **Update description** to write a new description for it.

Templates and **Duplicate** keep category, facts, prices and settings. They never copy SKU, photos, photo types or confirmations. One template per category can be the default.

### The description

Every description has the same three parts: an introduction, the product details in a fixed order, and the shipping text. The heading names the category, such as "Bracelet details". All 17 fields are always there. Only the measurement and closure fields change their name, for example "Ring size" and "Band width" for rings or "Size" and "Backing" for earrings, and "Total diamond weight" reads "Total gemstone weight" for other stones.

The program writes the shop standards itself, so they read the same in every listing:

| Field | Standard | When it differs |
|---|---|---|
| Gemstone | Lab grown diamond, IGI certified | Other stones, another laboratory, "natural" or "no certificate" in your facts |
| Color / clarity | E-F / VS-VVS | Your facts state a grade outside this range |
| Material, Color | Solid 9K, 14K & 18K Gold in white, yellow or rose gold | Variations or your facts name the metals. Plated pieces are never called solid |
| Length (bracelets) | 6", 6.5", 7", 7.5" (custom on request) | Variations or your facts name the lengths |
| Closure (bracelets) | Box clasp with safety latch | Your facts name another closure |
| Adjustability, Personalization, Included items, Care instructions | Fixed sentences, adapted to the category | A line with the same label in your facts |

- Gemini writes the introduction and the open fields, such as design, style, role, stone shape and setting. A number, metal, stone or closure that your facts do not contain is left out.
- The number of diamonds comes from your facts, for example "Number of stones: 58".
- A field without a value in your details says "Please message us for details". A piece without any stone in its facts says "Not applicable" in the stone fields.
- The notes in Review name missing fields, facts that differ from the standards, and choices the description offers although the listing has no variations for them. Read them before you create the draft.
- The shipping text can be changed in Settings. An empty field uses the standard text.
- Descriptions of products you already saved stay as they are until you click **New description**.

### The product details image

- It is only read. It is never added to the photos, never sent to the server or to Etsy, and not stored with the finished product. The same file is refused as a product photo.
- A number, purity or claim that does not occur in the text of the image is not filled in. It is named below the image instead, as is anything that is hard to read.
- What you typed yourself stays. If the image says something else, you see its value and can take it with **Use**.
- A price labelled as cost, or in another currency than your shop, is not used. Cost, supplier and customer data never enter the listing.
- **Remove** also clears the values that came from the image.

## Many products at once

1. Put each product in its own folder inside one parent folder. The folder name is the SKU. Add up to 20 photos and, if you like, one MP4 and one details image named `details.jpg` (or `.png`, `.webp`; `specs` and `spec sheet` work too). An image with any other name is treated as a product photo.
2. Open **Bulk**, choose the parent folder and a template. Folders with a details image can do without a template. CSV values win over the image, and the image wins over the template. A folder stops if its image shows another SKU than the folder name.
3. Optional: add a CSV with what differs per product. **Download CSV with these SKUs** gives you a file to fill in.

| Column | Use |
|---|---|
| `sku` | Required. Same as the folder name. |
| `name`, `category`, `price`, `quantity`, `materials`, `template` | Replace the value of the template. |
| `facts` | Added after the facts of the template. |
| `14K`, `18K`, `Platinum`, … | Price of a metal that the template offers. |

4. Problems are shown below each folder before anything starts. **Write listings** then saves the ticked products and writes their listings one after another. You can keep working or stop. Waiting products stay in the list when the panel is closed, and **Continue** resumes them. Three failures in a row stop the queue.
5. Open the first product and use **Next to review**. A photo is never marked as real automatically, and no draft is created without your confirmation.

## Update descriptions of existing listings

The **Update** page rewrites old descriptions in the standard format. Only the description is sent to Etsy. Title, tags, price, variations, photos, stock and status are never part of the request.

1. Choose a status and click **Load listings**. Search by title, SKU or listing number, and filter by progress, for example **Old format**.
2. Tick one, several or all listings and click **Write descriptions**. Listings that already have the standard format are skipped. The facts come from the old text, the title, the materials and the variations. For products created with this tool, your saved facts are used instead. No photos are sent to Gemini, and Gemini is not asked at all if the old text already contains every value.
3. Open **Compare**. The old and the new text are next to each other in the full workspace and below each other in the side panel. Edit the new text if needed, correct the category and click **Approve**. Every later edit needs a new approval. **Approve selected** approves all ticked texts at once.
4. **Update in Etsy** sends the approved texts one after another. Active listings change for buyers at once. The button then offers the failed ones again, without touching those that succeeded.

- The notes name missing facts and shop standards that the old text did not state, such as "IGI certified". Approve only what is true for the piece.
- A listing whose description was changed in Etsy after loading is left as it is. Load the listings again and compare once more.
- The work stops when Etsy's request limit is reached, when the connection is lost, or after three failures in a row. Written and approved texts stay in this Chrome profile, so you can continue later. Keep the panel open while it works.
- **Restore original** and the **Update history** put the original description back. The server keeps the originals. If the text was changed in Etsy since the update, nothing is overwritten.
- The shop's bracelet reference listing is read-only and does not appear in the list. Drafts that are still being created cannot be updated.

## EU product safety

Settings, Etsy, **EU product safety** stores the manufacturer, the EU responsible person and safety warnings as defaults. All three can be changed per product. Create the manufacturer and responsible person records in Etsy first; the panel reads only their name and country. The shop itself is allowed as responsible person only when its legal address is in the EU. Production partners are not supported.

## When something goes wrong

- **A draft stops halfway:** open the product and click **Resume draft**. It continues on the same Etsy listing and adds only what is missing. If the draft was changed in Etsy, it stops without writing.
- **Etsy rejected the draft:** correct the named setting, make sure that Etsy has no draft for the product, then click **Retry rejected draft**.
- **You deleted a draft in Etsy:** click **I deleted the draft in Etsy**. The server frees the SKU only when Etsy no longer has the listing.
- **Error messages** say what to do and often have a button that leads to the right place. The original text is under **Technical details**. Settings, **Help** lists the recent problems.
- **Copy report for support** in the Etsy draft section of a sent product contains no keys or photos.
- **Manual export:** Settings, Help has a switch that shows the tools for copying or exporting a listing, the local draft test and the notes for manual export. Etsy drafts do not need them.

One SKU can have only one draft job. This does not detect listings that were created outside this tool.

## Data, backup and clean-up

- Products live in this Chrome profile. Removing the extension deletes them, so back up first.
- **Settings, Backup** stores products, photos, templates and defaults in your private Railway storage. It runs only when you click it. Restore adds missing products and never replaces an existing one.
- **Clean up stored photos** removes the server's copy of photos from drafts that were created more than 30 days ago. It shows the amount and asks first. Products in the browser, backups, draft history and Etsy are not affected.

## Update

Replace the files in the same folders or run `git pull`, then click **Reload** at `chrome://extensions`. Never remove the extension to update it. Keep `backend/config.json` and `backend/data`. Railway deploys the server by itself when `main` changes; a local server must be restarted. Update the server before the extension.

## Check in Etsy before publishing

Production method and tools, recipient and occasion, disclosure of AI images, thumbnail crop, legal, safety and customs fields, and every attribute the panel listed. Renewal is set to manual.

## Development

No build step and no packages are needed for the panel.

| Files | Content |
|---|---|
| `extension/app.mjs` | Entry point. Loads one module per feature: `home`, `newlisting`, `folders`, `queue`, `generate`, `review`, `reviewstate`, `drafts`, `shop`, `settings`, `backup`, `media`, `errorbar`, `pages`, `update`. The page `home` is called Products and `folders` Bulk in the menu. `ui.mjs` holds the shared state and imports no feature. |
| `extension/messages.mjs`, `keys.mjs` | Plain words for technical errors, for display only: stored errors keep the original text, because retry rules read it. Storage of the two keys. |
| `extension/jobs.mjs`, `logic.mjs`, `variants.mjs`, `presets.mjs`, `categories.mjs`, `photos.mjs`, `video.mjs`, `listings.mjs`, … | Rules without page access, covered by unit tests. |
| `backend/server.py` | Requests, job queue, storage and Etsy calls. |
| `backend/era_attributes.py`, `backend/era_listing.py` | Attribute matching, text rules and draft comparison. No requests. |
| `backend/era_updates.py` | Shape of existing listings and the comparison around a description update. No requests. |

```
node --test tests/*.test.mjs
python -m unittest discover -s tests -p "*_test.py"
node tests/browser-smoke.mjs
```

The first two run on GitHub for every push. The third needs Microsoft Edge on Windows. No test contacts Etsy or Gemini. A new backend file must also be added to the `Dockerfile`.
