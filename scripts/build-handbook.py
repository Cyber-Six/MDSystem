"""Build the role manuals, handbook and brochure from the role guides. Requires ReportLab 4."""
from datetime import date
import json
import re
from html import escape
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parents[1] / "Docs"
W, H = A4
ASSETS = ROOT.parent / "mds-patient/src/assets"
PUBLISHED = date.fromisoformat(next(
    line[3:] for line in (ROOT / "editions.md").read_text(encoding="utf-8-sig").splitlines()
    if line.startswith("## ")
))
STAMP = f"{PUBLISHED.day} {PUBLISHED:%B %Y}"
INK, GOLD, TEAL, TEXT = "#134E4A", "#F1C526", "#0F766E", "#223039"
BOOK = [
    ("Transfer", "turnover/README"),
    ("Patient", "manuals/patient"),
    ("Patient", "manuals/patient-services"),
    ("Patient", "manuals/mobile"),
    ("Clinic", "manuals/staff"),
    ("Clinic", "manuals/clinical"),
    ("Clinic", "manuals/workflows"),
    ("Management", "manuals/administrator"),
    ("Operations", "manuals/operator"),
    ("Operations", "manuals/support"),
    ("Transfer", "turnover/assets"),
    ("Transfer", "turnover/acceptance"),
    ("Evidence", "turnover/issues"),
    ("Evidence", "turnover/site-verification"),
    ("Forms", "turnover/test-record"),
    ("Forms", "turnover/sign-off"),
]


# Each group appears once in the reference included in both employee editions.
REFERENCE = [
    ("Personal and medical records", ["personalRecords", "medicalRecords"]),
    ("Dental records and consultations", ["dentalRecords", "consultation"]),
    ("Document permissions", ["documents"]),
    ("Appointments and protected patients", ["appointments", "superiorAccess"]),
    ("Stock, requests and prescriptions", ["inventory", "medicineRequests"]),
    ("Health Chat and announcements", ["healthChat", "announcements"]),
    ("Notifications and reporting", ["sendNotification", "analytics"]),
    ("Patient account permissions", ["users"]),
    ("Catalogs and reusable titles", ["labels", "programs", "catalogs"]),
    ("Scheduled jobs and diagnostics", ["schedules", "system_status"]),
]

# Use synthetic fixtures for the classroom checks in the staff and admin editions.
EXERCISES = {
    "personalRecords": (
        "Give a training account access to view profiles and medical history at one campus. "
        "Open a synthetic record in that campus and confirm the permitted tabs appear.",
        "Keep identifier changes, vital signs and review decisions disabled. Verify that viewing "
        "history does not permit those writes. Check a second campus outside the assignment.",
    ),
    "dentalRecords": (
        "Use a synthetic patient with a dental chart and an open consultation. Check that "
        "reading dental history and entering chart findings follow the assigned actions.",
        "Compare a clinician with edit access against one with finalization rights. Reopening "
        "a completed consultation requires its own grant. Check the recorded author as well.",
    ),
    "documents": (
        "Use a sample submission with a harmless file. Compare a list-only role with a reviewer "
        "who can open the file and decide the request.",
        "Verify separately that previewing a draft cannot issue a certificate. Standard form "
        "generation has no standalone portal control.",
    ),
    "appointments": (
        "Use a training booking and compare two roles. One can view bookings. The other can "
        "also record attendance at the same clinic. Check which can issue a queue ticket.",
        "Verify the attendance grant does not allow changes to capacity or mass cancellation. "
        "Check a protected test patient separately with an authorized reviewer.",
    ),
    "inventory": (
        "Approve a synthetic request in the training clinic. Confirm the approval leaves the "
        "stock count unchanged and the reviewer cannot release stock without dispensing rights.",
        "Use the authorized dispenser to complete collection. Check the transaction, location "
        "and remaining units. A second issue against the completed request must not proceed.",
    ),
    "healthChat": (
        "Have one training staff member accept a mock ticket. Confirm who can reply. Review "
        "the difference between transferring your own chat and taking over another assignment.",
        "For a synthetic announcement, verify a management-list reader cannot publish or delete. "
        "Confirm the intended campus and expiry before publishing in a training environment.",
    ),
    "sendNotification": (
        "Use an isolated test audience. Review the group count and branch before sending. "
        "Verify that individual patient access does not automatically enable group messages.",
        "Notify staff requires Both. Cross-sender history has no standalone portal control. "
        "For analytics, compare a view-only role against a permitted exporter using synthetic data.",
    ),
    "users": (
        "Compare two support roles against a synthetic patient. Confirm a counts-only operator "
        "can see a count without receiving the individual session details.",
        "Verify single-session authority does not enable all-session changes. These global actions "
        "require Both. Staff account management remains with the administrator.",
    ),
    "labels": (
        "Use a disposable clinical catalog entry. Have one authorized operator propose a spelling "
        "alias and a different authorized operator review it. Check the original history remains.",
        "Confirm a title editor cannot delete a referenced title. Check permission for the "
        "correct catalog group before escalating a missing control.",
    ),
    "schedules": (
        "Using read-only access, inspect a schedule and its latest result. Verify the operator "
        "cannot start a manual run or modify the timer. Avoid live jobs during training.",
        "Compare a status overview reader with an operator granted error encounters. Check "
        "that security findings and configuration remain restricted unless separately enabled.",
    ),
}

