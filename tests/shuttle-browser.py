"""Authenticate against the built app with a fresh local fixture workspace."""
import os
import re
import secrets
import shutil
import socket
import subprocess
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

if os.environ.get("SHUTTLE_FIXTURES") != "true" or os.environ.get("RAILWAY_ENVIRONMENT_ID"):
    raise RuntimeError("Run with bin/shuttle-local.sh")
user = "browser-fixture-" + secrets.token_hex(8)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
base = f"http://localhost:{port}"
env = dict(os.environ, ADMIN_USERNAME=user, ORIGIN=base, PUBLIC_APP_URL=base, PORT=str(port), HOST="127.0.0.1")
password = (Path(env["SHUTTLE_LOCAL_STATE"]) / "login-password").read_text().strip()
app = subprocess.Popen(["node", "build"], env=env, stdout=subprocess.DEVNULL)
try:
    for _ in range(75):
        try:
            if urllib.request.urlopen(base + "/login", timeout=1).status == 200:
                break
        except OSError:
            time.sleep(0.15)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 920})
        page.goto(base + "/shuttle")
        expect(page).to_have_url(re.compile(r"/login$"))
        page.get_by_label("Username").fill(user)
        page.get_by_label("Password").fill(password)
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="Catalog matching")).to_be_visible()
        entries = page.locator(".entries li")
        expect(entries).to_have_count(6)
        status = page.get_by_label("Match status")
        status.select_option("review")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries).to_have_count(2)
        page.get_by_role("link", name=re.compile("Antler drawer pulls")).click()
        page.get_by_label("Etsy listing", exact=True).select_option("E204")
        page.get_by_role("button", name="Confirm match").click()
        expect(page.locator(".evidence").first).to_contain_text("Manually confirmed")
        page.get_by_label("Search listings").fill("no-such-fixture")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(page.get_by_text("No listings match these filters.", exact=False)).to_be_visible()
        page.get_by_role("link", name="Clear filters").click()
        page.get_by_label("Sort by").select_option("updated")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries.first).to_contain_text("S101")
        page.get_by_role("link", name=re.compile("Antler bottle opener")).click()
        expect(page.get_by_label("Inventory", exact=True)).to_be_disabled()
        page.get_by_label("Title", exact=True).check()
        page.get_by_role("button", name="Preview selected fields").click()
        preview = page.locator("#preview")
        expect(preview.locator("li")).to_have_count(1)
        expect(preview).to_contain_text("Shed antler opener → Antler bottle opener")
        page.get_by_role("button", name="Apply to fixture").click()
        expect(page.locator("#notifications .notice")).to_have_count(1)
        page.get_by_role("link", name="Etsy → Shopify", exact=True).click()
        expect(page.get_by_label("Title", exact=True)).to_have_count(0)
        page.get_by_label("Tags", exact=True).check()
        page.get_by_role("button", name="Preview selected fields").click()
        expect(preview).to_contain_text("Etsy → Shopify")
        expect(preview.locator("li")).to_have_count(1)
        page.get_by_role("button", name="Mark read").click()
        page.reload()
        expect(page.locator("#notifications .notice")).to_contain_text("Read")
        expect(page.get_by_role("button", name="Mark read")).to_have_count(0)
        page.set_viewport_size({"width": 390, "height": 844})
        if page.evaluate("document.documentElement.scrollWidth > innerWidth"):
            raise AssertionError("Fixture catalog exceeds mobile viewport")
        assert page.request.post(base + "/api/sync").status == 404
        page.get_by_role("button", name="Sign out").click()
        expect(page.get_by_label("Password")).to_be_visible()
        browser.close()
    print("Chromium passed sign-in, match review, empty filters, sort, both directions, selective apply, read state, mobile layout, write isolation and sign-out.")
finally:
    app.terminate()
    app.wait(timeout=15)
    cleanup = """import {PrismaClient} from '@prisma/client'; const db=new PrismaClient();
    const workspace=process.env.ADMIN_USERNAME; if(!workspace.startsWith('browser-fixture-')) throw Error('Unexpected test user');
    await db.shuttlePreview.deleteMany({where:{workspace}}); await db.shuttleMatch.deleteMany({where:{workspace}});
    await db.shuttleFixture.deleteMany({where:{workspace}}); await db.$disconnect();"""
    subprocess.run(["node", "--input-type=module", "-e", cleanup], env=env, check=True)
