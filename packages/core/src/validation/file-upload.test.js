import { getFileSizeError } from './file-upload';

const fileSizeMB = 7;
const limit = fileSizeMB * 1024 * 1024;

test('allows the exact limit and rejects oversized images and documents', () => {
  expect(getFileSizeError({ type: 'image/png', size: limit }, fileSizeMB)).toBeNull();
  expect(getFileSizeError({ type: 'image/png', size: limit + 1 }, fileSizeMB)).toMatch(/MB/);
  expect(getFileSizeError({ name: 'PHOTO.JPG', size: limit + 1 }, fileSizeMB)).toMatch(/MB/);
  expect(getFileSizeError({ type: 'application/pdf', size: limit + 1 }, fileSizeMB)).toMatch(/MB/);
});