EDITIONS = {
    "maintainer": ("Technical maintainer manual", "Operating, diagnosing and recovering the MDSystem services", [
        "maintainer-scope", "maintainer-environment", "maintainer-runtime", "maintainer-checks",
        "maintainer-triage", "maintainer-logs", "maintainer-portals", "maintainer-access",
        "maintainer-data", "maintainer-delivery", "maintainer-schedules", "maintainer-files",
        "maintainer-development", "maintainer-release", "maintainer-schema", "maintainer-backup",
        "maintainer-rollback", "maintainer-handoff",
    ]),
    "patient": ("Patient manual", "Using your account, visiting the clinic and following up", [
        "patient-access", "patient-sign-in", "patient", "patient-records", "patient-appointments",
        "patient-services", "patient-medicine", "patient-files", "patient-communication", "patient-settings", "mobile",
    ]),
    "staff": ("Staff manual", "Daily clinical work and the permissions each task requires", [
        "staff-access", "staff", "staff-records", "staff-bookings", "clinical",
        "staff-encounters", "staff-stock", "staff-messages", "staff-reports", "workflows", "support",
    ]),
    "administrator": ("Administrator manual", "Managing access, system oversight and transfer of authority", [
        "admin-authority", "admin-staff", "admin-roles", "admin-examples", "admin-patients",
        "admin-system", "admin-transfer", "admin-after-transfer", "admin-checklist", "support",
    ]),
}


SECTIONS = {
    **{name: section for section, chapters in {
        "Orientation": ["patient-access", "patient-sign-in", "maintainer-scope", "maintainer-environment",
                        "maintainer-runtime", "staff-access", "admin-authority"],
        "Routine checks": ["maintainer-checks"],
        "Diagnosis": ["maintainer-triage", "maintainer-logs", "maintainer-portals", "maintainer-access",
                      "maintainer-data", "maintainer-delivery", "maintainer-schedules", "maintainer-files"],
        "Changes": ["maintainer-development", "maintainer-release", "maintainer-schema"],
        "Recovery": ["maintainer-backup", "maintainer-rollback"],
        "Forms": ["maintainer-handoff", "admin-checklist"],
        "Access": ["admin-staff", "admin-roles", "admin-examples", "admin-patients"],
        "System": ["admin-system"],
        "Succession": ["admin-transfer", "admin-after-transfer"],
        "Support": ["support", "patient-settings", "mobile"],
        "Records": ["patient", "patient-records", "staff-records"],
        "Clinic": ["staff", "staff-bookings", "clinical", "staff-encounters", "staff-stock", "workflows"],
        "Services": ["patient-appointments", "patient-services", "patient-medicine", "patient-files", "patient-communication",
                     "staff-messages", "staff-reports"],
    }.items() for name in chapters}
}


