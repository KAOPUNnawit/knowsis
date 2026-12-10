"""Checks for redact_identifiers.py and, on Windows, ocr_windows.ps1. Run: python tools/test_redaction.py

Every image and OCR line here is drawn or made up; nothing comes from a real scan.
"""
import json, os, shutil, stat, subprocess, sys, tempfile, unittest
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

TOOLS = Path(__file__).resolve().parent
REDACT = TOOLS / "redact_identifiers.py"
OCR = TOOLS / "ocr_windows.ps1"


def tmp(test):
    """A temporary folder removed after the test, read-only files included."""
    d = Path(tempfile.mkdtemp())

    def remove():
        for root, _, files in os.walk(d):
            for f in files:
                os.chmod(os.path.join(root, f), stat.S_IWRITE | stat.S_IREAD)
        shutil.rmtree(d, ignore_errors=True)
    test.addCleanup(remove)
    return d


def run(*args):
    return subprocess.run([sys.executable, str(REDACT), *map(str, args)], capture_output=True, text=True, encoding="utf-8")


def line(text, x, y, h=14):
    words, b, cx = text.split(), [], x
    for w in words:
        ww = round(len(w) * h * 0.6)
        b.append([w, cx, y, ww, h])
        cx += ww + round(h * 0.4)
    return {"t": text, "b": b}


def overlay(p):
    """OCR record of a scan with a made-up PACS overlay in the top-right corner."""
    return {"p": str(p), "w": 800, "h": 600, "a": 0, "s": 1, "lines": [
        line("Test Hospital", 560, 10), line("DOE/JOHN", 560, 30), line("12345/67", 560, 50),
        line("Acc: 1", 560, 70), line("Ex: 4146", 20, 10), line("Brain MRI axial", 300, 560)]}


def picture(p, colour):
    p.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (800, 600), colour).save(p, quality=95)


def near(a, b, tol=12):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


class Scan(unittest.TestCase):
    def setUp(self):
        self.d = tmp(self)

    def scan(self, records):
        ocr = self.d / "ocr.jsonl"
        ocr.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
        r = run("scan", ocr, self.d / "out.json")
        out = json.loads((self.d / "out.json").read_text(encoding="utf-8")) if (self.d / "out.json").exists() else None
        return r, out

    def test_unread_image_stops_scan(self):
        r, _ = self.scan([overlay(self.d / "a.jpg"), {"p": str(self.d / "b.jpg"), "err": "file not found"}])
        self.assertNotEqual(r.returncode, 0, r.stdout)
        self.assertIn("b.jpg", r.stdout + r.stderr)

    def test_overlay_is_flagged(self):
        r, out = self.scan([overlay(self.d / "a.jpg")])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(len(out), 1)
        texts = {x["t"] for x in out[0]["redact"]}
        self.assertTrue({"DOE/JOHN", "12345/67", "Acc: 1", "Ex: 4146", "Test Hospital"} <= texts, texts)
        self.assertNotIn("Brain MRI axial", texts)

    def test_teaching_slide_is_not_flagged(self):
        slide = {"p": str(self.d / "t.jpg"), "w": 800, "h": 600, "a": 0, "s": 1, "lines": [
            line("EMPIRIC ANTIBIOTICS", 40, 20, 30), line("Patient with fever and cough", 40, 80),
            line("COVER MRSA/PSEUDOMONAS", 40, 110), line("Hb 13.0-17.0 g/dL", 40, 140),
            line("Patient education", 40, 170), line("Community and Hospital-acquired pneumonia", 40, 200),
            line("Day 3 May 25 patients improve", 40, 230)]}
        r, out = self.scan([slide])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual([o for o in out if o["redact"]], [], out)

    def test_overlays_with_lowercase_labels(self):
        """Two earlier date rules each lost some of these; every one must stay flagged and covered."""
        cases = {  # made-up patients; each line holds an identifier
            "b": ["Name: Zztest Nobody", "Age: 77Y Sex: F", "Date: 02/02/2098 10:30"],
            "d": ["ZZ Clinic Zztest Nobody 77Y 02/02/2098 MI 1.1 TIs 0.4"],
            "e": ["Zztest Nobody 77 Y Female", "Recorded 02-Feb-2098 10:30"],
            "g": ["Zztest Nobody 99000001", "Date: 02/02/2098"],
            "h": ["Name: Mr. Zztest Nobody Age 77 Y", "Date 02/02/2568 Ward 7B"],
            "r1": ["Name: ZZTEST/NOBODY", "Study date: 02/02/2098"],
            "r2": ["Name: J. ZZTEST", "Exam date: 02/02/2098"],
            "r3": ["Zztest Nobody  ACC 12345", "Date: 02/02/2098"],
            "r4": ["Zztest Nobody  born 02-Feb-2040", "Scan date 02/02/2098 10:30"],
            "r5": ["Pt name ZZTEST/NOBODY", "Recorded 02-Feb-2098 10:30"]}
        for k, texts in cases.items():
            rec = {"p": str(self.d / f"{k}.jpg"), "w": 800, "h": 600, "a": 0, "s": 1,
                   "lines": [line(t, 20, 10 + 20 * i) for i, t in enumerate(texts)] + [line("Brain MRI axial", 300, 560)]}
            r, out = self.scan([rec])
            self.assertEqual({x["t"] for o in out for x in o["redact"]}, set(texts), k)

    def test_dates_still_match(self):
        for d in ["06/03/2006", "6.3.49", "2006 Mar 06"]:
            rec = overlay(self.d / "a.jpg")
            rec["lines"] = [line("Acc: 1", 560, 10), line(d, 560, 30)]
            r, out = self.scan([rec])
            self.assertIn(d, {x["t"] for o in out for x in o["redact"]}, d)


