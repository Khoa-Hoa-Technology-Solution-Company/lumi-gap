import os
"""Fill a SEP490 v2 .docx template: replace the guidance under each heading with real content blocks.

Blocks:
  ("p", text)                         normal paragraph; "**x**" at the start makes a bold lead-in up to the first ". "
  ("bullets", [text, ...])            simple bullet list (uses the "List Paragraph" style with a bullet character)
  ("table", caption, header, rows[, widths_pct])   table cloned from the template's table style, caption above
  ("fig", png_path, caption[, width_cm])          picture centred, caption below
  ("h3", text) / ("h4", text)         extra sub-heading
"""
import copy, re
GEN_HEADS = []
import docx
from docx.shared import Cm, Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from docx.text.paragraph import Paragraph

HEAD_STYLES = {"Heading 1", "Heading 2", "Heading 3", "Heading 4"}

# hyphens inside identifiers (FR-60, WF-01, TC-F01-01, SE-...) must not be line-break points in narrow table cells
_ID_TOKEN = re.compile(r"\b[A-Z]{1,6}(?:-[A-Z]{0,3}\d+[a-z]?)+\b")


from PIL import ImageFont
_FONTS = {}
ZWSP = "\u200b"
PAD_PT = 8.0 + 2.0                    # 80 dxa left + right cell margins, plus a small safety margin


def _font(bold):
    if bold not in _FONTS:
        _FONTS[bold] = ImageFont.truetype("C:/Windows/Fonts/" + ("calibrib.ttf" if bold else "calibri.ttf"), 100)
    return _FONTS[bold]


def _w(s, size, bold=False):
    """Width of s in points at the given font size (Calibri, as in the template theme)."""
    return _font(bold).getlength(s.replace(ZWSP, "")) * size / 100.0


# a break is allowed after _ . / \ : = , ; ) and before a capital that follows a lower-case letter (camelCase)
_SOFT = re.compile(r"(?<=[_./\\:=,;)>])(?=\S)|(?<=[a-z0-9])(?=[A-Z][a-z])|(?<=\S)(?=\()")


def _segments(tok):
    if _ID_TOKEN.fullmatch(tok):
        return [tok]
    return [x for x in _SOFT.split(tok) if x]


def _tokens(cell):
    return [t for t in re.split(r"\s+", str(cell).replace("**", "")) if t]


_DIAGRAM_REPO = r"D:\K9\lumi-gap-docs\docs\diagrams"
_DRAWIO = None


def _with_source(png_path, caption):
    """SEP490 samples end a diagram caption with the diagram source in the repository ('Source: docs/diagrams/...')."""
    global _DRAWIO
    if "Source:" in caption or "source docs/diagrams" in caption:
        return caption
    if _DRAWIO is None:
        _DRAWIO = {}
        for dirpath, _dirs, files in os.walk(_DIAGRAM_REPO):
            for fn in files:
                if fn.endswith(".drawio"):
                    rel = os.path.relpath(os.path.join(dirpath, fn), os.path.dirname(os.path.dirname(_DIAGRAM_REPO)))
                    _DRAWIO[fn[:-7]] = rel.replace(os.sep, "/")
    name = os.path.splitext(os.path.basename(png_path))[0]
    rel = _DRAWIO.get(name)
    return f"{caption.rstrip('.')}. Source: {rel}" if rel else caption


def _fit_widths(header, rows, widths, size, total_pt):
    """Column widths (points). Each column gets at least the width of its widest unbreakable piece:
    a whole word if it is short enough to keep, otherwise the widest part between soft break points."""
    n = len(widths)
    tot = float(sum(widths))
    w = [x * total_pt / tot for x in widths]
    need = []
    for j in range(n):
        m = 0.0
        for i, c in enumerate([header[j]] + [r[j] for r in rows if j < len(r)]):
            bold = i == 0
            for tok in _tokens(c):
                tw = _w(tok, size, bold)
                if len(tok) <= 14 or j == 0 or ("@" in tok and len(tok) <= 40):  # keep e-mail addresses on one line
                    m = max(m, tw)
                else:
                    m = max(m, max(_w(sg, size, bold) for sg in _segments(tok)))
        need.append(min(m + PAD_PT, 0.45 * total_pt))
    if sum(need) > total_pt:            # cannot satisfy all: scale the needs, keep proportions
        k = total_pt / sum(need)
        return [x * k for x in need], False
    for _ in range(6):
        short = [j for j in range(n) if w[j] < need[j] - 0.01]
        if not short:
            break
        extra = sum(need[j] - w[j] for j in short)
        for j in short:
            w[j] = need[j]
        donors = [j for j in range(n) if j not in short and w[j] > need[j]]
        slack = sum(w[j] - need[j] for j in donors)
        if slack <= 0:
            break
        take = min(extra, slack)
        for j in donors:
            w[j] -= take * (w[j] - need[j]) / slack
    return w, True