def permissions():
    catalog = json.loads((ROOT.parent / "Backend/services/authorization/actions.json").read_text(encoding="utf8"))
    help_file = ROOT.parent / "mds-staff/src/modules/role-management/permission-manual.json"
    help_text = json.loads(help_file.read_text(encoding="utf8"))
    groups = {group["id"]: group for group in catalog}
    pages = {}
    seen = set()
    for index, (title, ids) in enumerate(REFERENCE, 1):
        lines = []
        for group_id in ids:
            group = groups.pop(group_id)
            lines.append("## " + group["label"])
            for key, action in group["actions"].items():
                lines.append("- **" + action["name"] + "**. " + help_text[key])
                seen.add(key)
        lines.append("## Practice with synthetic data")
        lines.extend(EXERCISES[ids[0]])
        pages[f"grant-{index}"] = title, lines
    if groups or seen != set(help_text):
        raise ValueError("Reconcile the permission reference with the action catalog and portal help")
    return pages


GRANTS = permissions()


def source(name):
    if name in GRANTS:
        return GRANTS[name]
    lines = (ROOT / (name + ".md")).read_text(encoding="utf-8-sig").splitlines()
    return lines[0].removeprefix("# "), lines[1:]


def label(c, x, y, value, size, color=INK, bold=False):
    c.setFillColor(HexColor(color))
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.drawString(x, y, value)


def box(c, x, y, width, height, color):
    c.setFillColor(HexColor(color))
    c.rect(x, y, width, height, fill=1, stroke=0)


def publication(path, title, size=A4):
    c = Canvas(str(ROOT / path), pagesize=size, invariant=True)
    c.setTitle("MDSystem | " + title)
    c.setAuthor("MDSystem")
    c.setSubject("Edition · " + STAMP)
    c.setDateFormatter(lambda *_: "D:" + PUBLISHED.strftime("%Y%m%d"))
    return c


def brackets(c, x, y, w, h):
    # Two open corners echo the T.I.P. print material without framing every paragraph.
    for a, b, sign in [(x, y+h, 1), (x+w, y, -1)]:
        box(c, a, b, sign*19, -sign*3, GOLD)
        box(c, a, b, sign*3, -sign*15, GOLD)


def contents(c, title, subtitle, pages, starts):
    c.bookmarkPage("contents")
    c.addOutlineEntry("Contents", "contents")
    box(c, 0, H-172, W, 172, INK)
    box(c, 0, H-172, 10, 172, GOLD)
    label(c, 45, H-37, "T.I.P.    /    MEDICAL-DENTAL SERVICES", 10, GOLD, True)
    c.drawImage(str(ASSETS / "MDSystem.png"), W-117, H-112, 74, 74, mask="auto")
    size = min(32, 410 / c.stringWidth(title, "Helvetica-Bold", 1))
    label(c, 44, H-85, title, size, "#FFFFFF", True)
    label(c, 45, H-111, subtitle, 12, "#FFFFFF")
    label(c, 45, H-147, "EDITION     /     " + STAMP.upper(), 10, GOLD, True)
    y = H - 208
    step = min(43, 518 / len(pages))
    for number, (group, name) in enumerate(pages, 2):
        if number == 2 or name == "grant-1":
            heading = "PERMISSION REFERENCE" if name in GRANTS else "CONTENTS"
            box(c, 45, y-4, 5, 14, GOLD)
            label(c, 59, y, heading, 10, TEAL, True)
            y -= 25
        label(c, 45, y, f"{starts[name]:02}", 11, TEAL, True)
        label(c, 82, y, source(name)[0], 12, TEXT, True)
        c.setFillColor(HexColor(TEAL))
        c.setFont("Helvetica-Bold", 8)
        c.drawRightString(W-45, y, group.upper())
        box(c, 45, y-8, W-90, .5, "#CFDADF")
        c.linkAbsolute("", name, (44, y-7, W-44, y+14), thickness=0)
        y -= step
    if y < 31:
        raise ValueError("Split the contents page")
    label(c, 45, 29, "Select a chapter to open it. Use Back to contents to return here.", 10, INK)
    c.showPage()


