import AccountAvatar from '../../../components/profile/account-avatar';
import React, { useEffect, useState } from 'react';
import { Info, File, Image, Film, Loader2, ChevronRight } from 'lucide-react';
import { getFileUrl } from '../health-chat-service';
import { useAuthFile } from '../hooks/use-auth-file';
import MediaLightbox from '../../../components/modals/MediaLightbox';
import { downloadDocumentBlob } from '../prescription-document-service';

function PatientAvatar({ message, visible, onClick }) {
  if (!visible) return <span className="w-7 shrink-0" />;
  return (
    <button type="button" onClick={onClick} aria-label="View patient information" aria-haspopup="dialog"
      className="grid h-7 w-7 shrink-0 self-start place-items-center overflow-hidden rounded-full hover:ring-2 focus-visible:ring-2 ring-primary-500">
      <AccountAvatar userId={message.sender?.id ?? message.userId} />
    </button>
  );
}

/**
 * Staff-side MessageBubble
 * - Patient messages: left, stone background, patient avatar
 * - Staff messages: right, dark secondary background, white text, real sender name above
 * - System: centered pill
 * - isFirstInGroup / isLastInGroup: controls avatar and label visibility
 */
const MessageBubble = ({ message, onPatientInfo, formatTime, isFirstInGroup = true, isLastInGroup = true }) => {
  const isPatient = message.userType === 'Patient';
  const isSystem  = message.promptType === 'system';
  const isFile    = message.promptType === 'file';

  const getSenderName = () => {
    if (message.sender) {
      return `${message.sender.firstName || ''} ${message.sender.lastName || ''}`.trim() || 'Staff';
    }
    return 'Staff';
  };

  // ── System pill ──
  if (isSystem) {
    return (
      <div className="flex justify-center py-3">
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400">
          <Info className="w-3 h-3 flex-shrink-0" />
          {message.text}
        </div>
      </div>
    );
  }

  if (isFile && message.documentId) {
    return <GeneratedDocumentMessage message={message} formatTime={formatTime} />;
  }

  // ── File message ──
  if (isFile && message.filename) {
    return (
      <FileMessage
        onPatientInfo={onPatientInfo}
        message={message}
        isPatient={isPatient}
        getSenderName={getSenderName}
        formatTime={formatTime}
        isFirstInGroup={isFirstInGroup}
        isLastInGroup={isLastInGroup}
      />
    );
  }

  // ── Text message ──
  return (
    <div
      className={`flex gap-2 min-w-0 ${isPatient ? 'flex-row' : 'flex-row-reverse'} items-end`}
      style={{ marginBottom: isLastInGroup ? '16px' : '2px', width: '100%' }}
    >
      {/* Avatar — patient only, first in group; hidden spacer otherwise */}
      {isPatient && (
        <PatientAvatar message={message} visible={isFirstInGroup} onClick={onPatientInfo} />
      )}

      {/* Content */}
      <div
        className={`flex flex-col min-w-0 ${isPatient ? 'items-start' : 'items-end'}`}
        style={{ maxWidth: '75%' }}
      >
        {/* Sender label — only first in group */}
        {isFirstInGroup && (
          <span
            className="text-[11px] font-medium mb-0.5 px-1 text-[#526278] dark:text-[#bac3d0]"
            style={{ fontFamily: isPatient ? 'inherit' : 'Fira Code, monospace' }}
          >
            {isPatient ? (message.sender?.firstName || 'Patient') : getSenderName()}
          </span>
        )}

        {/* Bubble */}
        {isPatient ? (
          <div
            className="px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm bg-[#d6f5ec] text-[#104c43] border border-[#a7e3d3] dark:bg-[#194941] dark:text-[#dcfff4] dark:border-[#30675e]"
            style={{
              borderRadius: isFirstInGroup && isLastInGroup ? '4px 14px 14px 14px'
                          : isFirstInGroup                  ? '4px 14px 14px 14px'
                          : isLastInGroup                   ? '14px 14px 14px 4px'
                          :                                   '14px'
            }}
          >
            {message.text}
          </div>
        ) : (
          <div
            className="px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-sm bg-[#4356b8] text-white dark:bg-[#404f99] dark:text-[#f6f7ff]"
            style={{
              borderRadius: isFirstInGroup && isLastInGroup ? '14px 4px 14px 14px'
                          : isFirstInGroup                  ? '14px 4px 14px 14px'
                          : isLastInGroup                   ? '14px 14px 14px 4px'
                          :                                   '14px',
            }}
          >
            {message.text}
          </div>
        )}

        {/* Timestamp — only last in group */}
        {isLastInGroup && (
          <span
            className="text-[11px] mt-0.5 px-1 text-[#526278] dark:text-[#bac3d0]"
            style={{ fontFamily: 'Fira Code, monospace' }}
          >
            {formatTime(message.stamp)}
          </span>
        )}
      </div>
    </div>
  );
};

