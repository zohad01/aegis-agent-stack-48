"""Submit Aegis listing to Wellknown. Key from env only, never commit it.
PowerShell: $env:WELLKNOWN_API_KEY="..."; python backend/wellknown_submit.py"""
import json, os, sys, urllib.request, urllib.error
key = os.environ.get("WELLKNOWN_API_KEY")
if not key:
    sys.exit("Set WELLKNOWN_API_KEY in your environment first.")
manifest = json.load(open(os.path.join(os.path.dirname(__file__), "..", "wellknown.json")))
req = urllib.request.Request(
    "https://wellknown.network/api/v1/submit",
    data=json.dumps({"manifest": manifest}).encode(),
    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) aegis-submit"},
    method="POST")
try:
    print(urllib.request.urlopen(req, timeout=60).read().decode())
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode())
except Exception as e:
    print("Submit failed:", e)
