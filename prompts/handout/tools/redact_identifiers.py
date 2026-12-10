"""Find and black out burned-in patient identifiers (scanner and PACS overlays) in handout images.

Feed it OCR output with one JSON line per image: {"p": path, "w": width, "h": height, "a": deskew angle,
"s": scale, "lines": [{"t": text, "b": [[word, x, y, w, h], ...]}]}. tools/ocr_windows.ps1 writes this format
with the built-in Windows OCR; run it with -Scale 3 so small overlay text is read.

usage: python redact_identifiers.py scan  <ocr.jsonl> <out.json>   flag images and the overlay blocks to cover
       python redact_identifiers.py apply <out.json> <backup_dir>  black out those blocks; untouched originals go to backup_dir
       python redact_identifiers.py sheet <out.json> <sheet.jpg>   contact sheet of the redacted images, to check by eye

scan stops with an error, and writes nothing, when the OCR output has an image it could not read.
apply records each image's backup in out.json and always redacts from that backup, so reruns never stack boxes.
It marks every image it saves as redacted, refuses to back up a marked image as an original, and turns
EXIF-rotated photos upright, as viewers show them. It takes JPEG and PNG only, since other formats cannot
carry the mark.
Keep one out.json and one backup folder per set of images: apply refuses another folder, and an image that an
earlier out.json already redacted, since the images in place are no longer originals. scan will not overwrite
an out.json that records backups. sheet also writes <sheet>.txt, listing each numbered image's full path, and
continues on <sheet>-2.jpg and so on when the images do not fit on one.

The OCR output, out.json, the sheet and its legend hold the identifier text and full local paths: keep them,
and the backup folder, outside the handout's slides folder and any repository that gets published.

OCR misses Thai script and very small text, and it flags citations and lecturer names too, so look at the
contact sheet and at the corners of every scan yourself. OCR also reads a name's ^ as A, so DOE^JOHN may
show as DOEAJOHN, and it misreads some fonts, such as Consolas zeros as "e". To add or drop a block, edit "regions" in out.json and run apply again.
"""
import hashlib, json, os, re, shutil, sys
from PIL import Image, ImageDraw, ImageFont, ImageOps, PngImagePlugin

MONTH = "(?:" + "|".join(m + "|" + m.upper() for m in "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()) + ")"
DATE = [rf"\b(19|20|25)\d{{2}}[\s-]+{MONTH}[\s-]+\d{{1,2}}\b",
        r"(?<!\w)(?<!\d\.)\d{1,2}([/.-])\d{1,2}\1(19|20|25)?\d{2}(?!\w|\.\d)",  # same separator twice: not "13.0-17.0"
        rf"\b\d{{1,2}}[\s-]+{MONTH}[\s-]+(19|20|25)\d{{2}}\b"]  # 25xx: Buddhist-era years
HOSPITAL = r"[A-Za-z']{3,}\s+(Hospital|HOSPITAL)(?![\w-])|CHULALONGKORN"  # a named hospital, not "Hospital-acquired"
HN = r"\bHN(\b|\d)"
AGE = r"\b\d{2,3}\s?Y\b"
ID = r"\b\d{6,13}\b"
# Overlay markers typical of scanner/PACS text. Weak ones also turn up in teaching text, so an image is
# flagged by two markers of which at least one is strong. A weak marker on an all-caps line counts as strong,
# since scanner overlays print names, ages, IDs and dates in capitals or on lines of their own. A date also
# counts as strong when the image has an age or an ID number: a date alone is often a slide's revision date.
STRONG = [r"\bEx\s*:", r"\bSe\s*:", r"\bIm\s*:", r"\bAcc\b", r"\bAccession\b", r"\bMag\s*:", r"\bW\s*:\s*\d",
          r"\bL\s*:\s*\d", r"\bkVp?\b", r"\bmAs?\b", HN, r"\bH\.N\.", r"\bDOB\b", r"(?i:\bPatient\b[^:\n]{0,12}:)",
          r"\bPID\b", r"\bID\s*:", HOSPITAL, r"\b\d{4,7}/\d{2}\b", r"\bSlice\b", r"\bThk\b", r"\bTR\s*:?\s*\d",
          r"\bTE\s*:?\s*\d", r"\bPersist\b", r"\bPRF\b", r"Fr\s?Rate", r"\bMap\s\d", r"\bDCM\b", r"\bHOS\b"]
