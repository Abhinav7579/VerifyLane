"""Read one batch of local PDF evidence. Unknown layouts require human review."""
import json
import sys
import pymupdf


def read_document(item):
    with pymupdf.open(item["path"]) as pdf:
        if pdf.needs_pass or len(pdf) != 1:
            return None
        page = pdf[0]
        # Mixed image/text or annotated documents need a visual review.
        if page.get_images() or page.first_annot or page.first_widget:
            return None
        lines = [line.strip() for line in page.get_text().splitlines() if line.strip()]
        if lines and lines[0] == "SYNTHETIC DOCUMENT - DEMO ONLY":
            lines.pop(0)
        if not lines or lines.pop(0).casefold() != item["title"].casefold():
            return None
        fields = {}
        for line in lines:
            label, sep, value = line.partition(":")
            key = "_".join(label.lower().split())
            if not sep or key not in item["allowed"] or key in fields or not value.strip():
                return None
            fields[key] = value.strip()
        if not all(key in fields for key in item["required"]):
            return None
        return fields


results = {}
for item in json.load(sys.stdin):
    try:
        results[item["id"]] = read_document(item)
    except (RuntimeError, ValueError, OSError):
        results[item["id"]] = None
print(json.dumps(results))