function GeneratedDocumentMessage({ message, formatTime }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [documentBlob, setDocumentBlob] = useState(null);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!documentBlob) return;
    const url = URL.createObjectURL(documentBlob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [documentBlob]);
  const label = /^Medical Certificate\b/i.test(message.text || '') ? 'Medical certificate'
    : /^Prescription\b/i.test(message.text || '') ? 'Prescription' : 'Issued document';
  const openDocument = async () => {
    setLoading(true);
    setError(false);
    try {
      const blob = await downloadDocumentBlob(message.documentId);
      setDocumentBlob(blob);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="flex flex-col items-end mb-2">
      <div className="w-[min(18rem,100%)]">
        <button type="button" onClick={openDocument} disabled={loading} aria-busy={loading}
          aria-label={loading ? `Opening ${label}` : `View ${label}`}
          className="flex w-full items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 text-left shadow-sm hover:border-primary-500 hover:bg-primary-50 focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:hover:border-primary-400 dark:hover:bg-neutral-700">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-400">
            <File className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold text-neutral-900 dark:text-white">{label}</span>
            <span className="mt-0.5 block text-xs text-neutral-600 dark:text-neutral-300">
              {loading ? 'Opening PDF?' : error ? 'Try again' : 'Issued PDF'}
            </span>
          </span>
          {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            : <ChevronRight className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-300" aria-hidden="true" />}
        </button>
        {error && <div role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">Could not open this document.</div>}
      </div>
      <span className="text-[11px] mt-1 px-1 text-[#526278] dark:text-[#bac3d0]">{formatTime(message.stamp)}</span>
      {preview && <MediaLightbox url={preview} filename={label + '.pdf'} contentType="application/pdf" onClose={() => { setPreview(null); setDocumentBlob(null); }} />}
    </div>
  );
}

// ── File sub-component ──
const FileMessage = ({ message, onPatientInfo, isPatient, getSenderName, formatTime, isFirstInGroup, isLastInGroup }) => {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const fileUrl = getFileUrl(message.filename);
  const { blobUrl, loading: fileLoading, error: fileError, contentType } = useAuthFile(fileUrl);
  // Use the server-supplied Content-Type for reliable type detection.
  // message.filename is stored as a UUID without extension, so extension sniffing fails.
  const normalizedContentType = String(contentType || '').split(';')[0].trim().toLowerCase();
  const isImage = normalizedContentType.startsWith('image/');
  const isPdf   = normalizedContentType === 'application/pdf' || message.filename?.toLowerCase().endsWith('.pdf');
  const isVideo = normalizedContentType.startsWith('video/');

  const Icon = isImage ? Image : isVideo ? Film : File;
  const displayUrl = blobUrl || fileUrl;

  return (
    <>
      <div
        className={`flex gap-2 min-w-0 ${isPatient ? 'flex-row' : 'flex-row-reverse'} items-end`}
        style={{ marginBottom: isLastInGroup ? '16px' : '2px', width: '100%' }}
      >
        {isPatient && (
          <PatientAvatar message={message} visible={isFirstInGroup} onClick={onPatientInfo} />
        )}

        <div
          className={`flex flex-col min-w-0 ${isPatient ? 'items-start' : 'items-end'}`}
          style={{ maxWidth: '75%' }}
        >
          {isFirstInGroup && (
            <span className="text-[11px] font-medium mb-0.5 px-1 text-[#526278] dark:text-[#bac3d0]">
              {isPatient ? (message.sender?.firstName || 'Patient') : getSenderName()}
            </span>
          )}

          {/* Loading state */}
          {fileLoading && (
            <div className="flex items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 w-full max-w-[280px] min-h-[100px]">
              <div className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
                <span className="text-xs text-neutral-400">Loading…</span>
              </div>
            </div>
          )}

          {/* Error state */}
          {!fileLoading && fileError && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 w-full max-w-[280px]">
              <Icon className="w-4 h-4 text-neutral-400 flex-shrink-0" />
              <span className="text-xs text-neutral-400">Unable to load file</span>
            </div>
          )}

          {/* Loaded content */}
          {!fileLoading && !fileError && (
            isPatient ? (
              // Patient file container
              <div className="overflow-hidden rounded-xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 shadow-sm max-w-full">
                {isImage && (
                  <button onClick={() => setLightboxOpen(true)} className="cursor-zoom-in block max-w-full">
                    <img src={displayUrl} alt="Attachment" className="max-w-full max-h-52 object-contain block" loading="lazy" />
                  </button>
                )}
                {isPdf && (
                  <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-xs font-medium hover:opacity-80 transition-opacity text-neutral-600 dark:text-neutral-300 w-full">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    View PDF Document
                  </button>
                )}
                {isVideo && (
                  <button onClick={() => setLightboxOpen(true)} className="cursor-pointer block w-full">
                    <video src={displayUrl} className="max-w-full max-h-52 block pointer-events-none" preload="metadata" />
                  </button>
                )}
                {!isImage && !isPdf && !isVideo && (
                  <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-xs hover:opacity-80 transition-opacity text-neutral-600 dark:text-neutral-300 w-full">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    View Attachment
                  </button>
                )}
              </div>
            ) : (
              // Staff file container
              <div className="overflow-hidden rounded-xl bg-neutral-800 dark:bg-neutral-900 shadow-sm max-w-full">
                {isImage && (
                  <button onClick={() => setLightboxOpen(true)} className="cursor-zoom-in block max-w-full">
                    <img src={displayUrl} alt="Attachment" className="max-w-full max-h-52 object-contain block" loading="lazy" />
                  </button>
                )}
                {isPdf && (
                  <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-xs font-medium hover:opacity-80 transition-opacity text-neutral-100 w-full">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    View PDF Document
                  </button>
                )}
                {isVideo && (
                  <button onClick={() => setLightboxOpen(true)} className="cursor-pointer block w-full">
                    <video src={displayUrl} className="max-w-full max-h-52 block pointer-events-none" preload="metadata" />
                  </button>
                )}
                {!isImage && !isPdf && !isVideo && (
                  <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-xs hover:opacity-80 transition-opacity text-neutral-100 w-full">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    View Attachment
                  </button>
                )}
              </div>
            )
          )}

          {isLastInGroup && (
            <span
              className="text-[11px] mt-0.5 px-1 text-[#526278] dark:text-[#bac3d0]"
              style={{ fontFamily: 'Fira Code, monospace' }}
            >
              {formatTime(message.stamp)}
            </span>
          )}
        </div>
      </div>

      {/* Media Viewer */}
      {lightboxOpen && blobUrl && (
        <MediaLightbox
          url={blobUrl}
          filename={message.filename}
          contentType={normalizedContentType}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
};

export default React.memo(MessageBubble);
