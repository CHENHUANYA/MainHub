"""Limit work-order knowledge to fields intended for shared troubleshooting."""

from __future__ import annotations

import re


def public_retrieval_doc(doc: dict) -> dict:
    meta = doc.get("meta") or {}
    if str(meta.get("source") or "").casefold() != "workorder":
        return doc
    text = str(doc.get("text") or "")
    # Older approved articles included internal notes and personnel details.
    # Notes were the last field and may contain multiple lines.
    text = re.split(r"(?m)^備註\s*:", text, maxsplit=1)[0]
    text = re.sub(r"(?m)^(?:技師|完成時間)\s*:[^\n]*(?:\n|$)", "", text)
    return {**doc, "text": text.rstrip()}
