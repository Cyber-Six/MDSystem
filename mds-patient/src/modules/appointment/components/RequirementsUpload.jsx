import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import React, { useState } from 'react';
import { Check, FileText, FileUp } from 'lucide-react';
import { BackButton, NextButton, Spinner, STEP_CARD, StepNav, StepTitle } from './shared';
import { stageFile, unstageFile } from '../patient-appointment-service';

const RequirementsUpload = ({ requirements, uploadedFiles, onFileUpload, onNext, onBack }) => {
  const [uploading, setUploading] = useState({});
  const [uploadErrors, setUploadErrors] = useState({});

  // File validation constants
  const ALLOWED_FILE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ];

  const validateFile = (file) => {
    // Check file size
    const sizeError = getFileSizeError(file);
    if (sizeError) return sizeError;

    // Check file type
    if (!ALLOWED_FILE_TYPES.includes(file.type)) {
      return 'File type not allowed. Please upload an image, PDF, or document file';
    }

    // Check filename for potential security issues
    const dangerousChars = /[<>:"|?*\x00-\x1f]/;
    if (dangerousChars.test(file.name)) {
      return 'Filename contains invalid characters';
    }

    return null;
  };

  const handleFileChange = async (reqId, file) => {
    if (!file) return;

    // Validate file before uploading
    const validationError = validateFile(file);
    if (validationError) {
      setUploadErrors((prev) => ({ ...prev, [reqId]: validationError }));
      return;
    }

    setUploading((prev) => ({ ...prev, [reqId]: true }));
    setUploadErrors((prev) => ({ ...prev, [reqId]: null }));

    try {
      // Unstage previous file if one was already uploaded for this requirement
      const prevFileId = uploadedFiles[reqId]?.fileId;
      if (prevFileId) {
        try { await unstageFile(prevFileId); } catch { /* non-fatal */ }
      }

      const fileId = await stageFile(file);
      onFileUpload(reqId, { fileId, fileName: file.name });
    } catch (err) {
      setUploadErrors((prev) => ({ ...prev, [reqId]: err.message || 'Upload failed' }));
    } finally {
      setUploading((prev) => ({ ...prev, [reqId]: false }));
    }
  };

  return (
    <section className={STEP_CARD}>
      <StepTitle icon={FileUp} title="Upload Requirements" subtitle="Upload all required documents before submitting your appointment." />
      <div className="space-y-3">
        {requirements.map((req) => {
          const done = Boolean(uploadedFiles[req.id]);
          return (
            <div key={req.id} className={`rounded-xl border border-solid p-3.5 transition-colors sm:p-4 ${done ? 'border-green-300 bg-green-50 dark:border-green-700/60 dark:bg-green-950/40' : 'border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900'}`}>
              <div className="mb-2 flex items-start gap-2.5">
                <span aria-hidden="true" className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${done ? 'bg-green-600 text-white' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400'}`}>
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <FileText className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <label htmlFor={`req-${req.id}`} className="block text-sm font-semibold text-neutral-800 dark:text-neutral-100">{req.label}</label>
                  {req.notes && <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{req.notes}</p>}
                </div>
              </div>
              <input
                id={`req-${req.id}`}
                type="file"
                accept="image/*,.pdf,.doc,.docx"
                disabled={uploading[req.id]}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileChange(req.id, file);
                }}
                className="block w-full min-w-0 rounded-xl border border-solid border-neutral-200 bg-neutral-50 p-1.5 text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-primary-500 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-neutral-800 hover:file:bg-primary-600"
              />
              {uploading[req.id] && (
                <p className="m-0 mt-2 flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300"><Spinner className="h-3.5 w-3.5" /> Uploading...</p>
              )}
              {uploadErrors[req.id] && (
                <p className="m-0 mt-2 text-xs text-red-600 dark:text-red-400">{uploadErrors[req.id]}</p>
              )}
              {done && (
                <p className="m-0 mt-2 truncate text-xs font-medium text-green-700 dark:text-green-400">Uploaded: {uploadedFiles[req.id].fileName}</p>
              )}
            </div>
          );
        })}
      </div>

      <StepNav>
        <BackButton onClick={onBack} />
        <NextButton
          disabled={requirements.some((r) => !uploadedFiles[r.id]) || Object.values(uploading).some(Boolean)}
          onClick={onNext}
        />
      </StepNav>
    </section>
  );
};

export default RequirementsUpload;
