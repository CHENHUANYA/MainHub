"""Exercise complete role pages with isolated API responses and real DOM events."""
import json
from pathlib import Path
from urllib.parse import urlsplit

import pytest


ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def acceptance_browser():
    playwright = pytest.importorskip("playwright.sync_api")
    with playwright.sync_playwright() as runner:
        try:
            browser = runner.chromium.launch(channel="msedge", headless=True)
        except playwright.Error as exc:
            pytest.skip(f"Headless Edge unavailable: {exc}")
        yield browser
        browser.close()


@pytest.mark.parametrize("role", ["assistant", "operator", "maintenance", "supervisor", "admin"])
def test_role_acceptance_regressions_in_complete_page(acceptance_browser, tmp_path, role):
    user_role = "maintenance" if role == "assistant" else role
    user = {"user_id": "tester", "role": user_role, "line_scope": ["utilities"], "active": True}
    company = {
        "status": "ok", "company": {"display_name": "Acceptance Company"},
        "default_manual": "compressor_demo",
        "collections": [{"id": name, "display_name": name, "ready": False, "supports_alarm_lookup": False}
                        for name in ("compressor_demo", "other_manual")],
        "lines": [{"id": "utilities", "display_name": "Utilities"}],
        "machines": [{"id": "AIR-01", "display_name": "Air compressor", "line_id": "utilities",
                      "collection": "compressor_demo"}], "sites": [],
    }
    order = {
        "id": "WO-1", "issue_id": "ISS-1", "status": "assigned" if role == "supervisor" else "verified",
        "alarm_code": "SYMPTOM", "assigned_to": "tester", "priority": "medium",
        "machine_id": "AIR-01", "manual": "compressor_demo", "description": "MOCK description",
        "version": 1, "kb_review_status": "not_ready", "notes": "[Operator follow-up] MOCK note",
        "created_at": "2026-10-12T00:00:00Z", "completed_at": "2026-10-12T01:00:00Z",
    }
    issue = {"issue_id": "ISS-1", "work_order_id": "WO-1", "status": "completed", "machine_id": "AIR-01",
             "manual": "compressor_demo", "line_id": "utilities", "description": "MOCK description",
             "severity": "medium", "version": 1}
    settings = {"default_manual": "compressor_demo", "session_hours": 3, "session_hours_source": "environment",
                "allow_operator_reopen": True, "revision": "initial"}
    writes = []
    errors = []
    context = acceptance_browser.new_context(viewport={"width": 1100, "height": 850})
    context.add_init_script(f"localStorage.setItem('alarmAuthUser', {json.dumps(json.dumps(user))});")
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))

    def serve(route):
        request = route.request
        path = urlsplit(request.url).path
        if path.startswith("/static/"):
            asset = ROOT / path.lstrip("/")
            kind = "text/css" if asset.suffix == ".css" else "application/javascript"
            route.fulfill(path=str(asset), content_type=kind)
            return
        if path == f"/{role}":
            route.fulfill(path=str(ROOT / f"{role}.html"), content_type="text/html; charset=utf-8")
            return
        if request.method == "PATCH":
            writes.append((path, request.post_data_json))
            data = {"status": "ok", "changed": True, "settings": {**settings, "revision": "updated"}}
        else:
            data = {
                "/company-config": company,
                "/system-settings": {"status": "ok", "settings": settings},
                "/system-settings/history": {"status": "ok", "entries": []},
                "/system-settings/operator-policy": {"status": "ok", "allow_operator_reopen": True},
                "/users": {"status": "ok", "users": [user]},
                "/issues/page": {"status": "ok", "issues": [issue], "has_more": False},
                "/work-orders/page": {"status": "ok", "orders": [order], "has_more": False},
                "/work-orders/archive": {"status": "ok", "orders": [], "archives": []},
                "/issues/stats": {"status": "ok", "unresolved": 0, "by_line": {"utilities": 1}},
                "/work-orders/stats": {"status": "ok", "open_orders": 1, "overdue_open": 0},
                "/feedback/stats": {"status": "ok", "total": 0, "rate": "0%"},
            }.get(path, {"status": "ok", "entries": [], "documents": [], "sessions": []})
            if path.endswith("/retrieve"):
                data = ({"ready": True, "results": [{"title": "MOCK alarm", "page": 12, "text": "MOCK repair step"}]}
                        if role == "operator" else {"ready": False, "empty": True, "results": []})
            if path.endswith("/lookup"):
                data = {"found": True, "code": "3000", "page": 58, "title": "MOCK alarm",
                        "text": "Explanation: MOCK explanation\nRemedy: MOCK check", "metadata": {}}
        route.fulfill(json=data)

    page.route("http://acceptance.local/**", serve)
    try:
        page.goto(f"http://acceptance.local/{role}")
        page.wait_for_function("window.AlarmApp?.getState('companyConfig')?.status === 'ok'")
        if role == "operator":
            page.locator("#issueLine").wait_for(state="visible")
            assert page.locator("#issueLine").is_disabled()
            assert page.locator("#issueLine").input_value() == "utilities"
            assert page.locator("#lookupAlarmButton").is_disabled()
            page.locator("#issueAlarmCode").fill("AIR-LOW")
            page.locator("#lookupAlarmButton").click()
            page.get_by_text("MOCK repair step", exact=False).wait_for()
            page.locator('[data-issue-id="ISS-1"]').click()
            page.get_by_role("button", name="重新開啟", exact=True).click()
            page.locator("#operatorModalResult").get_by_text("請填寫重新開啟原因").wait_for()
            assert not writes
        elif role == "maintenance":
            page.locator("#mtWorkView").select_option("verified")
            page.locator("#maintenanceWorkBoard .wo-card").click()
            assert page.locator("#mtEditRootCause").get_attribute("readonly") is not None
            assert page.locator("#mtEditStatus").is_disabled()
            assert not page.locator("#mtSaveOrder").is_visible()
            assert not page.locator("#mtDeleteOrder").is_visible()
            assert "[操作員補充]" in page.locator("#mtEditNotes").input_value()
        elif role == "supervisor":
            page.locator('[data-supervisor-section-target="responsibility"]').click()
            page.locator("#svBulkPriority").select_option("high")
            page.locator('[data-on-click="bulkUpdateSupervisorOrders"]').click()
            page.locator("#svBulkConfirmModal.show").wait_for()
            page.locator("#svBulkConfirmCancel").click()
            assert not writes
            page.locator('[data-on-click="bulkUpdateSupervisorOrders"]').click()
            page.locator("#svBulkConfirmSubmit").click()
            page.locator("#svResponsibilityResult").get_by_text("批次更新完成：1 張已更新").wait_for()
            assert writes == [("/work-orders/WO-1", {"priority": "high", "version": 1})]
        elif role == "admin":
            page.locator('[data-admin-section-target="settings"]').click()
            page.locator("#adminSessionHoursNote").wait_for(state="visible")
            assert page.locator("#adminSessionHours").is_disabled()
            assert page.locator("#adminSettingsResult").inner_text() == ""
            page.locator('[data-on-click="saveAdminSettings"]').click()
            page.locator("#adminSettingsResult").get_by_text("設定已儲存", exact=False).wait_for()
            assert "session_hours" not in writes[0][1]
        else:
            page.locator('[data-tab="reference"]').click()
            page.locator("#refSearch").fill("__no_match__")
            page.locator("#refNoResults").wait_for(state="visible")
            assert page.locator("#refCount").inner_text() == "顯示 0 / 16 筆"
            page.locator('[data-tab="lookup"]').click()
            page.locator("#searchBtn").click()
            page.locator("#errorBox.show").wait_for()
            assert page.locator("#searchInput").evaluate("node => node === document.activeElement")
            page.locator("#searchInput").fill("TEST-LINE-A-01")
            page.locator("#searchBtn").click()
            page.locator("#resTitle").get_by_text("此手冊尚無可查詢資料").wait_for()
            assert not page.locator("#resultCard .feedback-row").is_visible()
        page.screenshot(path=str(tmp_path / f"{role}-acceptance.png"), full_page=True)
        assert not errors
    finally:
        context.close()
