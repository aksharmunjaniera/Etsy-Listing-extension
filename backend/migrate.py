import argparse, getpass, json, pathlib, re, sqlite3, urllib.parse, urllib.request, urllib.error
def main():
    ap=argparse.ArgumentParser(description="Copy historical local Etsy jobs to an existing ERA cloud backend. Never creates an Etsy listing.")
    ap.add_argument("database",type=pathlib.Path)
    ap.add_argument("origin")
    ap.add_argument("--apply",action="store_true")
    args=ap.parse_args()
    origin=args.origin.rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9-]+\.up\.railway\.app",origin):ap.error("Use the exact Railway HTTPS origin")
    db=args.database.resolve()
    if not db.is_file():ap.error("Database file not found")
    with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as conn:
        conn.row_factory=sqlite3.Row
        count=conn.execute("SELECT COUNT(*) FROM drafts").fetchone()[0]
    print(f"Found {count} historical jobs. No Etsy request will be made.")
    if not args.apply:
        print("Dry run only. Add --apply after backing up and stopping the old backend.")
        return
    key=getpass.getpass("Cloud ERA_ACCESS_KEY (hidden): ")
    if input("Type MIGRATE to copy the historical records, without requeueing any job: ")!="MIGRATE":return
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a,**kw):return None
    opener=urllib.request.build_opener(NoRedirect)
    ok=0;failed=0
    with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as conn:
        conn.row_factory=sqlite3.Row
        for row in conn.execute("SELECT id,sku,status,listing_id,request,error,progress,created FROM drafts ORDER BY created"):
            try:
                request=urllib.request.Request(origin+"/migration/job",data=json.dumps(dict(row)).encode(),headers={"X-Studio-Key":key,"Content-Type":"application/json"},method="POST")
                with opener.open(request,timeout=180) as response:
                    result=json.load(response)
                    if not ("imported" in result or "skipped" in result):raise RuntimeError("Unexpected response")
                ok+=1;print(row["sku"],"imported" if "imported" in result else "already imported")
            except urllib.error.HTTPError as e:
                failed+=1;print(row["sku"],"failed: HTTP",e.code)
            except Exception:
                failed+=1;print(row["sku"],"failed: network or response problem")
    print(f"Migration finished: {ok} imported/already present, {failed} failed. Keep original database. Do not use both backends to write.")
if __name__=="__main__":main()
