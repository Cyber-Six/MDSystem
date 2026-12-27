# Analytics and documents

This guide describes the current staff analytics API and document routes. Analytics routes are mounted by the staff server and protected by medical-portal authentication. Document routes provide staff document generation and patient-owned document access.

## Analytics endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /analytics/filter-options?branch=Manila` | List programs, departments, and positions by ID for the authorized branch. |
| `GET /analytics/date-bounds?branch=Manila` | Return the first and last dates covered by analytics records in the authorized branch, or a null range if there are no dated records. |
| `GET /analytics/queries` | List registered analytics query keys. |
| `GET /analytics/query/:dataType` | Fetch one metric. Requires `branch`, `startDate`, and `endDate`; supports additional filters such as `groupBy`, `sex`, `department`, and `ageGroup`. |
| `POST /analytics/batch` | Fetch multiple metrics for the same filter set. |
| `GET /analytics/export/presets` | List export presets. |
| `GET /analytics/export/types` | List exportable metrics and metadata. |
| `POST /analytics/export` | Export selected metrics or a preset as CSV, Excel, or PDF. |
| `POST /analytics/export/single` | Export a single metric as PDF. |

### Staff timeline and metric scope

Open the calendar to choose an inclusive range in either order across months, enter dates manually, or use a shortcut. Select one day and click **Apply range** for a single day. Day presets count today. Month presets start on the first day of the earliest month and end today. **Group by** sets the chart interval. Auto chooses it from the applied dates.

Open **Filters** to preview branch-specific options, then select **Apply filters** to update the report. Remove individual chips or use **Clear all** to restore permitted defaults.

The **Max** shortcut in the calendar loads the full recorded date range for the selected branch. Choose **Apply range** to use those dates and automatic grouping. Changing branches while Max is active refreshes the bounds. Other report filters still apply to the metrics.

Hourly mode opens the final day of the selected range. Open the calendar to apply a day and inclusive hour bounds such as `2026-12-21T08:00:00` through `2026-12-21T11:59:59.999`. Appointments, vaccinations and dental procedures use the full calendar day. The dashboard and exports receive the same dates and grouping.

- **Registrations** and patient demographic breakdowns count accounts created during the selected period using `UserCredentials.created_at`. Status, age, branch and profile attributes reflect current records. Consultation and diagnosis charts use their own event dates.
- **Consultations by weekday** (query key `consultations-by-weekday`) counts consultations by creation date with the same patient and branch filters as consultation trends. Weekdays in the range with no visits show zero. These are totals, so the number of occurrences of a weekday matters.
- **Stock and units issued** shows current unassigned entities and issues during the selected dates by item type for the selected branch. Patient filters do not apply to this summary or to supply issues. Medicine issue trends and rankings use patient filters.
- One recorded period is shown as values. Trends represent recorded periods. A missing measurement is not a zero reading.

For analytics requests, valid branches are `Manila`, `QuezonCity`, and `Both`. Staff branch permissions are checked by the route. Use the running route implementation as the authority for request validation and response details; filters may be extended over time.

## Patient demographics

Use `population` with `All`, `Student`, or `Employee` to choose the patient population. The reporting filters accept `programId`, `departmentId`, and `positionId`, using the catalog IDs returned for the selected branch. With `All`, selecting a program and a department includes students in the selected program and employees in the selected department. Department and position filters on employees both apply. A single catalog selection limits the results to its population.

Headcounts use current patient identity and current branch, with catalog assignments taken from the latest approved update that contains a profile. Patients without a recorded assignment appear as Unspecified in the corresponding headcount breakdown. Date ranges apply to account registration for headcounts and to the event date for activity metrics such as consultations.

## Export behavior

The export endpoint accepts a format, branch, date range, and either a preset or metric keys. Optional filters include grouping, department, sex, and age group. It returns a downloadable file. The single-metric endpoint returns a focused PDF. Available presets and metrics are discoverable through the endpoints above rather than maintained as a duplicated static list here.

### Analytics PDF reports

Both PDF endpoints use the same landscape Letter template with a text-only clinic heading. Multi-metric reports include an index and PDF bookmarks. Each metric starts on a new page. Tables repeat their headings, wrap labels, and keep the final total with at least one data row. Wide matrices are split into groups of up to five series. Charts share a scale across pages of the same metric, except vital signs with different units. Missing values appear as dashes. Mixed-unit tables have no combined total.

PDFs include all rows returned for a metric. The program and department consultation breakdowns and department lifestyle risks bypass the dashboard's 15-row limit. For both branches, the consultation breakdowns count each campus in the same SQL query. Metrics defined as top lists keep their ranking limits. If a requested query fails, the export returns HTTP 503 instead of publishing an incomplete report.

The staff process runs at most two PDF metric queries and one PDF renderer at a time. Dashboard requests can reuse matching results through the five-minute analytics cache. Expanded breakdowns have distinct cache keys. PDFKit releases completed pages as it goes and the final compressed PDF is returned as a buffer. The staff web client allows up to three minutes for PDF requests.

Download names include the metric or report, branch, date or time range, and the grouping for trends. An example is `MDSystem_consultation-trends_All-Branches_2026-07-01_to_2026-12-23_monthly.pdf`.

## Document endpoints

The document routes are mounted at `/documents`:

- `GET /documents/templates` lists document templates.
- `GET /documents/templates/:type/sample` returns sample template data.
- `POST /documents/:docType/preview` previews generated content.
- `POST /documents/:docType/generate` generates a document.
- Staff routes provide patient-document lookup and downloads; patient routes expose the signed-in patient's own documents.

The staff and patient routes apply their respective authentication and ownership checks. Document generation templates live under `Backend/services/doc-generate-module/`.

## Code locations

- API routes: `Backend/routes/analytics/analytics.js` and `Backend/routes/documents/`.
- Analytics data and exports: `Backend/services/analytics/`.
- Chart rendering: `Backend/services/rendering/`.
- Document templates: `Backend/services/doc-generate-module/`.
- Staff UI: `mds-staff/src/modules/analytics/`.

## Extending analytics

Add a query in `Backend/services/analytics/analytics-query.js`, register its key and metadata there, then confirm that route filtering and export metadata support the new query. Add or update the service tests next to that service. Do not edit a copied endpoint list; query and export metadata should be obtained from the service.

## Staff operations

Open Service Performance to compare first-call and urgent acknowledgement times against campus targets. See [report definitions](../development/staff-workflow-roadmap.md).
