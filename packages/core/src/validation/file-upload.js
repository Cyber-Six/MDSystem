export function getFileSizeError(file, fileSizeMB) {
  if (fileSizeMB && file.size > fileSizeMB * 1024 * 1024) {
    return `Choose a file of ${fileSizeMB} MB or smaller.`;
  }
  return null;
}
