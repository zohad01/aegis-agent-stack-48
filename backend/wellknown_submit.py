"""Submit Aegis listing to Wellknown. Key from env only, never commit it.
Usage: WELLKNOWN_API_KEY=... python wellknown_submit.py"""
import json, os, sys, urllib.request
key = os.environ.get("WELLKNOWN_API_KEY")
if not key:
    sys.exit("Set WELLKNOWN_API_KEY in your environment first.")
manifest = json.load(open(os.path.join(os.path.dirname(__file__), "..", "wellknown.json")))
req = urllib.request.Request(
    "https://wellknown.ai/api/records",
    data=json.dumps(manifest).encode(),
    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    method="POST")
try:
    print(urllib.request.urlopen(req, timeout=15).read().decode())
except Exception as e:
    print("Submit failed:", e)
    print("Check the API base URL in your Wellknown dashboard and update it here.")