def layout(lines, size, width=W-90, compact=False):
    blocks = []
    for raw in lines:
        if not raw.strip():
            continue
        heading = raw.startswith("## ")
        marker = re.match(r"^(\d+\.|-) ", raw)
        indent = (14 if compact else 24) if marker else 0
        value = raw[3:] if heading else raw[marker.end():] if marker else raw
        value = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", value)
        value = re.sub(r"_{6,}", "", value)
        value = re.sub(r"\*\*(.*?)\*\*", r"<b>\1</b>", escape(value))
        value = re.sub(r"`([^`]+)`", rf'<font name="Courier-Bold" color="{INK}" size="{size*.9}">\1</font>', value)
        font = size + (1.5 if compact else 2.5) if heading else size
        style = ParagraphStyle("block", fontName="Helvetica-Bold" if heading else "Helvetica",
                               fontSize=font, leading=font*(1.23 if compact else 1.32), textColor=HexColor(INK if heading else TEXT))
        para = Paragraph(value, style)
        height = para.wrap(width-indent, H)[1]
        form = "______" in raw
        blocks.append((para, height, 5 if heading else 0, 10 if form else 5, marker, form))
    return blocks


def draw_text(c, lines, top, bottom, margin, width, compact=False):
    for step in range(23 if compact else 24, 16 if compact else 17, -1):
        size = step / 2
        blocks = layout(lines, size, width, compact)
        if sum(h+a+b for _, h, a, b, _, _ in blocks) < top-bottom:
            break
    else:
        raise ValueError("Split long page: " + lines[1][:60])
    y = top
    for para, height, before, after, marker, form in blocks:
        y -= before
        if marker:
            label(c, margin, y-size, marker[1] if marker[1] != "-" else "•", size, TEAL, True)
        y -= height
        para.drawOn(c, margin + ((14 if compact else 24) if marker else 0), y)
        if form:
            box(c, margin, y-6, width, .6, "#8999A1")
        y -= after


def split_guides(name):
    heading, lines = source(name)
    main, *guides = "\n".join(lines).split("## Screen guide · ")
    pages = []
    for guide in guides:
        title, *items = guide.strip().split("\n\n")
        figures = []
        if len(items) % 2:
            raise ValueError(f"Missing caption in {name}")
        for image, caption in zip(items[::2], items[1::2]):
            alt, url = re.fullmatch(r"!\[(.+?)\]\((.+?)\)", image).groups()
            figures.append((alt, (ROOT / name).parent / url, caption))
        pages.append((title, figures))
    return heading, main.splitlines(), pages


def picture(c, path, x, top, width, height):
    w, h = ImageReader(str(path)).getSize()
    scale = min(width/w, height/h, .63)
    w, h = w*scale, h*scale
    left = x+(width-w)/2
    box(c, left-1, top-h-1, w+2, h+2, "#C6DAD7")
    c.drawImage(str(path), left, top-h, w, h)
    return h


def screen_guide(c, figures):
    label(c, 46, H-138, "SIMULATION     /     Match the numbered callouts to each caption.", 10, TEAL, True)
    # Wide views need the whole column. Keep narrow screen details beside the caption.
    y = H-156
    weights = [1.6 if ImageReader(str(path)).getSize()[1] > 700 else 1 for _, path, _ in figures]
    for i, (alt, path, caption) in enumerate(figures):
        w, h = ImageReader(str(path)).getSize()
        row = (H-218)*weights[i]/sum(weights)
        side = w/h < 2.1 and len(figures) > 1
        width = 216 if side else W-92
        steps = re.sub(r"(?<!\S)([1-9]) (?=[A-Z])", r"<b>\1.</b> ", escape(caption))
        text = Paragraph("<b>"+escape(alt)+"</b><br/>"+steps,
                         ParagraphStyle("caption", fontName="Helvetica", fontSize=11,
                                        leading=14, textColor=HexColor(INK)))
        th = text.wrap(width, row)[1]
        if th > row-32:
            raise ValueError(f"Shorten caption for {path}")
        if i:
            box(c, 46, y+8, W-92, .6, "#C6DAD7")
        if side:
            picture(c, path, 46, y-4, W-330, row-26)
            text.drawOn(c, W-46-width, y-th-6)
        else:
            text.drawOn(c, 46, y-th)
            picture(c, path, 46, y-th-12, width, row-th-34)
        y -= row