WEAK = [AGE, r"\b[A-Z]{3,}\s*[/^]\s*[A-Z]{3,}", ID, r"\b[A-Z]\.\s?[A-Z]{4,}\b", r"\bACC\b", *DATE]
# Lines that themselves identify a patient or exam. Only flagged images are searched, so these can be loose.
PHI = [r"\b[A-Z]{3,}\s*[/^,]\s*[A-Z]{2,}", r"\b\d{2,3}\s?Y(rs?)?\b", r"\b\d{2,3}\s?Y\s*[MF]\b", r"\b[MF]\s+\d{4,}",
       r"\b\d{4,7}/\d{2}\b", HN, r"\bH\.N\.", r"\bDOB\b", r"(?i:\bBirth\b)", r"(?i:\bName\b)", r"(?i:\bPatient\b)",
       r"\bPID\b", r"\bID\s*:", r"(?i:\bAcc\b|\bAccession\b)", r"\bEx\s*:", HOSPITAL, *DATE,
       r"\b[A-Z]\.\s?[A-Z]{4,}\b", ID, r"\bHOS\b"]
MARK = "redacted by redact_identifiers.py"  # written into every image apply saves


def overlay_style(t):
    """Scanner text is in capitals; OCR noise such as ü or • must not make a line look like teaching text."""
    return not re.search(r"[a-z]{2}", t)
FONTS = ["tahoma.ttf", "LeelawUI.ttf", "leelawad.ttf", "Thonburi.ttc", "NotoSansThai-Regular.ttf", "DejaVuSans.ttf"]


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
    records = [json.loads(raw) for raw in open(ocr_path, encoding="utf-8-sig") if raw.strip()]
    unread = [d for d in records if "lines" not in d]
    if unread:
        for d in unread:
            print(f"could not read {d.get('p')}: {d.get('err', 'no OCR lines')}", file=sys.stderr)
        sys.exit(f"{len(unread)} of {len(records)} images were not read; fix them and run the OCR again. Nothing written.")
    if os.path.exists(out_path) and any(o.get("backup") for o in json.load(open(out_path, encoding="utf-8"))):
        sys.exit(f"{out_path} records redactions already applied; scan into a new file. Nothing written.")
    out = []
    for d in records:
        lines = [l for l in d["lines"] if l.get("b")]
        text = "\n".join(l["t"] for l in lines)
        overlay = "\n".join(l["t"] for l in lines if overlay_style(l["t"]))
        strong = {m for m in STRONG if re.search(m, text)} | {m for m in WEAK if re.search(m, overlay)}
        if re.search(AGE, text) or re.search(ID, text):
            strong |= {m for m in DATE if re.search(m, text)}
        strong = sorted(strong)
        weak = sorted({m for m in WEAK if re.search(m, text)} - set(strong))
        if not strong or len(strong) + len(weak) < 2:
            continue
        hits = strong + weak
        sc = d.get("s") or 1
        lb = [(l["t"], [v / sc for v in box(l, d.get("a") or 0, d.get("w") or 0, d.get("h") or 0)]) for l in lines]
        red = {i for i, (t, b) in enumerate(lb) if any(re.search(p, t) for p in PHI)}
        # grow to neighbouring overlay-style lines (OCR often splits one overlay line in two)
        changed = True
        while changed:
            changed = False
            for i, (t, b) in enumerate(lb):
                if i in red or not overlay_style(t):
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
    print(f"{len(records)} images read, {len(out)} flagged, {n} with lines to redact, {len(out) - n} flagged with none")


def backup_path(folder, p):
    """One backup per image path: a hash of the full path keeps 001.jpg in two folders apart."""
    full = os.path.abspath(p)
    return os.path.join(folder, hashlib.sha1(os.path.normcase(full).encode("utf-8")).hexdigest()[:12] + "-" + os.path.basename(full))


def legacy_backup(folder, p):
    """Where versions before the full-path hash kept this image's backup."""
    return os.path.join(folder, re.sub(r"[^A-Za-z0-9._-]", "_", os.path.relpath(p, os.path.dirname(os.path.dirname(p)))))


def image_format(p):
    with Image.open(p) as im:
        return im.format


def is_redacted(p):
    with Image.open(p) as im:
        c = im.info.get("comment", b"")
        return MARK in (c.decode("latin-1") if isinstance(c, bytes) else str(c)) or im.info.get("redacted") == MARK


