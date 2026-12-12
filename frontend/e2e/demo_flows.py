"""End-to-end check of the demo, as a judge would see it.

Usage: python3 e2e/demo_flows.py [BASE_URL]
  BASE_URL defaults to serving dist-demo/ and dist/ locally.
Asserts:
  * impersonator: freeze -> challenge -> 3 wrong answers -> BLOCKED; never RELEASED
  * genuine: freeze -> challenge -> correct answer -> VERIFIED step before RELEASED
  * evidence report: outcome + intact hash chain
  * stream drop shows reconnect banner and recovers
  * unknown route and unreachable live API show error panels
"""
import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "e2e" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)

# Records every band that appears, in order, plus whether a VERIFIED record existed.
OBSERVER = """
window.__bands = [];
new MutationObserver(() => {
  for (const id of ['freeze-band','verified-band','released-band','blocked-band']) {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (el && window.__bands[window.__bands.length-1] !== id) window.__bands.push(id);
  }
}).observe(document, {subtree: true, childList: true});
"""


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(directory, port):
    handler = functools.partial(_Quiet, directory=str(directory))
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(("127.0.0.1", port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def new_page(browser, errors, w=1920, h=1080):
    page = browser.new_page(viewport={"width": w, "height": h})
    page.add_init_script(OBSERVER)
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    return page


def impersonator(browser, base, errors):
    page = new_page(browser, errors)
    page.goto(f"{base}/?speed=5&autoverify=1500#impersonator")
    expect(page.get_by_test_id("tiles")).to_contain_text("Aegis")
    band = page.get_by_test_id("freeze-band")
    expect(band).to_be_visible(timeout=15000)
    expect(band).to_contain_text("Payment frozen")
    expect(page.get_by_test_id("band-amount")).to_have_text("$250,000")
    expect(page.get_by_test_id("payment-stamp")).to_contain_text("Frozen")
    page.wait_for_timeout(2500)  # let risk escalate to 95
    page.screenshot(path=SHOTS / "1-impersonator-frozen.png")
    sheet = page.get_by_test_id("challenge-sheet")
    expect(sheet).to_be_visible(timeout=15000)
    expect(page.get_by_test_id("risk-score")).to_have_text("95")
    page.screenshot(path=SHOTS / "2-impersonator-challenge.png")
    for i, wrong in enumerate(["project atlas", "i don't recall", "blue horizon"]):
        page.get_by_test_id("challenge-input").fill(wrong)
        page.get_by_test_id("challenge-submit").click()
        if i < 2:
            expect(page.get_by_test_id("challenge-feedback")).to_contain_text(f"{2 - i} attempt")
    expect(page.get_by_test_id("blocked-band")).to_be_visible()
    expect(page.get_by_test_id("blocked-band")).to_contain_text("not an accusation")
    page.screenshot(path=SHOTS / "3-impersonator-blocked.png")
    bands = page.evaluate("window.__bands")
    assert "released-band" not in bands and "verified-band" not in bands, bands
    page.get_by_test_id("open-evidence").click()
    expect(page.get_by_test_id("evidence-outcome")).to_have_text("Blocked, verification not completed")
    expect(page.get_by_test_id("chain-status")).to_have_text("Hash chain intact")
    page.screenshot(path=SHOTS / "4-impersonator-evidence.png", full_page=True)
    print("impersonator OK", bands)
    page.close()


def genuine(browser, base, errors):
    page = new_page(browser, errors)
    page.goto(f"{base}/?speed=5&autoverify=1500#genuine")
    expect(page.get_by_test_id("freeze-band")).to_be_visible(timeout=15000)
    expect(page.get_by_test_id("risk-score")).to_have_text("0")
    expect(page.get_by_test_id("challenge-sheet")).to_be_visible(timeout=15000)
    expect(page.get_by_test_id("challenge-prompt")).to_contain_text("codename")
    page.get_by_test_id("challenge-input").fill("Blue Ledger")
    page.get_by_test_id("challenge-submit").click()
    released = page.get_by_test_id("released-band")
    expect(released).to_be_visible()
    expect(released).to_contain_text("Daniel (CFO) verified their identity with Aegis by knowledge check")
    expect(page.get_by_test_id("payment-stamp")).to_contain_text("Released")
    page.screenshot(path=SHOTS / "5-genuine-released.png")
    page.get_by_test_id("open-evidence").click()
    expect(page.get_by_test_id("evidence-outcome")).to_have_text("Released after verification")
    timeline = page.get_by_test_id("timeline").inner_text()
    assert timeline.index("Identity verified") < timeline.index("Payment released"), "VERIFIED must precede RELEASED"
    expect(page.get_by_test_id("chain-status")).to_have_text("Hash chain intact")
    print("genuine OK", page.evaluate("window.__bands"))
    page.close()


def reconnect(browser, base, errors):
    page = new_page(browser, errors)
    page.goto(f"{base}/?speed=2&presenter=1&autoverify=-1#impersonator")
    expect(page.get_by_test_id("presenter-dock")).to_be_visible()
    page.wait_for_timeout(1200)
    page.get_by_role("button", name="Drop live stream for 5s").click()
    expect(page.get_by_test_id("reconnect-banner")).to_be_visible()
    page.screenshot(path=SHOTS / "6-reconnecting.png")
    expect(page.get_by_test_id("reconnect-banner")).to_be_hidden(timeout=10000)
    expect(page.get_by_test_id("freeze-band")).to_be_visible(timeout=15000)
    print("reconnect OK")
    page.close()


def mobile(browser, base, errors):
    page = new_page(browser, errors, 390, 844)
    page.goto(f"{base}/?speed=5&autoverify=1500#impersonator")
    expect(page.get_by_test_id("challenge-sheet")).to_be_visible(timeout=20000)
    page.screenshot(path=SHOTS / "7-mobile-challenge.png", full_page=False)
    page.close()


def error_states(browser, base, live_base, errors):
    page = new_page(browser, errors)
    page.goto(f"{base}/#nope")
    expect(page.get_by_test_id("error-panel")).to_contain_text("doesn't exist")
    page.goto(f"{base}/#start")
    expect(page.get_by_test_id("start-impersonator")).to_be_visible()
    page.screenshot(path=SHOTS / "0-lobby.png")
    if live_base:
        page.goto(f"{live_base}/?mode=live&api=http://127.0.0.1:9#impersonator")
        expect(page.get_by_test_id("error-panel")).to_contain_text("Can't reach the Aegis server", timeout=10000)
        page.screenshot(path=SHOTS / "8-live-unreachable.png")
    print("error states OK")
    page.close()


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else None
    live_base = None
    servers = []
    if not base:
        servers.append(serve(ROOT / "dist-demo", 4173)); base = "http://127.0.0.1:4173"
        if (ROOT / "dist").exists():
            servers.append(serve(ROOT / "dist", 4174)); live_base = "http://127.0.0.1:4174"
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome" if not base.startswith("https") else None)
        error_states(browser, base, live_base, errors)
        impersonator(browser, base, errors)
        genuine(browser, base, errors)
        reconnect(browser, base, errors)
        mobile(browser, base, errors)
        browser.close()
    unexpected = [e for e in errors if "127.0.0.1:9" not in e and "ERR_CONNECTION_REFUSED" not in e and "ERR_UNSAFE_PORT" not in e]
    assert not unexpected, f"console errors: {unexpected}"
    print("ALL DEMO FLOWS PASSED")


if __name__ == "__main__":
    main()