def manual(role, title, subtitle, pages):
    path = "turnover/handbook.pdf" if role == "turnover" else f"manuals/{role}-manual.pdf"
    c = publication(path, title)
    starts, leaves = {}, []
    for group, name in pages:
        starts[name] = len(leaves)+2
        heading, lines, guides = split_guides(name)
        leaves.append((group, name, heading, lines, None))
        if role != "turnover":
            for index, (caption, figures) in enumerate(guides):
                leaves.append(("Screen guide", f"{name}-{index}", caption, [], figures))
    contents(c, title, subtitle, pages, starts)
    for number, (group, name, heading, lines, figures) in enumerate(leaves, 2):
        c.bookmarkPage(name)
        c.addOutlineEntry(heading, name, level=1 if figures else 0)
        label(c, 45, H-39, "MDSystem", 15, INK, True)
        label(c, 138, H-38, "/    " + title.upper(), 9, TEAL, True)
        box(c, W-155, H-47, 110, 23, GOLD)
        label(c, W-145, H-39, group.upper(), 9, INK, True)
        brackets(c, 36, H-113, W-72, 51)
        size = min(25, (W-102) / c.stringWidth(heading, "Helvetica-Bold", 1))
        label(c, 50, H-96, heading, size, INK, True)
        if figures:
            screen_guide(c, figures)
        else:
            draw_text(c, lines, H-133, 56, 46, W-92)
        box(c, 45, 47, W-90, .8, "#B1C8C4")
        box(c, 45, 46, 54, 3, GOLD)
        label(c, 45, 28, "EDITION    /    " + STAMP.upper(), 9, INK, True)
        label(c, W-205, 28, "BACK TO CONTENTS", 8, TEAL, True)
        c.linkAbsolute("", "contents", (W-210, 20, W-105, 42), thickness=0)
        label(c, W-60, 27, f"{number:02}", 11, INK, True)
        c.showPage()
    c.save()


