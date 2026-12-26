# Uploads, documents and reports

## A patient cannot submit a file

Check whether the failure occurred during selection, staging or final submission. For a requested document, confirm the clinic issued a current request. A staged file still requires submission to that request.

- HTTP 400 can indicate a missing file or unsupported content. Reproduce with a harmless, supported sample.
- HTTP 413 indicates a size limit. Compare the API upload limit, MEDIA_FILE on both portals and proxy body limit. Allow for multipart overhead at the proxy.
- HTTP 429 can indicate a staging allowance or other rate limit. Check the returned error and avoid repeated uploads.

## A file is listed but cannot be opened

Confirm the user has permission to open the file as well as view the list. Compare media volume identity and ownership on the patient and staff services. Verify free space and the correct database and media recovery point. Avoid making private media public to test access.

For an issued PDF, distinguish revocation, QR expiry, archived original availability and scheduled removal. For failures after migration, confirm the correct encryption key reference and compatible release with the custodian. Replacing the key can make existing originals unreadable.

## An analytics export fails or looks incomplete

Check the export permission, selected campus, dates and filters. Try one synthetic metric before a large report. Compare API errors, renderer load, worker memory and proxy timeouts. A failed query can return 503. Do not distribute a previous report as the current result.

Verify the fix with a small authorized fixture. Stage, submit, review and retrieve the file from the receiving portal. Check an unrelated account cannot open it. For exports, compare the report totals to the known fixture.

See [media staging](../features/media.md), [issued documents](../features/patient-documents.md) and [analytics](../features/analytics.md).

## Screen guide · Check both ends of a document problem

![Patient test account](../assets/screenshots/patient/annotated/requested-file.png)

1 Match the request. 2 Select a synthetic supported file. Check staging and completed submission separately before retrying.

![Staff test account](../assets/screenshots/staff/annotated/issued-original.png)

1 Check Documents. 2 For an issued file choose Staff Documents. 3 View the authorized original. Verify media identity and unrelated-account denial.
