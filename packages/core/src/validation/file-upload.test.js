import { getFileSizeError, FILE_UPLOAD_LIMIT_MB } from './file-upload';

const limit = FILE_UPLOAD_LIMIT_MB * 1024 * 1024;

test('allows the exact limit and rejects oversized images and documents', () => {
  expect(getFileSizeError({ type: 'image/png', size: limit })).toBeNull();
  expect(getFileSizeError({ type: 'image/png', size: limit + 1 })).toMatch(/MB/);
  expect(getFileSizeError({ name: 'PHOTO.JPG', size: limit + 1 })).toMatch(/MB/);
  expect(getFileSizeError({ type: 'application/pdf', size: limit + 1 })).toMatch(/MB/);
});