def flyer():
    c = publication("outreach/clinic-overview.pdf", "Clinic overview", (396, 612))
    black = "#16191D"
    box(c, 0, 0, 396, 612, GOLD)
    c.drawImage(str(ASSETS / "clinic-desk.webp"), 46, 349, 350, 263)
    box(c, 67, 519, 91, 68, "#FFFFFF")
    c.drawImage(str(ASSETS / "TIP-INFORMAL-LOGO-04-2.png"), 71, 524, 83, 58, mask="auto")
    box(c, 0, 0, 396, 340, "#FFFFFF")
    box(c, 0, 256, 84, 104, black)
    box(c, 31, 300, 28, 8, GOLD)
    box(c, 41, 290, 8, 28, GOLD)
    label(c, 102, 301, "MDSystem", 34, black, True)
    label(c, 103, 277, "MEDICAL-DENTAL SERVICES", 13, INK, True)
    label(c, 29, 195, "Your campus clinic", 31, INK, True)
    label(c, 30, 163, "From booking to follow-up", 21, black)
    box(c, 30, 136, 119, 6, GOLD)
    label(c, 30, 91, "TECHNOLOGICAL INSTITUTE OF THE PHILIPPINES", 11, black, True)
    label(c, 30, 71, "Manila   /   Quezon City", 11, black)
    label(c, 30, 25, "Revision date   /   " + STAMP, 9, black)
    c.showPage()
    _, main = source("outreach/brochure")
    split = main.index("## For patients")
    for i, (heading, asset, lines) in enumerate([
        ("A visit with MDSystem", "appointment", main[:split]),
        ("Clinic services", "records", main[split:]),
        source_flyer("outreach/brochure-short", "chat"),
    ], 2):
        c.bookmarkPage(asset)
        c.addOutlineEntry(heading, asset)
        c.drawImage(str(ASSETS / "headers" / (asset + ".webp")), 0, 480, 396, 132)
        box(c, 0, 480, 13, 132, GOLD)
        box(c, 0, 442, 341, 48, INK)
        label(c, 25, 458, heading, 22, "#FFFFFF", True)
        box(c, 341, 442, 55, 48, GOLD)
        draw_text(c, lines, 422, 44, 26, 344, True)
        if i == 2:
            box(c, 0, 55, 396, 113, "#FFFBEB")
            box(c, 0, 55, 9, 113, GOLD)
            label(c, 26, 141, "Before you leave for the clinic", 15, INK, True)
            for row, text in enumerate(["Check that the booking says Scheduled.",
                                        "Confirm your clinic, date and session.",
                                        "Bring your student or employee ID."]):
                y = 117 - row*21
                box(c, 26, y, 8, 8, GOLD)
                label(c, 43, y, text, 11, black)
        box(c, 26, 35, 344, 1, black)
        box(c, 26, 32, 92, 3, GOLD)
        label(c, 26, 16, "MDSystem     /     " + STAMP, 9, black, True)
        label(c, 358, 16, f"{i:02}", 9, black, True)
        c.showPage()
    c.save()


def source_flyer(name, image):
    title, body = source(name)
    return title, image, body


def chapter_index():
    rows = ["# MDSystem role manuals", "", f"Edition **{STAMP}** · [Publication history](../editions.md)", "",
            "Choose your role. Each PDF has a linked contents page and bookmarks. "
            "The [turnover handbook](../turnover/handbook.pdf) is the shorter handoff edition.", ""]
    included = set()
    for role, (title, subtitle, chapters) in EDITIONS.items():
        rows.extend(["## " + title, "", f"[Download the {role} PDF]({role}-manual.pdf) · {subtitle}.", ""])
        for number, name in enumerate(chapters, 1):
            rows.append(f"{number}. [{source('manuals/' + name)[0]}]({name}.md)")
            included.add(name)
        rows.append("")
    rows.extend(["## Quick guides and operations", "",
                 "Print the [role sheets](../README.md#school-clinic-turnover) or use the "
                 "[screen library](../assets/screenshots/README.md) for teaching.", ""])
    for _, path in BOOK:
        if path.startswith("manuals/") and path.split("/")[1] not in included:
            rows.append(f"- [{source(path)[0]}]({path.split('/')[1]}.md)")
    rows.extend(["", "## Permission reference", "",
                 "The staff and administrator manuals include the [action catalog](../../Backend/services/authorization/actions.json) "
                 "with the [role editor descriptions](../../mds-staff/src/modules/role-management/permission-manual.json). "
                 "Actual access depends on assignments, branch, record status and operation-specific checks. "
                 "See [role management](../features/role-management.md) and [local verification results](../turnover/issues.md).", ""])
    (ROOT / "manuals/README.md").write_text("\n".join(rows), encoding="utf8")


if __name__ == "__main__":
    from clinic_print import print_kit
    print_kit(ROOT, STAMP, publication, label, box, picture, (INK, GOLD, TEAL, TEXT), A4)
    chapter_index()
    for role, (title, subtitle, chapters) in EDITIONS.items():
        pages = [(SECTIONS.get(chapter, role), "manuals/" + chapter) for chapter in chapters]
        if role in ("staff", "administrator"):
            pages.extend(("Permissions", name) for name in GRANTS)
        manual(role, title, subtitle, pages)
    manual("turnover", "Clinic & turnover handbook", "Review copy    /    Site acceptance pending", BOOK)
    flyer()
