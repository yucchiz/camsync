"""一時的なローカル配信と新規ブラウザで記録・添付の往復を検証する。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread

from playwright.sync_api import expect, sync_playwright


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.set_default_timeout(5000)
    page.goto(url)
    page.click("#lockBtn")
    for field, value in zip("HMS", ["12", "34", "56"]):
        page.fill("#cam" + field, value)
    page.click("#calculateBtn")
    page.fill("#camLocation", "Ａ棟 正面")
    page.click("#saveRecordBtn")
    expect(page.locator("#camLocation")).to_have_value("")
    page.click("#tab-history")
    page.locator(".history-item").click()
    page.get_by_role("button", name="編集", exact=True).click()
    expect(page.locator("#attachmentList")).to_contain_text("添付ファイルはありません")
    pdf = b"%PDF-1.4\n%%EOF"
    page.set_input_files("#attachmentFileInput", {
        "name": "sample.pdf", "mimeType": "application/pdf", "buffer": pdf
    })
    expect(page.locator("#attachmentList")).to_contain_text("sample.pdf")
    page.click("#editCancelBtn")
    page.click("#filterBtn")
    page.check("#attachedOnly")
    page.fill("#historyQuery", "別棟")
    expect(page.locator("#historyList")).to_contain_text("条件に合う記録はありません")
    page.click("#historyMenuBtn")
    page.click("#backupOptionsBtn")
    expect(page.locator("#includeAttachments")).to_be_checked()
    with page.expect_download() as download:
        page.click("#backupAllBtn")
    archive = download.value.path()
    page.fill("#historyQuery", "a棟 正面")
    items = page.locator(".history-item")
    expect(items).to_have_count(1)
    page.set_input_files("#restoreFileInput", {
        "name": "broken.camsync", "mimeType": "application/octet-stream",
        "buffer": archive.read_bytes()[:-1],
    })
    expect(page.locator("#toast")).to_contain_text("破損")
    expect(page.locator("#restoreDialog")).to_be_hidden()
    expect(items).to_have_count(1)
    page.click("#historyMenuBtn")
    page.click("#backupOptionsBtn")
    page.check('input[name="backupContents"]:not(#includeAttachments)')
    with page.expect_download() as download:
        page.click("#backupAllBtn")
    page.set_input_files("#restoreFileInput", download.value.path())
    expect(page.locator("#restoreSummary")).to_contain_text("添付ファイル0件")
    page.click("#restoreCancelBtn")
    page.click("#historyMenuBtn")
    page.click("#manageRecordsBtn")
    page.click("#clearAllBtn")
    expect(page.locator("#clearAllBtn")).to_be_hidden()
    page.click("#closeManagementBtn")
    expect(items).to_have_count(0)
    for action in ["Merge", "Merge", "Replace"]:
        page.set_input_files("#restoreFileInput", archive)
        expect(page.locator("#restoreSummary")).to_contain_text("添付ファイル1件")
        page.click("#restore" + action + "Btn")
        expect(page.locator("#restoreDialog")).to_be_hidden()
        expect(items).to_have_count(1)
        expect(items).to_contain_text("添付 1件")
    page.evaluate("async () => { await navigator.serviceWorker.ready; }")
    page.context.set_offline(True)
    page.reload()
    page.click("#tab-history")
    expect(items).to_have_count(1)
    items.click()
    page.get_by_role("button", name="編集", exact=True).click()
    with page.expect_download() as download:
        page.locator("#attachmentList button", has_text="保存").click()
    assert download.value.path().read_bytes() == pdf
    assert not errors, errors


if __name__ == "__main__":
    handler = partial(SimpleHTTPRequestHandler, directory=Path(__file__).resolve().parents[1])
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as playwright:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = playwright.chromium.launch(executable_path=which("chromium") or which("google-chrome"))
        page = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        try:
            exercise(page, f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()
