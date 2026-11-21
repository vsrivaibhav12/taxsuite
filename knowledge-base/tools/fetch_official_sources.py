#!/usr/bin/env python3
"""Download official TaxSuite sources from source_manifest.json.

Run from the knowledge-base root on an internet-connected, authorised machine:
  python tools/fetch_official_sources.py
  python tools/fetch_official_sources.py --include-installers
  python tools/fetch_official_sources.py --only itr_schema itr_validation

Only direct document/data URLs are downloaded. HTML catalogue pages are logged as manual-review items.
The script never bypasses authentication, CAPTCHA, consent, robots controls or portal access restrictions.
"""
from __future__ import annotations
import argparse, hashlib, json, mimetypes, os, sys, time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

try:
    import requests
except ImportError:
    print("Missing dependency: pip install requests", file=sys.stderr); raise SystemExit(2)

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "10_Source_Register" / "source_manifest.json"
LOG = ROOT / "10_Source_Register" / "download_log.json"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--include-installers", action="store_true", help="Also download large offline utility ZIPs if added to the manifest")
    ap.add_argument("--only", nargs="*", help="Limit to categories, e.g. primary_legislation itr_schema itr_validation")
    ap.add_argument("--timeout", type=int, default=60)
    ap.add_argument("--retries", type=int, default=2)
    args = ap.parse_args()
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    log = {"run_at_utc": datetime.now(timezone.utc).isoformat(), "items": []}
    sess = requests.Session()
    sess.headers.update({"User-Agent": "SVMD-TaxSuite-SourceArchiver/1.0 (official-source retrieval; contact project administrator)", "Accept": "application/pdf,application/json,application/zip,application/octet-stream,text/html,*/*"})

    for src in data["sources"]:
        if args.only and src["category"] not in args.only:
            continue
        item = {"id":src["id"],"url":src["url"],"status":"SKIPPED","retrieved_at_utc":datetime.now(timezone.utc).isoformat()}
        if not src.get("download") or src.get("format") == "html":
            item["reason"] = "Catalogue / HTML / manual review source; open from browser and archive relevant official documents."
            log["items"].append(item); continue
        rel = src.get("download_path")
        if not rel or str(rel).endswith("/"):
            item["reason"] = "No concrete download path in manifest"; log["items"].append(item); continue
        dest = (ROOT / rel).resolve()
        if ROOT.resolve() not in dest.parents:
            item["status"]="ERROR"; item["reason"]="Unsafe destination path"; log["items"].append(item); continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            item.update({"status":"ALREADY_PRESENT","sha256":sha256_file(dest),"bytes":dest.stat().st_size,"local_path":str(dest.relative_to(ROOT))})
            log["items"].append(item); continue
        last_err = None
        for attempt in range(args.retries + 1):
            try:
                with sess.get(src["url"], stream=True, timeout=args.timeout, allow_redirects=True) as resp:
                    item["http_status"] = resp.status_code
                    resp.raise_for_status()
                    ctype = (resp.headers.get("Content-Type") or "").lower()
                    tmp = dest.with_suffix(dest.suffix + ".part")
                    total = 0
                    with tmp.open("wb") as out:
                        for chunk in resp.iter_content(chunk_size=1024*256):
                            if not chunk: continue
                            total += len(chunk)
                            if total > 250*1024*1024:
                                raise RuntimeError("File exceeds 250 MB safety limit; retrieve manually if authorised")
                            out.write(chunk)
                    # Basic sanity check: reject HTML error pages masquerading as documents.
                    with tmp.open("rb") as f: head = f.read(512).lstrip()
                    if head.lower().startswith(b"<!doctype html") or head.lower().startswith(b"<html"):
                        tmp.unlink(missing_ok=True); raise RuntimeError("Server returned HTML instead of requested document")
                    fmt = src.get("format")
                    if fmt == "pdf" and not head.startswith(b"%PDF"):
                        tmp.unlink(missing_ok=True); raise RuntimeError("Expected PDF signature not found")
                    if fmt == "json":
                        try: json.loads(tmp.read_text(encoding="utf-8-sig"))
                        except Exception as e:
                            tmp.unlink(missing_ok=True); raise RuntimeError(f"Downloaded JSON did not parse: {e}")
                    os.replace(tmp, dest)
                    item.update({"status":"DOWNLOADED","bytes":total,"content_type":ctype,"sha256":sha256_file(dest),"local_path":str(dest.relative_to(ROOT))})
                    break
            except Exception as e:
                last_err = str(e)
                if attempt < args.retries: time.sleep(2 ** attempt)
        if item["status"] != "DOWNLOADED":
            item.update({"status":"FAILED","reason":last_err or "Unknown error"})
        log["items"].append(item)
        print(f"{item['status']:14} {src['id']}: {item.get('local_path') or item.get('reason','')}")

    LOG.write_text(json.dumps(log, indent=2), encoding="utf-8")
    print(f"\nWrote {LOG.relative_to(ROOT)}")
    failed = [x for x in log["items"] if x["status"] == "FAILED"]
    print(f"Downloaded/already present: {sum(x['status'] in ('DOWNLOADED','ALREADY_PRESENT') for x in log['items'])}; failed: {len(failed)}; manual-review/skipped: {sum(x['status']=='SKIPPED' for x in log['items'])}")
    return 1 if failed else 0

if __name__ == "__main__": raise SystemExit(main())
