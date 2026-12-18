"""Loads the corpus for the AI-01..AI-03 gold topics into a LOCAL LumiGap stack through the admin sync API.

One POST /api/v1/admin/sync per topic of fill_gold_draft.TOPICS (OpenAlex search, yearFrom, maxPages pages of 100).
Admin credentials come from LUMIGAP_ADMIN_EMAIL and LUMIGAP_ADMIN_PASSWORD. Refuses any base URL that is not local.
"""
import argparse
import json
import os
import sys
import time
import urllib.parse

from collect import Api
from fill_gold_draft import TOPICS, YEARS


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:4000")
    ap.add_argument("--pages", type=int, default=2)
    ap.add_argument("--pause", type=float, default=3)
    ap.add_argument("--embed-only", action="store_true", help="skip the syncs; queue the embedding backlog (POST /admin/embed)")
    args = ap.parse_args()
    if urllib.parse.urlparse(args.base).hostname not in ("localhost", "127.0.0.1"):
        sys.exit("ingest_corpus.py only runs against a local stack")
    api = Api(args.base)
    os.environ["LUMIGAP_EMAIL"] = os.environ.get("LUMIGAP_ADMIN_EMAIL", "")
    os.environ["LUMIGAP_PASSWORD"] = os.environ.get("LUMIGAP_ADMIN_PASSWORD", "")
    api.login()
    if args.embed_only:
        print("embed", json.dumps(api.call("POST", "/admin/embed"))[:300])
        print("status", json.dumps(api.call("GET", "/admin/embed/status"))[:300])
        return
    for t in TOPICS:
        try:
            r = api.call("POST", "/admin/sync", json={"searchText": t, "yearFrom": YEARS[0], "maxPages": args.pages})
            print("queued", t, json.dumps(r)[:160])
        except RuntimeError as e:
            print("FAILED", t, e)
        time.sleep(args.pause)


if __name__ == "__main__":
    main()
