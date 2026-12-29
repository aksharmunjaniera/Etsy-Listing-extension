# ERA Listing Studio — Railway cloud setup

**Single shop, draft only.** This version supports the existing local installation as well as a new cloud backend. Never run the old and new backends for actual Etsy writes simultaneously. Free-tier sleep/credit limits apply; this is not a guaranteed always-on service. Keep a local backup of your data.

## Deploy to Railway

1. Extract this ZIP. Keep the existing Chrome extension folder, config.json and backend/data backed up. Create an Empty Project and Empty Service named era-backend in the jewelrybyera Railway account. Stay on Free. Attach a persistent Volume at /data and deploy that change. Railway supplies RAILWAY_VOLUME_MOUNT_PATH automatically. Create a private Bucket named era-media in the project. Do not make the bucket public.
2. In PowerShell, from the extracted project, run `python backend/generate_secrets.py`. Copy the generated values directly into Railway Variables and your password manager, not into a chat or source repository.
3. Set the following service Variables BEFORE deployment:
   - ERA_CLOUD=1
   - ERA_ACCESS_KEY=<generated access key, at least 32 URL-safe characters>
   - ERA_TOKEN_KEY=<generated Fernet key, retain forever to decrypt the session>
   - ETSY_KEYSTRING, ETSY_SHARED_SECRET, ETSY_SHOP_ID, ETSY_REDIRECT_URI: copy the exact values from your existing backend/config.json privately. The shop ID is mandatory. The redirect URI is the existing extension's https://<32-character-extension-id>.chromiumapp.org/etsy callback; use the exact one already registered with Etsy.
   - AWS_ENDPOINT_URL = bucket ENDPOINT
   - AWS_ACCESS_KEY_ID = bucket ACCESS_KEY_ID
   - AWS_SECRET_ACCESS_KEY = bucket SECRET_ACCESS_KEY
   - AWS_S3_BUCKET_NAME = bucket BUCKET (actual unique bucket name, not display name)
   - AWS_DEFAULT_REGION = bucket REGION
   - AWS_S3_URL_STYLE = virtual (or path if your bucket Credentials tab requires path-style)
   Use Railway variable references from the bucket's Credentials tab or copy the values securely into the backend service. Never use read-only credentials for uploads. Confirm the mount is attached before deploying: an absent volume intentionally blocks startup.
4. Deploy the extracted project root (not just extension/). With the Railway CLI installed, sign in using `railway login`, run `railway link`, select the jewelrybyera workspace, project, environment and era-backend, then `railway up`. Alternatively push the clean code root to a private GitHub repository and connect it under service Settings > Source. The included Dockerfile and railway.toml set the Python start command and health check. Do not upload your old data/config or secrets to GitHub. In service Settings > Networking > Public Networking, Generate Domain and use the exact https://...up.railway.app domain. Visit /health; expected JSON {"ok": true}. Do not run more than one replica; SQLite uses a single writer.
5. Stop the old local backend. Back up its entire data folder. To migrate historic Etsy backend state, first dry-run (no credentials needed):
   `python backend/migrate.py "C:\path\to\old\backend\data\drafts.sqlite" https://your-service.up.railway.app`
   Then repeat the same command with --apply; the prompt accepts your cloud access key without echo. Imported IDs, SKUs and historical listing IDs are retained; interrupted records become uncertain and are never queued. Verify the counts and inspect any conflicts before using the cloud backend. Do not delete the old database.
6. Replace only the files in the **original** unpacked extension folder with extension/ files; reload at chrome://extensions (do not remove or install a separate copy). In Settings enter the Railway URL as Server address and ERA_ACCESS_KEY as Server key, click Connect server, grant the exact domain permission and click Authorize Etsy shop. The server key and the Gemini key are forgotten when Chrome closes, unless you tick Remember on this computer, which stores them unencrypted in this Chrome profile. Gemini still runs directly from Chrome. Confirm the same shop and click Load draft history; all prior IDs should be present. Do not recreate prior drafts.
7. Use Settings > Backup > Back up products and settings, to store local product snapshots and media. Restore missing products and settings imports ONLY missing local SKUs, replaces defaults after confirmation, and does not call Etsy writes. Explicit backups are not continuous sync. Re-run backup after edits and retain originals; the server does not automatically back up to another provider. Access from a second Chrome install requires the same extension ID/registered redirect or reconfiguration and authorization; this build deliberately permits only one extension origin. Do not overwrite the callback for your current setup casually.
8. After verifying migrated history, make one new real draft with a distinct SKU. Check Etsy draft state, inventory, photos and attributes. Never publish via this tool.

## Storage and operational notes
- Persistent SQLite holds listing/job data and backup metadata; the private bucket stores raw submitted photo/video bytes by SHA-256 digest, not large base64 strings. Bucket objects are reused by content address but re-uploaded on backup. Settings > Backup > Clean up stored photos deletes objects that neither a recent draft nor a backup uses; nothing is deleted automatically. The bucket is mandatory in cloud mode. Token and PKCE session state are encrypted at rest with ERA_TOKEN_KEY; the app secret and bucket credentials are Railway Variables, never committed. The server never logs the cloud key.
- Historical DB migration is explicit and does not touch Etsy. Old local jobs already in IndexedDB stay on the original Chrome profile; the cloud backup button is independent of migration.
- A restart during an external write leaves an uncertain job; queued jobs are blocked and require explicit no-draft confirmation before retry. Check actual Etsy history first. No automatic retries for uncertain partial writes. If Railway sleeps or monthly limits are reached, reconnect when available; keep PC online during actual submission/monitoring until verification.
- Railway Free resource limits and credit rules are subject to change. Monitor usage, especially large media and egress, and do not upgrade automatically. Free tier is not a production SLA. Live Railway deployment, bucket and Etsy verification require your account; local tests use mock services only.
