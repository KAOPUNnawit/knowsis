"""Find and black out burned-in patient identifiers (scanner and PACS overlays) in handout images.

Feed it OCR output with one JSON line per image: {"p": path, "w": width, "h": height, "a": deskew angle,
"s": scale, "lines": [{"t": text, "b": [[word, x, y, w, h], ...]}]}. tools/ocr_windows.ps1 writes this format
with the built-in Windows OCR; run it with -Scale 3 so small overlay text is read.

usage: python redact_identifiers.py scan  <ocr.jsonl> <out.json>   flag images and the overlay blocks to cover
       python redact_identifiers.py apply <out.json> <backup_dir>  black out those blocks; untouched originals go to backup_dir
       python redact_identifiers.py sheet <out.json> <sheet.jpg>   contact sheet of the redacted images, to check by eye

OCR misses Thai script and very small text, and it flags citations and lecturer names too, so look at the
contact sheet and at the corners of every scan yourself. To add or drop a block, edit "regions" in out.json
and run apply again: apply always starts from the backup, so reruns never stack boxes.
"""
import json, os, re, shutil, sys
from PIL import Image, ImageDraw

# Overlay markers typical of scanner/PACS text; two or more in one image flag it.
MARKERS = [r"\bEx\s*:", r"\bSe\s*:", r"\bIm\s*:", r"\bAcc\b", r"\bMag\s*:", r"\bW\s*:\s*\d", r"\bL\s*:\s*\d",
           r"\bkVp?\b", r"\bmAs?\b", r"\bHN\b", r"\bH\.N\.", r"\bDOB\b", r"\bPatient\b", r"\bPID\b", r"\bID\s*:",
           r"Hospital", r"\b\d{2,3}\s?Y\b", r"\b\d{4,7}/\d{2}\b", r"\bSlice\b", r"\bThk\b", r"\bTR\s*:?\s*\d", r"\bTE\s*:?\s*\d",
           r"\b(19|20)\d{2}\s+[A-Z][a-z]{2}\s+\d{1,2}\b", r"\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)?\d{2}\b",
           r"\b\d{1,2}\s+[A-Z][a-z]{2}\s+(19|20)\d{2}\b", r"\b[A-Z]{3,}\s*[/^]\s*[A-Z]{3,}",
           r"\bPersist\b", r"\bPRF\b", r"Fr\s?Rate", r"\bMap\s\d", r"\bDCM\b", r"\bHOS\b", r"\b\d{6,8}\b",
           r"\b[A-Z]\.\s?[A-Z]{4,}\b", r"CHULALONGKORN"]
# Lines that themselves identify a patient or exam.
PHI = [r"\b[A-Z]{3,}\s*[/^,]\s*[A-Z]{2,}", r"\b\d{2,3}\s?Y(rs?)?\b", r"\b\d{2,3}\s?Y\s*[MF]\b", r"\b[MF]\s+\d{4,}",
       r"\b\d{4,7}/\d{2}\b", r"\bHN\b", r"\bH\.N\.", r"\bDOB\b", r"\bBirth\b", r"\bName\b", r"\bPatient\b", r"\bPID\b",
       r"\bID\s*:", r"\bAcc\b", r"\bEx\s*:", r"Hospital",
       r"\b(19|20)\d{2}\s+[A-Z][a-z]{2}\s+\d{1,2}\b", r"\b\d{1,2}[/.-]\d{1,2}[/.-](19|20)?\d{2}\b",
       r"\b\d{1,2}\s+[A-Z][a-z]{2}\s+(19|20)\d{2}\b",
       r"\b[A-Z]\.\s?[A-Z]{4,}\b", r"\b\d{6,8}\b", r"\bHOS\b", r"CHULALONGKORN"]
OVERLAY_ONLY = re.compile(r"^[A-Z0-9 /^:.,()\-+#'\"]+$")  # no lowercase: scanner text, not a teaching label


def box(line, a=0, w=0, h=0):
    """Line box in image pixels. Windows OCR deskews by TextAngle `a` and reports boxes in the
    deskewed frame; rotate their corners back by +a about the image centre."""
    pts = []
    for _, x, y, ww, hh in line["b"]:
        pts += [(x, y), (x + ww, y), (x, y + hh), (x + ww, y + hh)]
    if a:
        import math
        c, s, cx, cy = math.cos(math.radians(a)), math.sin(math.radians(a)), w / 2, h / 2
        pts = [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in pts]
    return [round(min(p[0] for p in pts)), round(min(p[1] for p in pts)), round(max(p[0] for p in pts)), round(max(p[1] for p in pts))]


