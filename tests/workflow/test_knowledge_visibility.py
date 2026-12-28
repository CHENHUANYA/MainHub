from services.knowledge_visibility import public_retrieval_doc


def test_legacy_work_order_retrieval_hides_internal_notes_and_personnel():
    doc = {
        "meta": {"source": "workorder", "title": "Work order ABC"},
        "text": "[維修工單]\n根本原因: Sensor fault\n實際維修動作: Checked wiring\n處理結果: Signal restored\n技師: maintenance01\n完成時間: 2026-10-06\n備註: private\nsecond private line",
    }
    public = public_retrieval_doc(doc)
    assert public["text"].endswith("處理結果: Signal restored")
    assert "private" not in public["text"]
    assert "maintenance01" not in public["text"]
    assert doc["text"].endswith("second private line")


def test_manual_retrieval_keeps_its_original_text():
    doc = {"meta": {"source": "manual"}, "text": "備註: manual instructions"}
    assert public_retrieval_doc(doc) is doc
