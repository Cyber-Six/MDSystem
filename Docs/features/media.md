# Shared uploads and private media

The [media router](../../Backend/routes/media/media.js) is mounted under `/media` on both servers. The owning module decides how a staged file becomes part of a submission. A successful upload alone leaves the business action unfinished.

1. Read `GET /media/upload-limit`. The [size setting](../../Backend/config/media-upload-limit.js) uses `MEDIA_FILE` in whole MiB and defaults to 5. Align proxy and application limits.
2. Send the single multipart field `file` to `POST /media/stage` with the signed-in session. The server validates the contents and returns a file ID. Keep that ID with the correct draft and account.
3. Pass the ID to the owning operation, such as a [requested document](patient-documents.md). Verify the saved item from the receiving surface. Remove an abandoned staged file through `DELETE /media/unstage/:fileId` where applicable.
4. Fetch protected files through `GET /media/record/:category/:fileId` with the required access. Test a different patient, a restricted staff account and a missing file. Do not publish raw storage paths.

## Failure handling

A missing or unsupported file returns 400. A file above the configured limit returns 413. A full staging allowance can return 429. Correct the cause before retrying. If the final save fails after staging, check the existing draft or request first. Test exactly at the limit and one byte above it.

See [route tests](../../Backend/routes/media/media.test.js), [storage helpers](../../Backend/config/multer.js) and [backup and recovery](../operations/recovery.md). Restore matching database and media versions together.
