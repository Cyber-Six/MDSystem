"""One-sheet and training layouts for the handbook's A4 print run."""
from html import escape
import re

from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph


def print_kit(root, stamp, publication, label, box, picture, palette, page_size):
    ink, gold, teal, text = palette
    w, h = page_size
    margin = 36
    width = w - 2*margin

    def paragraph(raw, size, available, bold=False, color=text):
        value = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", raw)
        value = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(value))
        value = re.sub(r"- \[ \] ", "[ ]  ", value)
        if len(re.findall(r"_{5,}", raw)) > 1:
            value = re.sub(r"_{17,}", "_" * 16, value)
        value = re.sub(r"\x60([^\x60]+)\x60", rf'<font name="Courier-Bold" size="{size*.88}" color="{ink}">\1</font>', value)
        p = Paragraph(value, ParagraphStyle("sheet", fontName="Helvetica-Bold" if bold else "Helvetica",
                                          fontSize=size, leading=size*1.24, textColor=HexColor(color)))
        p.wrap(available, h)
        return p

    def table(lines, size):
        cells = [[x.strip() for x in line.strip("|").split("|")] for line in lines if "---" not in line]
        n = len(cells[0])
        widths = {2: (.32, .68), 3: (.16, .50, .34), 5: (.08, .56, .08, .08, .20)}[n]
        result = []
        for i, row in enumerate(cells):
            if len(row) != n:
                raise ValueError(row)
            cols = [(paragraph(value, size-.4, width*ratio-10, not i or not j,
                               "#FFFFFF" if not i else ink if not j else text), width*ratio)
                    for j, (value, ratio) in enumerate(zip(row, widths))]
            height = max(p.height for p, _ in cols) + (12 if i and n == 5 else 7)
            result.append((cols, height, i))
        return result

    def layout(body, size, c=None):
        y = h-112
        for index, section in enumerate(re.split(r"(?m)^## ", body)):
            if not section.strip():
                continue
            title, _, content = section.partition("\n")
            if not index:
                title, content = "", section
            image = re.search(r"!\[.*?\]\((.+?)\)", content)
            image_width = 176 if image else 0
            left = margin+image_width
            available = width-image_width
            top = y
            if title:
                if c:
                    box(c, left, y-14, 4, 13, gold)
                    label(c, left+11, y-12, title, size+2, ink, True)
                y -= 21
            lines = [s.strip() for s in content.splitlines() if s.strip() and not s.startswith("![")]
            while lines:
                if lines[0].startswith("|"):
                    rows = []
                    while lines and lines[0].startswith("|"):
                        rows.append(lines.pop(0))
                    for cols, height, index in table(rows, size):
                        x = margin
                        if c:
                            box(c, x, y-height, width, height, teal if not index else "#ECF5F3" if index % 2 else "#F7FAFA")
                            for j, (para, cw) in enumerate(cols):
                                if len(cols) == 5 and index and j in (2, 3):
                                    c.setStrokeColor(HexColor(teal))
                                    c.rect(x+cw/2-5, y-height/2-5, 10, 10)
                                elif len(cols) != 5 or not index or j != 4:
                                    para.drawOn(c, x+5, y-para.height-3.5)
                                if j:
                                    box(c, x, y-height, .5, height, "#C4DAD6")
                                x += cw
                        y -= height
                    y -= 4
                    continue
                line = lines.pop(0)
                form = "_____" in line
                sign = line.startswith("**") and form
                if sign:
                    if c:
                        label(c, margin, y-13, line.split("**")[1], 11, ink, True)
                        for x, length, caption in [(202, 112, "Printed name"), (328, 132, "Signature"), (474, 85, "Date")]:
                            box(c, x, y-16, length, .7, teal)
                            label(c, x, y-28, caption, 8, teal)
                    y -= 48
                    continue
                if form:
                    y -= 7
                check = line.startswith("- [ ] ")
                marker = re.match(r"^(\d+)\. ", line)
                indent = 16 if check or marker else 0
                value = line[6:] if check else line[marker.end():] if marker else line.removeprefix("- ")
                para = paragraph(value, size-.5 if form else size, available-indent)
                if c:
                    if check:
                        c.setStrokeColor(HexColor(teal))
                        c.rect(left+1, y-size, 8, 8)
                    elif marker:
                        label(c, left+1, y-size, marker[1], size, teal, True)
                    para.drawOn(c, left+indent, y-para.height)
                y -= para.height + (6 if form or check else 3)
            if image:
                y = min(y, top-97)
                if c:
                    picture(c, path.parent/image[1], margin, top-2, image_width-14, top-y-6)
            if c and image:
                box(c, margin, y-3, width, .6, "#B1C8C4")
            y -= 10
        return y

    paths = sorted((root/"quick-reference").glob("*.md"))
    paths += [root/"turnover"/(name+".md") for name in (
        "go-live-and-cutover-checklist", "privacy-and-credential-reset", "official-turnover-certificate")]
    paths.append(root/"training/training-and-uat-plan.md")
    for path in paths:
        pages = path.read_text(encoding="utf8").strip().split("\n---\n")
        c = publication(path.with_suffix(".pdf"), pages[0].splitlines()[0][2:])
        for page, raw in enumerate(pages, 1):
            heading, subtitle, body = raw.strip().split("\n", 2)
            heading = heading[2:]
            c.bookmarkPage(str(page))
            c.addOutlineEntry(heading, str(page))
            box(c, 0, h-94, w, 94, ink)
            box(c, 0, h-94, 9, 94, gold)
            label(c, margin, h-24, "MDSystem     /     T.I.P. MEDICAL-DENTAL SERVICES", 9, gold, True)
            label(c, margin, h-56, heading, min(25, width/c.stringWidth(heading, "Helvetica-Bold", 1)), "#FFFFFF", True)
            label(c, margin, h-78, subtitle, 10, "#FFFFFF")
            for step in range(46, 35, -1):
                if layout(body, step/4) >= 40:
                    break
            else:
                raise ValueError(f"Shorten {heading}, available bottom {layout(body, 9)}")
            bottom = layout(body, step/4, c)
            print(path.stem, page, "pt", step/4, "bottom", round(bottom))
            box(c, margin, 39, width, .7, "#B1C8C4")
            box(c, margin, 38, 54, 3, gold)
            label(c, margin, 21, "EDITION    /    "+stamp.upper(), 9, ink, True)
            label(c, w-196, 21, path.parent.name.replace("-", " ").upper(), 9, teal, True)
            label(c, w-69, 21, f"{page} / {len(pages)}", 9, ink, True)
            c.showPage()
        c.save()

