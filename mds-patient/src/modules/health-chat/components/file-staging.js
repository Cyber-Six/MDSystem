import { uploadFile } from '../health-chat-service';

export const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime';
const ACCEPTED_MIME_LIST = ACCEPTED_TYPES.split(',');
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

/**
 * Stage a raw File object — shared by file picker and clipboard paste.
 */
export const stageFileObject = async (file, onFileStaged, setIsUploading, onError) => {
  if (!ACCEPTED_MIME_LIST.includes(file.type)) {
    onError?.('Unsupported file type.');
    return;
  }
  if (file.size > MAX_FILE_SIZE) {
    onError?.('File too large. Maximum size is 10MB.');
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