class Apply(unittest.TestCase):
    def setUp(self):
        self.d = tmp(self)

    def flag(self, paths):
        ocr = self.d / "ocr.jsonl"
        ocr.write_text("".join(json.dumps(overlay(p), ensure_ascii=False) + "\n" for p in paths), encoding="utf-8")
        r = run("scan", ocr, self.d / "out.json")
        self.assertEqual(r.returncode, 0, r.stderr)
        return self.d / "out.json"

    def check_pair(self, a, b):
        picture(a, (200, 40, 40)); picture(b, (40, 40, 200))
        orig = {p: p.read_bytes() for p in (a, b)}
        r = run("apply", self.flag([a, b]), self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        for p, colour in ((a, (200, 40, 40)), (b, (40, 40, 200))):
            im = Image.open(p).convert("RGB")
            self.assertTrue(near(im.getpixel((100, 300)), colour), f"{p} lost its own picture: {im.getpixel((100, 300))}")
            self.assertEqual(im.getpixel((580, 37)), (0, 0, 0), f"{p} overlay not covered")
        backups = [f.read_bytes() for f in (self.d / "backup").rglob("*") if f.is_file() and f.suffix == ".jpg"]
        for p in (a, b):
            self.assertIn(orig[p], backups, f"no untouched copy of {p}")

    def test_same_name_in_two_folders(self):
        self.check_pair(self.d / "lecA" / "slides" / "001.jpg", self.d / "lecB" / "slides" / "001.jpg")

    def test_thai_folders(self):
        self.check_pair(self.d / "ปอด" / "001.jpg", self.d / "ตับ" / "001.jpg")

    def test_rerun_is_idempotent(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        out = self.flag([a])
        run("apply", out, self.d / "backup"); first = a.read_bytes()
        r = run("apply", out, self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(a.read_bytes(), first)

    def test_other_backup_folder_is_refused(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        out = self.flag([a])
        run("apply", out, self.d / "backup1"); redacted = a.read_bytes()
        r = run("apply", out, self.d / "backup2")
        self.assertNotEqual(r.returncode, 0, "a second backup folder must be refused")
        self.assertEqual(a.read_bytes(), redacted)
        saved = [f for f in (self.d / "backup2").rglob("*.jpg")] if (self.d / "backup2").exists() else []
        self.assertEqual(saved, [], "the redacted image was saved as an original")


class Sheet(unittest.TestCase):
    def test_sheet_shows_regions_and_names(self):
        d = tmp(self)
        a = d / "ปอด" / "001.jpg"; picture(a, (200, 40, 40))
        ocr = d / "ocr.jsonl"
        ocr.write_text(json.dumps(overlay(a), ensure_ascii=False) + "\n", encoding="utf-8")
        run("scan", ocr, d / "out.json"); run("apply", d / "out.json", d / "backup")
        r = run("sheet", d / "out.json", d / "sheet.jpg")
        self.assertEqual(r.returncode, 0, r.stderr)
        legend = (d / "sheet.txt").read_text(encoding="utf-8")
        self.assertIn(str(a), legend)
        w, h = Image.open(d / "sheet.jpg").size
        self.assertGreater(w, 400, "the sheet shows only thumbnails, no full-size crops of the covered areas")


class Review(unittest.TestCase):
    """Cases from the independent review of the backup and flagging fix."""

    def setUp(self):
        self.d = tmp(self)

    def scan(self, records, name="out.json"):
        ocr = self.d / "ocr.jsonl"
        ocr.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")
        return run("scan", ocr, self.d / name), self.d / name

    def redacted(self, out):
        return {x["t"] for o in json.loads(out.read_text(encoding="utf-8")) for x in o["redact"]}

    def test_capitals_overlay_with_only_name_age_id(self):
        rec = {"p": str(self.d / "a.jpg"), "w": 800, "h": 600, "a": 0, "s": 1, "lines": [
            line("DOE/JOHN", 560, 10), line("45Y M", 560, 30), line("1234567", 560, 50)]}
        r, out = self.scan([rec])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.redacted(out), {"DOE/JOHN", "45Y M", "1234567"})

    def test_name_line_without_colon(self):
        rec = overlay(self.d / "a.jpg")
        rec["lines"].append(line("Patient Name John Tester", 560, 90))
        r, out = self.scan([rec])
        self.assertIn("Patient Name John Tester", self.redacted(out))

    def test_more_overlay_forms(self):
        for form in ["06/03/2549", "06-Mar-2006", "HN1234567", "PATIENT NAME: JOHN TESTER", "Accession 12345",
                     "1234567890123"]:
            rec = overlay(self.d / "a.jpg")
            rec["lines"] = [line("Acc: 1", 560, 10), line(form, 560, 30)]
            r, out = self.scan([rec])
            self.assertIn(form, self.redacted(out), form)

    def test_scan_will_not_overwrite_an_applied_out_json(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        r, out = self.scan([overlay(a)])
        run("apply", out, self.d / "backup")
        r, _ = self.scan([overlay(a)])
        self.assertNotEqual(r.returncode, 0)
        self.assertTrue(all(o.get("backup") for o in json.loads(out.read_text(encoding="utf-8"))))

    def test_rescan_after_apply_keeps_the_first_boxes(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        _, out = self.scan([overlay(a)])
        run("apply", out, self.d / "backup"); first = a.read_bytes()
        rec = overlay(a); rec["lines"] = [line("Acc: 1", 20, 300), line("DOE/JOHN", 20, 320)]
        _, out2 = self.scan([rec], "out2.json")
        r = run("apply", out2, self.d / "backup")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(a.read_bytes(), first)

    def test_apply_that_stops_partway_records_its_backups(self):
        a, b = self.d / "lec" / "001.jpg", self.d / "lec" / "002.jpg"
        picture(a, (200, 40, 40)); picture(b, (40, 40, 200))
        os.chmod(b, stat.S_IREAD)  # saving 002.jpg fails after its backup is made
        _, out = self.scan([overlay(a), overlay(b)])
        r = run("apply", out, self.d / "backup1")
        self.assertNotEqual(r.returncode, 0, "002.jpg is read-only")
        r = run("apply", out, self.d / "backup2")
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse((self.d / "backup2").exists() and any((self.d / "backup2").iterdir()))

    def test_backup_named_the_old_way_is_refused(self):
        a = self.d / "lecA" / "slides" / "001.jpg"; picture(a, (200, 40, 40))
        (self.d / "backup").mkdir(); (self.d / "backup" / "slides_001.jpg").write_bytes(b"old")
        _, out = self.scan([overlay(a)])
        r = run("apply", out, self.d / "backup")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("slides_001.jpg", r.stdout + r.stderr)
        self.assertIn('"backup"', r.stdout + r.stderr)

    def test_second_pass_with_new_files_is_refused(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        _, out = self.scan([overlay(a)])
        run("apply", out, self.d / "backup1"); redacted = a.read_bytes()
        _, out2 = self.scan([overlay(a)], "out2.json")
        r = run("apply", out2, self.d / "backup2")
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(a.read_bytes(), redacted)
        self.assertFalse((self.d / "backup2").exists() and any((self.d / "backup2").iterdir()))

    def test_rotated_photo_is_redacted_upright(self):
        a = self.d / "lec" / "001.jpg"; a.parent.mkdir(parents=True)
        upright = Image.new("RGB", (800, 600), (200, 40, 40))
        exif = Image.Exif(); exif[0x0112] = 6  # stored turned, shown upright
        upright.transpose(Image.Transpose.ROTATE_90).save(a, quality=95, exif=exif)
        _, out = self.scan([overlay(a)])  # OCR reads the image upright
        r = run("apply", out, self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        im = Image.open(a).convert("RGB")
        self.assertEqual(im.size, (800, 600))
        self.assertEqual(im.getpixel((580, 37)), (0, 0, 0))

    def test_formats_without_a_mark_are_refused(self):
        for ext in ("webp", "bmp", "tif"):
            a = self.d / "lec" / f"001.{ext}"; picture(a, (200, 40, 40)); before = a.read_bytes()
            _, out = self.scan([overlay(a)], f"out-{ext}.json")
            r = run("apply", out, self.d / f"backup-{ext}")
            self.assertNotEqual(r.returncode, 0, ext)
            self.assertEqual(a.read_bytes(), before, ext)

    def test_phone_jpeg_with_a_second_image(self):
        a = self.d / "lec" / "001.jpg"; a.parent.mkdir(parents=True)
        Image.new("RGB", (800, 600), (200, 40, 40)).save(a, format="MPO", save_all=True,
                                                           append_images=[Image.new("RGB", (160, 120), "white")])
        self.assertEqual(Image.open(a).format, "MPO")
        _, out = self.scan([overlay(a)])
        r = run("apply", out, self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(Image.open(a).convert("RGB").getpixel((580, 37)), (0, 0, 0))
        _, out2 = self.scan([overlay(a)], "out2.json")
        self.assertNotEqual(run("apply", out2, self.d / "backup2").returncode, 0, "the mark was not kept")

    def test_transparent_png_stays_transparent(self):
        a = self.d / "lec" / "001.png"; a.parent.mkdir(parents=True)
        Image.new("RGBA", (800, 600), (0, 0, 0, 0)).save(a)
        _, out = self.scan([overlay(a)])
        r = run("apply", out, self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        im = Image.open(a).convert("RGBA")
        self.assertEqual(im.getpixel((100, 300))[3], 0, "the background turned opaque")
        self.assertEqual(im.getpixel((580, 37)), (0, 0, 0, 255))

    def test_ocr_noise_does_not_break_the_overlay_block(self):
        rec = overlay(self.d / "a.jpg")
        rec["lines"] = [line("Acc: 1", 560, 10), line("DOE/\u00fcOHN", 560, 30), line("45Y M", 560, 50)]
        _, out = self.scan([rec])
        self.assertIn("DOE/\u00fcOHN", self.redacted(out))

    def test_region_added_by_hand(self):
        a = self.d / "lec" / "001.jpg"; picture(a, (200, 40, 40))
        out = self.d / "out.json"
        out.write_text(json.dumps([{"p": str(a), "w": 800, "h": 600, "markers": [], "redact": [],
                                    "regions": [[100, 100, 200, 200]]}]), encoding="utf-8")
        r = run("apply", out, self.d / "backup")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(Image.open(a).convert("RGB").getpixel((150, 150)), (0, 0, 0))

    def test_long_sheet_continues_on_more_pages(self):
        paths = [self.d / "lec" / f"{k:03}.jpg" for k in range(100)]
        for p in paths:
            picture(p, (200, 40, 40))
        _, out = self.scan([overlay(p) for p in paths])
        run("apply", out, self.d / "backup")
        r = run("sheet", out, self.d / "sheet.jpg")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.d / "sheet-2.jpg").exists())
        self.assertEqual(len((self.d / "sheet.txt").read_text(encoding="utf-8").splitlines()), 100)
        small = self.d / "small.json"
        small.write_text(json.dumps(json.loads(out.read_text(encoding="utf-8"))[:5]), encoding="utf-8")
        run("sheet", small, self.d / "sheet.jpg")
        self.assertFalse((self.d / "sheet-2.jpg").exists(), "a page from the longer sheet was left behind")


@unittest.skipUnless(sys.platform == "win32", "Windows OCR")
class Ocr(unittest.TestCase):
    def test_path_forms_and_list_encodings(self):
        d = tmp(self)
        font = ImageFont.truetype("arial.ttf", 28)
        paths = [d / "plain" / "001.png", d / "ปอด" / "002.png"]
        for p in paths:
            p.parent.mkdir(parents=True, exist_ok=True)
            im = Image.new("RGB", (800, 600), "white")
            ImageDraw.Draw(im).text((40, 40), "Acc: 1  Ex: 4146", fill="black", font=font)
            im.save(p)
        drive = str(paths[0])[0].lower()
        forms = [str(paths[0]).replace("\\", "/"),                       # Git Bash style
                 "/" + drive + str(paths[0])[2:].replace("\\", "/"),      # MSYS /c/... style
                 os.path.relpath(paths[0], d),                            # relative to the working folder
                 str(paths[1])]                                           # Thai folder name
        # mbcs is the ANSI code page, which Windows PowerShell's Set-Content writes; keep the paths it can hold
        for enc in ("utf-8", "utf-8-sig", "utf-16", "mbcs"):
            fs = [f for f in forms if enc != "mbcs" or f.encode("mbcs", "replace").decode("mbcs") == f]
            lst = d / f"list-{enc}.txt"
            lst.write_bytes(("\r\n".join(fs) + "\r\n").encode(enc))
            out = d / f"ocr-{enc}.jsonl"
            r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(OCR),
                                "-ListFile", str(lst), "-OutFile", str(out)], cwd=d, capture_output=True)
            recs = [json.loads(x) for x in out.read_text(encoding="utf-8-sig").splitlines()]
            self.assertEqual(len(recs), len(fs), enc)
            for f, rec in zip(fs, recs):
                self.assertNotIn("err", rec, f"{enc}: {f}: {rec.get('err')}")
                self.assertIn("Acc", " ".join(l["t"] for l in rec["lines"]), f"{enc}: {f}")
            self.assertEqual(r.returncode, 0, enc)

    def test_unreadable_image_exits_with_error(self):
        d = tmp(self)
        lst = d / "list.txt"; lst.write_text(str(d / "missing.png") + "\n", encoding="utf-8")
        r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(OCR),
                            "-ListFile", str(lst), "-OutFile", str(d / "ocr.jsonl")], capture_output=True)
        self.assertEqual(r.returncode, 1)
        self.assertIn("err", json.loads((d / "ocr.jsonl").read_text(encoding="utf-8")))

    def test_rotated_photo_is_read_upright(self):
        d = tmp(self)
        upright = Image.new("RGB", (800, 600), "white")
        ImageDraw.Draw(upright).text((40, 40), "Acc: 1  Ex: 4146", fill="black", font=ImageFont.truetype("arial.ttf", 28))
        exif = Image.Exif(); exif[0x0112] = 6
        upright.transpose(Image.Transpose.ROTATE_90).save(d / "a.jpg", quality=95, exif=exif)
        (d / "list.txt").write_text(str(d / "a.jpg") + "\n", encoding="utf-8")
        for scale in ("1", "3"):
            subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(OCR), "-ListFile",
                            str(d / "list.txt"), "-OutFile", str(d / "ocr.jsonl"), "-Scale", scale], check=True, capture_output=True)
            rec = json.loads((d / "ocr.jsonl").read_text(encoding="utf-8"))
            self.assertIn("Acc", " ".join(l["t"] for l in rec["lines"]), scale)
            self.assertEqual((rec["w"], rec["h"]), (800 * int(scale), 600 * int(scale)))

    def test_missing_list_file_exits_with_error(self):
        d = tmp(self)
        r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(OCR),
                            "-ListFile", str(d / "nope.txt"), "-OutFile", str(d / "ocr.jsonl")], capture_output=True)
        self.assertNotEqual(r.returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=1)
