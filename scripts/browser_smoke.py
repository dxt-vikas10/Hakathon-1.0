"""Browser acceptance test against an isolated local Docker stack, with synthetic accounts."""
import os
import secrets
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("SWAPNEXUS_TEST_URL", "http://127.0.0.1:8080")
if BASE not in ("http://127.0.0.1:8080", "http://localhost:8080"):
    raise RuntimeError("Browser smoke test must use the disposable loopback stack.")

def check_flow(browser, width, height):
    context = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
    page = context.new_page()
    page.set_default_timeout(30_000)
    username = "qa_" + secrets.token_hex(6)
    password = "SwapNexusQA!" + secrets.token_hex(8)
    try:
        page.goto(BASE)
        expect(page.get_by_role("heading", name="Welcome back")).to_be_visible()
        page.get_by_role("button", name="Create driver account").click()
        page.get_by_label("Display name").fill("Synthetic QA Driver")
        page.get_by_label("Username").fill(username)
        page.get_by_label("Password", exact=True).fill(password)
        page.get_by_role("button", name="Create account").click()
        expect(page.get_by_role("button", name="Sign out")).to_be_visible()
        if width <= 760:
            page.get_by_role("button", name="Open menu").click()
        page.get_by_role("button", name="Intelligent routing", exact=True).click()
        page.get_by_role("button", name="Find best station").click()
        expect(page.get_by_role("heading", name="Routing results")).to_be_visible(timeout=45_000)
        expect(page.get_by_role("heading", name="Recommended station map")).to_be_visible()
        select = page.get_by_role("button", name="Select destination").first
        expect(select).to_be_visible()
        select.click()
        page.get_by_role("button", name="Re-evaluate route").click()
        expect(page.get_by_text("Destination retained", exact=True).or_(page.get_by_text("Rerouted", exact=True))).to_be_visible(timeout=45_000)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "Page overflows viewport"
        page.get_by_role("button", name="Sign out").click()
        expect(page.get_by_role("heading", name="Welcome back")).to_be_visible()
        page.get_by_label("Username").fill(username)
        page.get_by_label("Password", exact=True).fill(password)
        page.get_by_role("button", name="Sign in", exact=True).click()
        expect(page.get_by_role("button", name="Sign out")).to_be_visible()
        print(f"PASS {width}x{height}: signup, authenticated routing/map, reassessment, viewport, logout/login")
    except Exception:
        page.screenshot(path=f"browser-failure-{width}.png", full_page=True)
        raise
    finally:
        context.close()

with sync_playwright() as p:
    browser = p.chromium.launch()
    for size in ((1366, 900), (390, 844)):
        check_flow(browser, *size)
    browser.close()