def scan(ocr_path, out_path):
    out = []
    for raw in open(ocr_path, encoding="utf-8-sig"):
        d = json.loads(raw)
        lines = [l for l in d.get("lines", []) if l.get("b")]
        text = "\n".join(l["t"] for l in lines)
        hits = sorted({m for m in MARKERS if re.search(m, text)})
        if len(hits) < 2:
            continue
        sc = d.get("s") or 1
        lb = [(l["t"], [v / sc for v in box(l, d.get("a") or 0, d.get("w") or 0, d.get("h") or 0)]) for l in lines]
        red = {i for i, (t, b) in enumerate(lb) if any(re.search(p, t) for p in PHI)}
        # grow to neighbouring overlay-style lines (OCR often splits one overlay line in two)
        changed = True
        while changed:
            changed = False
            for i, (t, b) in enumerate(lb):
                if i in red or not OVERLAY_ONLY.match(t.strip()):
                    continue
                h = b[3] - b[1]
                for j in list(red):
                    c = lb[j][1]; hh = max(h, c[3] - c[1])
                    near_v = b[1] < c[3] + 1.6 * hh and c[1] < b[3] + 1.6 * hh
                    near_h = b[0] < c[2] + 3 * hh and c[0] < b[2] + 3 * hh
                    if near_v and near_h:
                        red.add(i); changed = True; break
        # cluster the matched lines into overlay blocks and black out each block whole,
        # since OCR often reads only part of an overlay line
        idx = sorted(red); groups = []
        for i in idx:
            b = lb[i][1]; hb = b[3] - b[1]; hit = None
            for g in groups:
                for j in g:
                    c = lb[j][1]; hh = max(hb, c[3] - c[1])
                    if b[1] < c[3] + 2.5 * hh and c[1] < b[3] + 2.5 * hh and b[0] < c[2] + 4 * hh and c[0] < b[2] + 4 * hh:
                        hit = g; break
                if hit: break
            (hit.append(i) if hit else groups.append([i]))
        regions = []
        W, Hh = (d.get("w") or 10**6) / sc, (d.get("h") or 10**6) / sc
        for g in groups:
            bs = [lb[i][1] for i in g]; lh = sorted(b[3] - b[1] for b in bs)[len(bs) // 2]
            regions.append([max(0, min(b[0] for b in bs) - 1.5 * lh), max(0, min(b[1] for b in bs) - 0.8 * lh),
                            min(W, max(b[2] for b in bs) + 1.5 * lh), min(Hh, max(b[3] for b in bs) + 2.2 * lh)])
        out.append({"p": d["p"], "w": W, "h": Hh, "markers": hits,
                    "redact": [{"t": lb[i][0], "b": lb[i][1]} for i in idx], "regions": regions})
    json.dump(out, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    n = sum(1 for o in out if o["redact"])
    print(f"{len(out)} images flagged, {n} with lines to redact, {len(out) - n} flagged with none")


def apply(scan_path, backup):
    os.makedirs(backup, exist_ok=True)
    for o in json.load(open(scan_path, encoding="utf-8")):
        if not o["redact"]:
            continue
        p = o["p"]
        key = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.relpath(p, os.path.dirname(os.path.dirname(p))))
        bk = os.path.join(backup, key)
        if not os.path.exists(bk):
            shutil.copy2(p, bk)
        im = Image.open(bk).convert("RGB")  # always redact from the original, so reruns are idempotent
        dr = ImageDraw.Draw(im)
        for r in o["regions"]:
            dr.rectangle(r, fill=(0, 0, 0))
        im.save(p, quality=90)
    print("applied")


def sheet(scan_path, out):
    items = [o for o in json.load(open(scan_path, encoding="utf-8")) if o["redact"]]
    W, H, cols = 400, 300, 5
    rows = (len(items) + cols - 1) // cols or 1
    sh = Image.new("RGB", (cols * W, rows * (H + 18)), "white")
    dr = ImageDraw.Draw(sh)
    for k, o in enumerate(items):
        im = Image.open(o["p"]).convert("RGB"); im.thumbnail((W, H))
        x, y = (k % cols) * W, (k // cols) * (H + 18)
        sh.paste(im, (x, y + 18))
        dr.text((x + 2, y + 2), f"{k + 1}. " + os.path.basename(os.path.dirname(o['p']))[:34] + "/" + os.path.basename(o["p"]), fill="black")
    sh.save(out, quality=85)
    print(out, len(items))


if __name__ == "__main__":
    {"scan": scan, "apply": apply, "sheet": sheet}[sys.argv[1]](*sys.argv[2:])