def _best_fit(header, rows, widths, size, total_pt, floor=7.5):
    """Shrink the table font in 0.5 pt steps until every column holds its widest unbreakable piece."""
    sz = float(size)
    while True:
        w, ok = _fit_widths(header, rows, widths, sz, total_pt)
        if ok or sz <= floor:
            return w, sz
        sz -= 0.5


def _soften(text, col_pt, size, bold):
    """Insert zero-width spaces at soft break points in words too wide for the column,
    so Word wraps them at _ / . or camelCase boundaries instead of cutting letters at random."""
    room = col_pt - PAD_PT

    def fix(m):
        tok = m.group(0)
        if _w(tok.replace("**", ""), size, bold) <= room + 1.5 or _ID_TOKEN.fullmatch(tok):  # 1.5 pt covers dxa rounding
            return tok
        return ZWSP.join(_segments(tok))
    return "\n".join(re.sub(r"\S+", fix, line) for line in str(text).split("\n"))


def _fill_nobreak(run, text):
    """Write text into run; hyphens inside identifiers become Word non-breaking hyphens (w:noBreakHyphen)."""
    r = run._r
    for t in r.findall(qn("w:t")):
        r.remove(t)

    def add_t(s):
        if s:
            t = OxmlElement("w:t")
            t.text = s
            t.set(qn("xml:space"), "preserve")
            r.append(t)
    pos = 0
    for m in _ID_TOKEN.finditer(text):
        add_t(text[pos:m.start()])
        parts = m.group(0).split("-")
        for i, part in enumerate(parts):
            if i:
                r.append(OxmlElement("w:noBreakHyphen"))
            add_t(part)
        pos = m.end()
    add_t(text[pos:])


