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
        page.set_default_timeout(8000)
        page.goto(base + "/shuttle")
        expect(page).to_have_url(re.compile(r"/login$"))
        page.get_by_label("Username").fill(user)
        page.get_by_label("Password").fill(password)
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("heading", name="Catalog matching")).to_be_visible()
        entries = page.locator("tbody tr")
        expect(entries).to_have_count(9)
        setup_catalog = """import {PrismaClient} from '@prisma/client'; const db=new PrismaClient();
        const workspace=process.env.ADMIN_USERNAME; if(!workspace.startsWith('browser-fixture-')) throw Error('Unexpected test user');
        for(const [side,key,url] of [
            ['SHOPIFY','S101','https://shop.example.test/products/bottle-opener'],
            ['ETSY','E201','https://www.etsy.com/listing/123456789/opener'],
            ['ETSY','E206','https://www.etsy.com/listing/234567890/napkin-ring']
        ]) {
            const where={workspace_side_key:{workspace,side,key}};
            const record=await db.shuttleFixture.findUniqueOrThrow({where});
            await db.shuttleFixture.update({where,data:{fields:{...record.fields,_transfer:{url}}}});
        }
        await db.shuttleIgnoredListing.createMany({data:[
            {workspace,side:'SHOPIFY',key:'S101'},
            {workspace,side:'ETSY',key:'E201'},
            {workspace,side:'ETSY',key:'E202'}
        ]});
        await db.$disconnect();"""
        subprocess.run(["node", "--input-type=module", "-e", setup_catalog], env=env, check=True)
        page.reload()
        expect(entries).to_have_count(8)
        expect(page.locator(".summary")).to_contain_text("2 matched · 2 need review · 8 entries")
        expect(entries.filter(has_text="S101")).to_have_count(0)
        expect(entries.filter(has_text="E202")).to_contain_text("Matched")
        page.goto(base + "/shuttle?store=etsy&status=ignored")
        expect(entries).to_have_count(1)
        expect(entries.first).to_contain_text("S101")
        expect(entries.first).to_contain_text("E201")
        entries.first.get_by_role("button", name="Restore pair").click()
        expect(entries).to_have_count(0)
        page.goto(base + "/shuttle")
        expect(entries).to_have_count(9)
        opener = entries.filter(has_text="S101")
        expect(opener).to_contain_text("Matched")
        expect(opener).to_contain_text("E201")
        expect(opener.get_by_role("img", name="Shopify", exact=True)).to_be_visible()
        expect(opener.get_by_role("img", name="Etsy", exact=True)).to_be_visible()
        opener.get_by_role("button", name="View", exact=True).click()
        shopify = opener.get_by_role("link", name="View on Shopify")
        etsy = opener.get_by_role("link", name="View on Etsy")
        expect(shopify).to_be_visible()
        expect(shopify).to_have_attribute("href", "https://shop.example.test/products/bottle-opener")
        expect(etsy).to_have_attribute("href", "https://www.etsy.com/listing/123456789/opener")
        expect(etsy).to_have_attribute("target", "_blank")
        # The menu should open underneath its trigger, including inside a scrollable table.
        trigger = opener.get_by_role("button", name="View", exact=True).bounding_box()
        view_position = shopify.bounding_box()
        assert 0 <= view_position["x"] <= trigger["x"] and 0 <= view_position["y"] - trigger["y"] < 65
        page.keyboard.press("Escape")
        expect(shopify).not_to_be_visible()
        page.get_by_role("link", name="Etsy", exact=True).click()
        expect(entries).to_have_count(6)
        page.get_by_label("State", exact=True).select_option("sold-out")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries).to_have_count(1)
        expect(entries.first).to_contain_text("E206")
        entries.first.get_by_role("button", name="View", exact=True).click()
        expect(entries.first.get_by_role("link", name="View on Etsy")).to_be_visible()
        expect(entries.first.get_by_role("link", name="View on Shopify")).to_have_count(0)
        page.keyboard.press("Escape")
        entries.first.get_by_role("button", name="Ignore", exact=True).click()
        expect(entries).to_have_count(0)
        page.reload()
        expect(entries).to_have_count(0)
        page.get_by_label("Match", exact=True).select_option("ignored")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries).to_have_count(1)
        expect(entries.first).to_contain_text("Ignored")
        entries.first.get_by_role("button", name="Restore", exact=True).click()
        expect(entries).to_have_count(0)
        page.goto(base + "/shuttle?store=etsy&state=sold-out&status=unmatched")
        expect(entries.first).to_contain_text("E206")
        page.get_by_role("link", name="Clear filters").click()
        page.get_by_role("link", name="All listings", exact=True).click()
        page.get_by_label("Match", exact=True).select_option("review")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries).to_have_count(2)
        page.get_by_role("link", name=re.compile("Antler drawer pulls")).click()
        dialog = page.get_by_role("dialog")
        dialog.get_by_label("Etsy listing", exact=True).select_option("E204")
        dialog.get_by_role("button", name="Confirm match").click()
        expect(entries.filter(has_text="Antler drawer pulls")).to_contain_text("Matched")
        page.get_by_label("Search listings").fill("no-such-fixture")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(page.get_by_text("No listings match these filters.", exact=True)).to_be_visible()
        page.get_by_role("link", name="Clear filters").click()
        page.get_by_label("Sort by").select_option("shopify")
        page.get_by_role("button", name="Filter", exact=True).click()
        expect(entries.first).to_contain_text("S101")
        opener = entries.filter(has_text="S101")
        opener.get_by_role("link", name="Diff", exact=True).click()
        expect(dialog).to_contain_text("Etsy → Shopify")
        expect(dialog).to_contain_text("$69.00 → $54.00")
        dialog.get_by_text("Expand text diff").click()
        expect(dialog.locator("del").first).to_be_visible()
        expect(dialog.locator("ins").first).to_be_visible()
        expect(dialog.get_by_text("<p>", exact=False)).to_have_count(0)
        dialog.get_by_role("link", name="Shopify → Etsy", exact=True).click()
        expect(dialog).to_contain_text("$54.00 → $69.00")
        dialog.get_by_role("link", name="Select updates").click()
        expect(dialog.get_by_role("heading", name="Update in Etsy")).to_be_visible()
        dialog.get_by_role("button", name="Preview selected fields").click()
        expect(dialog.get_by_role("alert")).to_contain_text("Select one or more")
        dialog.get_by_role("button", name="Select changed fields").click()
        expect(dialog.get_by_label("Price", exact=True)).to_be_checked()
        for checkbox in dialog.get_by_role("checkbox").all():
            if checkbox.is_enabled():
                checkbox.uncheck()
        dialog.get_by_label("Price", exact=True).check()
        dialog.get_by_role("button", name="Preview selected fields").click()
        preview = page.locator("#preview")
        expect(preview).to_contain_text("1 selected")
        expect(preview).to_contain_text("Price")
        preview_id = preview.locator("input[name=id]").input_value()
        dialog.get_by_role("button", name="Apply to fixture").click()
        expect(page.locator("#notifications .notice")).to_have_count(1)
        response = page.request.post(base + "/shuttle?/apply&mode=fixture", form={"id": preview_id}, headers={"Origin": base, "Accept": "text/html"})
        assert response.ok
        page.reload()
        expect(page.locator("#notifications .notice")).to_have_count(1)
        page.get_by_role("button", name="Mark read", exact=True).click()
        expect(page.locator("#notifications .notice")).to_contain_text("Read")
        opener.get_by_role("link", name="Quick Edit").click()
        expect(dialog.get_by_role("heading", name="Quick Edit")).to_be_visible()
        shop = dialog.get_by_role("group", name=re.compile("Shopify"))
        etsy = dialog.get_by_role("group", name=re.compile("Etsy"))
        expect(shop.get_by_label("Quantity", exact=True)).to_have_value("4")
        expect(etsy.get_by_label("Quantity", exact=True)).to_have_value("3")
        shop.get_by_label("Title", exact=True).fill("Updated Shopify title")
        etsy.get_by_label("Title", exact=True).fill("Updated Etsy title")
        shop.get_by_label("Quantity", exact=True).fill("6")
        shop.get_by_label("Status", exact=True).select_option("draft")
        etsy.get_by_label("Quantity", exact=True).fill("0")
        etsy.get_by_label("Status", exact=True).select_option("inactive")
        dialog.get_by_role("button", name="Save", exact=True).click()
        expect(dialog.get_by_role("status")).to_have_text("Changes saved.")
        expect(shop.get_by_label("Quantity", exact=True)).to_have_value("6")
        expect(etsy.get_by_label("Status", exact=True)).to_have_value("inactive")
        dialog.get_by_role("link", name="Close quick edit").click()
        expect(dialog).not_to_be_visible()
        expect(opener).to_contain_text("6 in stock")
        expect(opener).to_contain_text("0 in stock")
        page.reload()
        opener.get_by_role("link", name="Quick Edit").click()
        expect(shop.get_by_label("Title", exact=True)).to_have_value("Updated Shopify title")
        expect(etsy.get_by_label("Title", exact=True)).to_have_value("Updated Etsy title")
        expect(shop.get_by_label("Status", exact=True)).to_have_value("draft")
        expect(etsy.get_by_label("Quantity", exact=True)).to_have_value("0")
        page.mouse.click(10, 10)
        expect(dialog).not_to_be_visible()
        page.locator("tbody tr").filter(has_text="S106").get_by_role("link", name="Quick Edit").click()
        expect(dialog.get_by_role("group")).to_have_count(1)
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        page.get_by_role("button", name="Simulate matched sales").click()
        expect(page.locator("#notifications .notice")).to_have_count(3)
        expect(page.locator("#notifications")).to_contain_text("Source listing is at zero")
        expect(page.locator("#notifications")).to_contain_text("still has 3 available")
        page.get_by_role("button", name="Simulate matched sales").click()
        expect(page.locator("#notifications .notice")).to_have_count(3)
        page.get_by_role("button", name="Mark sale read").first.click()
        expect(page.get_by_role("button", name="Mark sale read")).to_have_count(1)
        page.reload()
        expect(page.get_by_role("button", name="Mark sale read")).to_have_count(1)
        napkin = entries.filter(has_text="S106")
        napkin.get_by_role("link", name="Create in Etsy").click()
        dialog.get_by_label("Destination shipping profile").select_option("etsy-standard")
        dialog.get_by_role("button", name="Review shipping").click()
        expect(dialog).to_contain_text("etsy-standard")
        dialog.get_by_role("button", name="Save transfer preview").click()
        transfer_id = dialog.locator("input[name=id]").input_value()
        dialog.get_by_role("button", name="Create fixture draft and match").click()
        expect(dialog).to_contain_text("Manually confirmed")
        expect(dialog).to_contain_text("Transferred")
        response = page.request.post(base + "/shuttle?/create&mode=fixture", form={"id": transfer_id, "side":"SHOPIFY", "key":"S106"}, headers={"Origin": base, "Accept": "text/html"})
        assert response.ok and re.findall(r"D-[a-f0-9]{16}", response.text())
        dialog.get_by_role("button", name="Unlink match").click()
        expect(napkin).to_contain_text("Unmatched")
        page.reload()
        expect(napkin).to_contain_text("Unmatched")
        seed_pages = """import {PrismaClient} from '@prisma/client'; const db=new PrismaClient();
        const workspace=process.env.ADMIN_USERNAME; if(!workspace.startsWith('browser-fixture-')) throw Error('Unexpected test user');
        const {fields}=await db.shuttleFixture.findFirstOrThrow({where:{workspace,key:'S106'}});
        const listings=Array.from({length:210},(_,i)=>({
            workspace,side:'SHOPIFY',key:'PAGE-'+i,updatedAt:new Date(),
            fields:{...fields,title:'Page test '+i,description:'Detail only description',inventory:0}
        }));
        await db.shuttleFixture.createMany({data:listings});
        await db.shuttleIgnoredListing.createMany({data:listings.slice(0,79).map(({workspace,side,key})=>({workspace,side,key}))});
        await db.$disconnect();"""
        subprocess.run(["node", "--input-type=module", "-e", seed_pages], env=env, check=True)
        response = page.goto(base + "/shuttle?status=ignored&page=3")
        assert "Detail only description" not in response.text()
        size = page.get_by_role("combobox", name="Rows per page")
        expect(size).to_have_value("100")
        expect(entries).to_have_count(79)
        expect(page.locator(".page-controls")).to_contain_text("79 results")
        expect(page.get_by_role("link", name="Next")).to_have_count(0)
        size.select_option("50")
        expect(entries).to_have_count(50)
        page.locator(".page-controls").get_by_role("link", name="Next").click()
        expect(entries).to_have_count(29)
        expect(size).to_have_value("50")
        entries.last.get_by_role("link", name="Quick Edit").click()
        expect(dialog).to_be_visible()
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()
        expect(entries).to_have_count(29)
        expect(size).to_have_value("50")
        size.select_option("200")
        expect(entries).to_have_count(79)
        page.get_by_role("link", name="Clear filters").click()
        expect(size).to_have_value("200")
        expect(entries.filter(has_text="Page test")).to_have_count(131)
        page.goto(base + "/shuttle?pageSize=999999")
        expect(size).to_have_value("100")
        expect(entries).to_have_count(100)
        page.set_viewport_size({"width": 390, "height": 844})
        if page.evaluate("document.documentElement.scrollWidth > innerWidth"):
            raise AssertionError("Fixture catalog exceeds mobile viewport")
        assert page.request.post(base + "/api/sync").status == 404
        page.get_by_role("link", name=re.compile("Meridian Antler Addiction")).click()
        expect(page.locator('aside').get_by_role("link", name="Shuttle", exact=True)).to_be_visible()
        assert page.request.get(base + '/').ok
        page.get_by_role("link", name="Shuttle", exact=True).click()
        page.get_by_role("button", name="Sign out").click()
        expect(page.get_by_label("Password")).to_be_visible()
        browser.close()
    print("Chromium passed storefront badges and menus, Quick Edit and dismissal, ignore and restore, listing filters, pagination, directional diffs, selective updates, transfer replay and persistent notifications.")
finally:
    app.terminate()
    app.wait(timeout=15)
    cleanup = """import {PrismaClient} from '@prisma/client'; const db=new PrismaClient();
    const workspace=process.env.ADMIN_USERNAME; if(!workspace.startsWith('browser-fixture-')) throw Error('Unexpected test user');
    await db.shuttlePreview.deleteMany({where:{workspace}}); await db.shuttleMatch.deleteMany({where:{workspace}});
    await db.shuttleIgnoredListing.deleteMany({where:{workspace}});
    await db.shuttleTransfer.deleteMany({where:{workspace}}); await db.shuttleUnlink.deleteMany({where:{workspace}}); await db.shuttleSale.deleteMany({where:{workspace}});
    await db.shuttleFixture.deleteMany({where:{workspace}}); await db.$disconnect();"""
    subprocess.run(["node", "--input-type=module", "-e", cleanup], env=env, check=True)
