# Maintaining the documentation

Use the [task index](../README.md) to find the existing guide before adding one. Keep a single description of each contract and link to it from related workflows.

## Choose a home

| Folder | What belongs here |
| --- | --- |
| `manuals` | Role-specific daily procedures and troubleshooting |
| `turnover` | Custody, acceptance evidence, open issues and release decisions |
| `architecture` | Runtime boundaries, shared infrastructure and repository layout |
| `development` | Instructions for contributors |
| `features` | User workflows, API contracts, callers and failure cases |
| `security` | Authentication, audit, privacy, monitoring and incident response |
| `testing` | Repeatable checks, prerequisites and test isolation |
| `operations` | Deployment, service management, recovery and handover |
| `archive/reviews` and `archive/reports` | Point-in-time assessments, replaced contracts and results |
| `outreach` | Audience-facing product descriptions |

Use lowercase words separated by hyphens. Reserve `README.md` for indexes. Keep the academic collection, diagram sources and original archive filenames stable for existing citations. Package-specific setup stays with its package.

## Verify a change

1. Start with the task and intended reader. Link to both [patient](../../Backend/server.js) and [staff](../../Backend/staff.js) mounts when relevant. Check the resolver or handler for permissions, data scope and failure paths. Check patient web, staff web and mobile where they consume the contract.
2. For commands, compare the actual manifest, workflow or Compose file. State the working directory, prerequisites and side effects. Distinguish mocked test results from checks requiring real services.
3. Link each guide from the task index, [role manuals](../manuals/README.md) or [archive index](../archive/README.md). Update incoming links, including repository instructions, scripts and environment examples. When a guide becomes historical, move it and link to its replacement.
4. Run `node scripts/check-docs.cjs` and `git diff --check` from the repository root. The script checks guide names, index entries and simple inline Markdown file links with exact case. It skips external URLs, page fragments, academic content and the original archive snapshots. Review prose and run the relevant tests separately.

## What the reorganization verified

The December 2026 review checked the guide inventory and local link targets. It compared both Express entry points, GraphQL mounts, selected route handlers, the CI workflow and Jest settings with their guides. It separated the obsolete read-only EMR contract, corrected preferences URLs, role-management paths and dental delivery behavior, and added announcement and automation inbox coverage.

This was a targeted source review. It did not exercise live deployment, database upgrades, device delivery or recovery procedures. Recheck detailed examples against the checked-out revision before using them.

## Refresh print copies

For a new edition, add a dated section in YYYY-MM-DD format at the top of the [publication history](../editions.md), above the previous dated section. A rebuild keeps that date until the next edition. Archive the published files with the matching release.

Run `python scripts/build-handbook.py` from the repository root with Python 3.10+, ReportLab 4 and Pillow with WebP support. The [builder](../../scripts/build-handbook.py) reads role guides, forms and brochures. Edit EDITIONS to change the order in the four standalone manuals. The builder regenerates their chapter index and pulls the permission appendix from the backend action catalog and staff help text. Add new action groups to REFERENCE before rebuilding. Each chapter begins on one A4 page. Add illustrated pages at the end of a chapter with a heading of the form `## Screen guide · Title`, followed by one to three Markdown images. Put each image and its numbered caption in separate paragraphs. The handbook omits these illustrated pages. Pair originals and callouts in the [screenshot library](../assets/screenshots/README.md). The half-letter brochure uses the portal’s existing clinic imagery. Keep the For patients heading in the full brochure as the page break. Use a single title, second-level headings, single-line paragraphs and simple lists. Long pages fail the build. Check the [handbook](../turnover/handbook.pdf) and [clinic overview](../outreach/clinic-overview.pdf) at print size after editing. The same build uses [the clinic print layouts](../../scripts/clinic_print.py) for the [role sheets, UAT and turnover forms](../README.md#school-clinic-turnover). Use a horizontal rule between UAT pages. Keep site-specific completed forms outside the repository.