class Builder:
    def __init__(self, template):
        self.d = docx.Document(template)
        self.body = self.d.element.body
        strip = os.environ.get("LUMI_STRIP_HEADS")
        if strip and os.path.exists(strip):
            import json as _json
            gen = set(_json.load(open(strip, encoding="utf8")))
            for el in list(self.body.iterchildren()):
                if self._is_heading(el) and Paragraph(el, self.d).text.strip() in gen:
                    self.body.remove(el)
        self.n_fig = 0
        self.n_tab = 0
        tbls = self.body.findall(qn("w:tbl"))
        # prototype = a template table that has a header row and a body row (second table: first is Record of Changes)
        self.proto = next((t for t in tbls[1:] if len(t.findall(qn("w:tr"))) >= 2), tbls[0])
        self.roc_tbl = tbls[0]

    # ---------- helpers
    def _is_heading(self, el):
        if el.tag != qn("w:p"):
            return False
        p = Paragraph(el, self.d)
        return p.style is not None and p.style.name in HEAD_STYLES

    def find_heading(self, text):
        for el in self.body.iterchildren():
            if self._is_heading(el) and Paragraph(el, self.d).text.strip() == text:
                return el
        raise KeyError(text)

    def headings(self):
        return [Paragraph(el, self.d).text.strip() for el in self.body.iterchildren() if self._is_heading(el)]

    def _section_elems(self, h):
        out = []
        el = h.getnext()
        while el is not None and not self._is_heading(el) and el.tag != qn("w:sectPr"):
            out.append(el)
            el = el.getnext()
        return out

    def _new_par(self, style=None):
        p = OxmlElement("w:p")
        para = Paragraph(p, self.d)
        if style:
            para.style = self.d.styles[style]
        return p, para

    @staticmethod
    def _add_runs(para, text, size=None, italic=False):
        m = re.match(r"^\*\*(.+?)\*\*(.*)$", text, re.S)
        parts = [(m.group(1), True), (m.group(2), False)] if m else [(text, False)]
        for t, bold in parts:
            if not t:
                continue
            r = para.add_run("")
            if "\n" in t:
                r.text = t
            else:
                _fill_nobreak(r, t)
            r.bold = bold or None
            if italic:
                r.italic = True
            if size:
                r.font.size = Pt(size)

    # ---------- blocks
    def _par(self, text, style=None, align=None, italic=False):
        p, para = self._new_par(style)
        self._add_runs(para, text, italic=italic)
        if align == "center":
            para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        return [p]

    def _bullets(self, items):
        out = []
        for it in items:
            p, para = self._new_par("List Paragraph" if "List Paragraph" in [s.name for s in self.d.styles] else None)
            para.paragraph_format.left_indent = Cm(0.9)
            para.paragraph_format.first_line_indent = Cm(-0.5)
            self._add_runs(para, "•  " + it if not it.startswith("**") else it)
            if it.startswith("**"):
                first = para.runs[0]
                first.text = "•  " + first.text
            out.append(p)
        return out

    def _caption(self, kind, text):
        if kind == "Table":
            self.n_tab += 1
            n = self.n_tab
        else:
            self.n_fig += 1
            n = self.n_fig
        p, para = self._new_par()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.keep_with_next = kind == "Table"
        r = para.add_run(f"{kind} {n}. ")
        r.bold = True
        r.italic = True
        r2 = para.add_run(text)
        r2.italic = True
        return p

    def _set_cell_text(self, tc, text, bold=None, size=None):
        ps = tc.findall(qn("w:p"))
        for extra in ps[1:]:
            tc.remove(extra)
        p = ps[0]
        rpr = None
        for r in p.findall(qn("w:r")):
            if rpr is None and r.find(qn("w:rPr")) is not None:
                rpr = copy.deepcopy(r.find(qn("w:rPr")))
            p.remove(r)
        lines = str(text).split("\n")
        for i, line in enumerate(lines):
            if i:
                np_ = copy.deepcopy(p)
                for r in np_.findall(qn("w:r")):
                    np_.remove(r)
                tc.append(np_)
                target = np_
            else:
                target = p
            para = Paragraph(target, self.d)
            m = re.match(r"^\*\*(.+?)\*\*(.*)$", line, re.S)
            segs = [(m.group(1), True), (m.group(2), False)] if m else [(line, bold)]
            for seg, b in segs:
                if not seg:
                    continue
                run = para.add_run("")
                _fill_nobreak(run, seg)
                if rpr is not None:
                    run._r.insert(0, copy.deepcopy(rpr))
                if b is not None:
                    run.bold = b
                if size:
                    run.font.size = Pt(size)
                rpr_el = run._r.get_or_add_rPr()
                rf = rpr_el.find(qn("w:rFonts"))
                if rf is None:
                    rf = OxmlElement("w:rFonts")
                    rpr_el.insert(0, rf)
                for a in ("w:ascii", "w:hAnsi"):
                    if rf.get(qn(a)) is not None:
                        del rf.attrib[qn(a)]
                rf.set(qn("w:asciiTheme"), "minorHAnsi")
                rf.set(qn("w:hAnsiTheme"), "minorHAnsi")

    def _table(self, header, rows, widths=None, proto=None, size=None):
        src = proto if proto is not None else self.proto
        t = copy.deepcopy(src)
        trs = t.findall(qn("w:tr"))
        h_tr = trs[0]
        b_tr = trs[1] if len(trs) > 1 else copy.deepcopy(trs[0])
        if len(trs) == 1:
            for shd in b_tr.iter(qn("w:shd")):
                shd.getparent().remove(shd)
            th = b_tr.find(qn("w:trPr"))
            if th is not None:
                b_tr.remove(th)
        for tr in trs:
            t.remove(tr)
        total = int(t.find(qn("w:tblPr")).find(qn("w:tblW")).get(qn("w:w")) or 8804)
        if total < 1000:
            total = 8804
        n = len(header)
        if widths is None:
            widths = [100 / n] * n
        widths, size = _best_fit(header, rows, widths, size or 10, total / 20.0)
        tblpr = t.find(qn("w:tblPr"))
        mar = tblpr.find(qn("w:tblCellMar"))
        if mar is None:
            mar = OxmlElement("w:tblCellMar")
            tblpr.append(mar)
        for side in ("left", "right"):
            e = mar.find(qn("w:" + side))
            if e is None:
                e = OxmlElement("w:" + side)
                mar.append(e)
            e.set(qn("w:w"), "80")
            e.set(qn("w:type"), "dxa")
        ws = [int(total * w / sum(widths)) for w in widths]
        grid = t.find(qn("w:tblGrid"))
        for g in list(grid):
            grid.remove(g)
        for w in ws:
            g = OxmlElement("w:gridCol")
            g.set(qn("w:w"), str(w))
            grid.append(g)

        def build(tr_proto, values, bold):
            tr = copy.deepcopy(tr_proto)
            tcs = tr.findall(qn("w:tc"))
            cell_proto = tcs[0]
            for tc in tcs:
                tr.remove(tc)
            for w, v in zip(ws, values):
                tc = copy.deepcopy(cell_proto)
                tcpr = tc.find(qn("w:tcPr"))
                if tcpr is not None:
                    for tag in ("w:gridSpan", "w:vMerge", "w:hMerge"):
                        e = tcpr.find(qn(tag))
                        if e is not None:
                            tcpr.remove(e)
                    tw = tcpr.find(qn("w:tcW"))
                    if tw is not None:
                        tw.set(qn("w:w"), str(w))
                        tw.set(qn("w:type"), "dxa")
                self._set_cell_text(tc, _soften(v, w / 20.0, size, bool(bold)), bold, size)
                tr.append(tc)
            return tr

        t.append(build(h_tr, header, True))
        for row in rows:
            row = list(row) + [""] * (n - len(row))
            t.append(build(b_tr, row, None))
        return t

    def _fig(self, png, caption, width_cm=16):
        p, para = self._new_par()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.keep_with_next = True
        para.add_run().add_picture(png, width=Cm(width_cm))
        return [p, self._caption("Figure", caption)]

    def render(self, blocks, local_proto=None):
        out = []
        for b in blocks:
            k = b[0]
            if k == "p":
                out += self._par(b[1])
            elif k == "note":
                out += self._par(b[1], italic=True)
            elif k == "bullets":
                out += self._bullets(b[1])
            elif k == "table":
                cap, header, rows = b[1], b[2], b[3]
                widths = b[4] if len(b) > 4 else None
                size = b[5] if len(b) > 5 else 10
                if cap:
                    out.append(self._caption("Table", cap))
                out.append(self._table(header, rows, widths, local_proto, size))
                out += self._par("")
            elif k == "fig":
                out += self._fig(b[1], _with_source(b[1], b[2]), b[3] if len(b) > 3 else 16)
            elif k in ("h2", "h3", "h4"):
                out += self._par(b[1], style={"h2": "Heading 2", "h3": "Heading 3", "h4": "Heading 4"}[k])
                GEN_HEADS.append(b[1])
            else:
                raise ValueError(k)
        return out

    def fill(self, heading, blocks):
        h = self.find_heading(heading)
        old = self._section_elems(h)
        local = next((e for e in old if e.tag == qn("w:tbl") and len(e.findall(qn("w:tr"))) >= 2), None)
        new = self.render(blocks, local)
        for e in old:
            self.body.remove(e)
        anchor = h
        for e in new:
            anchor.addnext(e)
            anchor = e

    def cover(self, campus_line):
        for el in self.body.iterchildren():
            if el.tag == qn("w:p"):
                p = Paragraph(el, self.d)
                if "<Campus>" in p.text:
                    for r in p.runs[1:]:
                        r.text = ""
                    p.runs[0].text = campus_line
                    return
        if os.environ.get("LUMI_TPL_FROM_OUTPUT"):
            return  # the template is an earlier output whose cover is already filled
        raise KeyError("campus line")

    def rename_heading(self, old, new):
        try:
            h = self.find_heading(old)
        except KeyError:
            if os.environ.get("LUMI_TPL_FROM_OUTPUT"):
                self.find_heading(new)  # already renamed in the earlier output; must exist
                return
            raise
        p = Paragraph(h, self.d)
        for r in p.runs[1:]:
            r.text = ""
        p.runs[0].text = new

    def append_after(self, heading, blocks):
        """Insert blocks at the end of the section that starts at `heading` (before the next heading)."""
        h = self.find_heading(heading)
        elems = self._section_elems(h)
        anchor = elems[-1] if elems else h
        for e in self.render(blocks):
            anchor.addnext(e)
            anchor = e

    def fill_in(self, chapter, heading, blocks):
        """Like fill(), but finds `heading` only after the heading `chapter` (headings repeat across chapters in R7)."""
        ch = self.find_heading(chapter)
        el = ch.getnext()
        while el is not None:
            if self._is_heading(el) and Paragraph(el, self.d).text.strip() == heading:
                break
            el = el.getnext()
        if el is None:
            raise KeyError(f"{chapter} / {heading}")
        old = self._section_elems(el)
        local = next((e for e in old if e.tag == qn("w:tbl") and len(e.findall(qn("w:tr"))) >= 2), None)
        new = self.render(blocks, local)
        for e in old:
            self.body.remove(e)
        anchor = el
        for e in new:
            anchor.addnext(e)
            anchor = e

    def set_title(self, old, new):
        for el in self.body.iterchildren():
            if el.tag == qn("w:p"):
                p = Paragraph(el, self.d)
                if p.text.strip() == old:
                    for r in p.runs[1:]:
                        r.text = ""
                    p.runs[0].text = new
                    return
        raise KeyError(old)

    def record_of_changes(self, rows):
        t = self.roc_tbl
        trs = t.findall(qn("w:tr"))
        body_rows = trs[1:]
        for i, tr in enumerate(body_rows):
            if rows and i >= len(rows):  # drop the template's unused blank rows
                t.remove(tr)
                continue
            tcs = tr.findall(qn("w:tc"))
            vals = rows[i] if i < len(rows) else [""] * 4
            if len(tcs) < 4:  # template body rows are merged into one cell: rebuild from header cells
                new_tr = copy.deepcopy(trs[0])
                trpr = new_tr.find(qn("w:trPr"))
                if trpr is not None:
                    new_tr.remove(trpr)
                for shd in new_tr.iter(qn("w:shd")):
                    shd.getparent().remove(shd)
                t.replace(tr, new_tr)
                tr = new_tr
                tcs = tr.findall(qn("w:tc"))
            for tc, v in zip(tcs, vals):
                self._set_cell_text(tc, v, False)
        for extra in rows[len(body_rows):]:
            new_tr = copy.deepcopy(t.findall(qn("w:tr"))[-1])
            for tc, v in zip(new_tr.findall(qn("w:tc")), extra):
                self._set_cell_text(tc, v, False)
            t.append(new_tr)
        grid = t.find(qn("w:tblGrid"))
        cols = grid.findall(qn("w:gridCol"))
        total = sum(int(g.get(qn("w:w"))) for g in cols)
        header = ["Date", "A* M, D", "In charge", "Description"]
        ws, _ = _fit_widths(header, [list(r) for r in rows], [int(g.get(qn("w:w"))) for g in cols], 11, total / 20.0)
        ws = [int(w * 20) for w in ws]
        for g, w in zip(cols, ws):
            g.set(qn("w:w"), str(w))
        for tr in t.findall(qn("w:tr")):
            for tc, w in zip(tr.findall(qn("w:tc")), ws):
                tw = tc.find(qn("w:tcPr")).find(qn("w:tcW")) if tc.find(qn("w:tcPr")) is not None else None
                if tw is not None:
                    tw.set(qn("w:w"), str(w))
                    tw.set(qn("w:type"), "dxa")

    def check_clean(self):
        bad = []
        for el in self.body.iter(qn("w:p")):
            txt = "".join(t.text or "" for t in el.iter(qn("w:t")))
            if "<<Sample" in txt or (txt.strip().startswith("[") and txt.strip().endswith("]") and len(txt) > 40):
                bad.append(txt[:80])
            for c in el.iter(qn("w:color")):
                if c.get(qn("w:val")) == "0000FF" and txt.strip():
                    bad.append("BLUE: " + txt[:80])
                    break
        return bad

    def save(self, path):
        rec = os.environ.get("LUMI_GEN_OUT")
        if rec:
            import json as _json
            old = _json.load(open(rec, encoding="utf8")) if os.path.exists(rec) else []
            _json.dump(sorted(set(old) | set(GEN_HEADS)), open(rec, "w", encoding="utf8"), indent=0)
        self.d.save(path)
