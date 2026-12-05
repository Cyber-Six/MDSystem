import limits from '../config/upload-limits.json';

export const FILE_UPLOAD_LIMIT_MB = limits.fileSizeMB;

export function getFileSizeError(file) {
  if (file.size > FILE_UPLOAD_LIMIT_MB * 1024 * 1024) {
    return `Choose a file of ${FILE_UPLOAD_LIMIT_MB} MB or smaller.`;
  }
  return null;
}
