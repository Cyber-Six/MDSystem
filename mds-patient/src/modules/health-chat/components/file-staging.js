import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import { uploadFile } from '../health-chat-service';

export const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime';
const ACCEPTED_MIME_LIST = ACCEPTED_TYPES.split(',');

/**
 * Stage a raw File object — shared by file picker and clipboard paste.
 */
export const stageFileObject = async (file, onFileStaged, setIsUploading, onError) => {
  if (!ACCEPTED_MIME_LIST.includes(file.type)) {
    onError?.('Unsupported file type.');
    return;
  }
  const sizeError = getFileSizeError(file);
  if (sizeError) {
    onError?.(sizeError);
    return;
  }
  try {
    setIsUploading(true);
    const fileId = await uploadFile(file);
    onFileStaged?.({ fileId, fileName: file.name, fileType: file.type, fileSize: file.size });
  } catch (error) {
    console.error('[FileAttachment] Upload failed:', error);
    onError?.('Failed to upload file. Please try again.');
  } finally {
    setIsUploading(false);
  }
};