def apply(scan_path, backup):
    backup = os.path.abspath(backup)
    items = json.load(open(scan_path, encoding="utf-8"))
    todo = [o for o in items if o["regions"] or o.get("backup")]
    for o in todo:  # check every image before changing any
        bk = o.get("backup")
        if not os.path.exists(o["p"]):
            sys.exit(f"{o['p']} does not exist. Nothing changed.")
        if image_format(o["p"]) not in ("JPEG", "MPO", "PNG"):  # MPO: phone JPEGs with a second image
            sys.exit(f"{o['p']} is {image_format(o['p'])}; only JPEG and PNG can carry the redacted mark. "
                     "Convert it to PNG or JPEG first. Nothing changed.")
        if bk and os.path.normcase(os.path.dirname(bk)) != os.path.normcase(backup):
            sys.exit(f"{o['p']} was redacted from {bk}; run apply with {os.path.dirname(bk)}. Nothing changed.")
        if bk and not os.path.exists(bk):
            sys.exit(f"the backup of {o['p']} is missing: {bk}. Nothing changed.")
        if not bk and os.path.exists(backup_path(backup, o["p"])):
            sys.exit(f"{o['p']} was already redacted by an earlier out.json; edit that file's regions instead. Nothing changed.")
        if not bk and is_redacted(o["p"]):
            sys.exit(f"{o['p']} is already redacted, so it cannot be backed up as an original. Nothing changed.")
        if not bk and os.path.exists(legacy_backup(backup, o["p"])):
            sys.exit(f"{backup} holds a backup named the old way, {os.path.basename(legacy_backup(backup, o['p']))}, which "
                     f"may belong to another folder's image. Check it, rename it to {os.path.basename(backup_path(backup, o['p']))} "
                     f"if it is this image's original, set \"backup\" to its full path on this image's entry in {scan_path}, "
                     "and run apply again. Nothing changed.")
    os.makedirs(backup, exist_ok=True)
    try:
        for o in todo:
            bk = o.get("backup") or backup_path(backup, o["p"])
            if not os.path.exists(bk):
                shutil.copy2(o["p"], bk)
            o["backup"] = bk
            # always redact from the original, so reruns are idempotent; turn it upright as viewers show it
            im = ImageOps.exif_transpose(Image.open(bk))
            alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
            im = im.convert("RGBA" if alpha else "RGB")  # keep a transparent background transparent
            dr = ImageDraw.Draw(im)
            for r in o["regions"]:
                dr.rectangle(r, fill=(0, 0, 0, 255) if alpha else (0, 0, 0))
            png = PngImagePlugin.PngInfo(); png.add_text("redacted", MARK)
            im.save(o["p"], quality=90, comment=MARK, pnginfo=png)
    finally:  # record every backup made, even when a later image fails
        json.dump(items, open(scan_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"applied to {len(todo)} images; originals in {backup}")


def font(size):
    for f in FONTS:
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default()


def sheet(scan_path, out):
    """One row per redacted image: a thumbnail, then each covered block at full size with a margin
    around it, so overlay text left outside a box shows."""
    items = [o for o in json.load(open(scan_path, encoding="utf-8")) if o["regions"]]
    f, gap, top, page_h = font(14), 8, 22, 30000  # JPEG stops at 65,535 px, so long sheets go on further pages
    rows = []
    for k, o in enumerate(items, 1):
        im = Image.open(o["p"]).convert("RGB")
        tiles = [im.copy()]; tiles[0].thumbnail((400, 300))
        for x0, y0, x1, y1 in o["regions"]:
            m = max(16, 0.5 * (y1 - y0))
            c = im.crop((max(0, x0 - m), max(0, y0 - m), min(im.width, x1 + m), min(im.height, y1 + m)))
            c.thumbnail((600, 300))
            tiles.append(c)
        rows.append((f"{k}. {os.path.basename(os.path.dirname(o['p']))}/{os.path.basename(o['p'])}", tiles))
    pages, page, h = [], [], 0
    for r in rows:
        rh = top + max(t.height for t in r[1]) + gap
        if page and h + rh > page_h:
            pages.append(page); page, h = [], 0
        page.append(r); h += rh
    pages.append(page)
    stem, ext = os.path.splitext(out); names = []
    for n, pg in enumerate(pages, 1):
        W = max([sum(t.width for t in ts) + gap * len(ts) for _, ts in pg] + [400])
        H = sum(top + max(t.height for t in ts) + gap for _, ts in pg) or 1
        sh = Image.new("RGB", (W, H), "white"); dr = ImageDraw.Draw(sh); y = 0
        for label, ts in pg:
            dr.text((2, y + 2), label, fill="black", font=f)
            x = 0
            for t in ts:
                sh.paste(t, (x, y + top)); dr.rectangle([x, y + top, x + t.width - 1, y + top + t.height - 1], outline=(255, 0, 0))
                x += t.width + gap
            y += top + max(t.height for t in ts) + gap
        names.append(out if n == 1 else f"{stem}-{n}{ext}")
        sh.save(names[-1], quality=90)
    n = len(pages) + 1
    while os.path.exists(f"{stem}-{n}{ext}"):  # pages left from an earlier, longer sheet
        os.remove(f"{stem}-{n}{ext}"); n += 1
    legend = stem + ".txt"
    with open(legend, "w", encoding="utf-8") as fh:
        fh.writelines(f"{k}\t{o['p']}\n" for k, o in enumerate(items, 1))
    print(*names, legend, len(items))


if __name__ == "__main__":
    {"scan": scan, "apply": apply, "sheet": sheet}[sys.argv[1]](*sys.argv[2:])
