import { createAccountAvatar } from '../../../../../packages/core/src/web/account-avatar';
import { axiosRequest } from '../../../packages-core-adapter';
import React, { useState } from 'react';
import { Info, File, Image, Film, Loader2 } from 'lucide-react';
import { getFileUrl } from '../health-chat-service';
import { useAuthFile } from '../hooks/use-auth-file';
import MediaLightbox from '../../../components/modals/MediaLightbox';

const AccountAvatar = createAccountAvatar(axiosRequest);
const getStaffDisplayName = (sender) => {
  const name = [sender?.firstName, sender?.lastName].filter(Boolean).join(' ').trim();
  return name && !/^unknown(?:\s+user)?$/i.test(name) ? name : 'Medical Staff';
};

/**
 * MessageBubble — patient side
 * Warm & casual: amber sent bubbles, white received, friendly avatars
 * isFirstInGroup — show sender label (staff only)
 * isLastInGroup  — show avatar; hide it for middle bubbles in a run
 */
const MessageBubble = ({ message, formatTime, isFirstInGroup = true, isLastInGroup = true }) => {
  const isPatient = message.userType === 'Patient';
  const isSystem = message.promptType === 'system';
  const isFile = message.promptType === 'file';

  if (isFile && message.documentId) {
    return <GeneratedDocumentMessage message={message} formatTime={formatTime} />;
  }

  // System event pill
  if (isSystem) {
    return (
      <div className="flex justify-center py-3 px-4">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs bg-neutral-100 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600 text-neutral-600 dark:text-neutral-200">
          <Info className="w-3 h-3 flex-shrink-0" />
          <span className="min-w-0 break-words">{message.text}{message.userType === 'Medical' && message.userId != null && <> <span className="font-semibold">— {getStaffDisplayName(message.sender)}</span></>}</span>
        </div>
      </div>
    );
  }

  // File messages
  if (isFile && message.filename) {
    return (
      <FileMessage
        fileId={message.filename}
        isPatient={isPatient}
        timestamp={message.stamp}
        formatTime={formatTime}
        isFirstInGroup={isFirstInGroup}
        isLastInGroup={isLastInGroup}
        senderId={message.userId ?? message.sender?.id}
        senderName={getStaffDisplayName(message.sender)}
      />
    );
  }

  // Text messages
  return (
    <div className={`flex gap-2 ${isPatient ? 'flex-row-reverse' : 'flex-row'} items-end`}
      style={{ marginBottom: isLastInGroup ? '16px' : '2px' }}
    >
      {/* Avatar — staff only, hidden on patient side entirely */}
      {!isPatient && (
        <div
          className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center bg-blue-500"
          style={!isLastInGroup ? { visibility: 'hidden' } : undefined}
        >
          <AccountAvatar userId={message.userId ?? message.sender?.id} />
        </div>
      )}

      {/* Bubble + timestamp */}
      <div
        className={`flex flex-col min-w-0 max-w-[90%] sm:max-w-[82%] lg:max-w-[76%] ${isPatient ? 'items-end' : 'items-start'}`}
      >
        {/* Sender label — only on first bubble of a staff group */}
        {!isPatient && isFirstInGroup && (
          <span className="text-[10px] font-semibold mb-1 px-1 text-neutral-500 dark:text-neutral-400">
            {getStaffDisplayName(message.sender)}
          </span>
        )}

        {/* Bubble — corner radius adapts to position in group */}
        {isPatient ? (
          // Patient bubble - solid brand yellow (works in both modes)
          <div
            className="px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words bg-primary-500 text-neutral-800"
            style={{
              borderRadius: isFirstInGroup && isLastInGroup ? '18px 18px 4px 18px'
                          : isFirstInGroup                  ? '18px 18px 18px 18px'
                          : isLastInGroup                   ? '18px 18px 4px 18px'
                          :                                   '18px 18px 18px 18px'
            }}
          >
            {message.text}
          </div>
        ) : (
          // Staff bubble - needs dark mode
          <div
            className="px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words bg-white dark:bg-neutral-700 text-neutral-800 dark:text-neutral-100 border border-solid border-neutral-200 dark:border-neutral-600 shadow-sm"
            style={{
              borderRadius: isFirstInGroup && isLastInGroup ? '18px 18px 18px 4px'
                          : isFirstInGroup                  ? '18px 18px 18px 18px'
                          : isLastInGroup                   ? '18px 18px 18px 4px'
                          :                                   '18px 18px 18px 18px'
            }}
          >
            {message.text}
          </div>
        )}

        {/* Timestamp — only on last bubble */}
        {isLastInGroup && (
          <span className="text-[10px] mt-1 px-1 text-neutral-400 dark:text-neutral-500">
            {formatTime(message.stamp)}
          </span>
        )}
      </div>
    </div>
  );
};

/**
 * FileMessage — patient side
 */
const FileMessage = ({ fileId, isPatient, timestamp, formatTime, isFirstInGroup = true, isLastInGroup = true, senderName, senderId }) => {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const fileUrl = getFileUrl(fileId);
  const { blobUrl, loading: fileLoading, error: fileError, contentType } = useAuthFile(fileUrl);
  // Use Content-Type from response header — filename is stored as UUID without extension
  const isImage = contentType.startsWith('image/');
  const isPdf = contentType === 'application/pdf';
  const isVideo = contentType.startsWith('video/');

  const getIcon = () => {
    if (isImage) return <Image className="w-4 h-4" />;
    if (isVideo) return <Film className="w-4 h-4" />;
    return <File className="w-4 h-4" />;
  };

  const displayUrl = blobUrl || fileUrl;

  return (
    <>
      <div className={`flex gap-2 ${isPatient ? 'flex-row-reverse' : 'flex-row'} items-end`}
        style={{ marginBottom: isLastInGroup ? '16px' : '2px' }}
      >
        {/* Avatar — staff only */}
        {!isPatient && (
          <div
            className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center bg-blue-500"
            style={!isLastInGroup ? { visibility: 'hidden' } : undefined}
          >
            <AccountAvatar userId={senderId} />
          </div>
        )}

        <div
          className={`flex flex-col min-w-0 max-w-[90%] sm:max-w-[82%] lg:max-w-[76%] ${isPatient ? 'items-end' : 'items-start'}`}
        >
          {!isPatient && isFirstInGroup && (
            <span className="text-[10px] font-semibold mb-1 px-1 text-neutral-500 dark:text-neutral-400">
              {senderName || 'Medical Staff'}
            </span>
          )}

          {fileLoading ? (
            <div className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-neutral-100 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600">
              <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
              <span className="text-xs text-neutral-400">Loading file…</span>
            </div>
          ) : fileError ? (
            <div className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-neutral-100 dark:bg-neutral-700 border border-neutral-200 dark:border-neutral-600">
              {getIcon()}
              <span className="text-xs text-neutral-400">Unable to load file</span>
            </div>
          ) : isPatient ? (
            // Patient file container
            <div
              className="rounded-2xl overflow-hidden bg-primary-500"
              style={{ borderBottomRightRadius: '4px' }}
            >
              {isImage && (
                <button onClick={() => setLightboxOpen(true)} className="cursor-zoom-in block">
                  <img src={displayUrl} alt="Attachment" className="max-w-full max-h-56 object-contain" loading="lazy" />
                </button>
              )}
              {isPdf && (
                <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-sm font-medium hover:opacity-80 transition-opacity text-neutral-800">
                  {getIcon()}
                  View PDF Document
                </button>
              )}
              {isVideo && <video src={displayUrl} controls className="max-w-full max-h-56" preload="metadata" />}
              {!isImage && !isPdf && !isVideo && (
                <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-sm hover:opacity-80 transition-opacity text-neutral-800">
                  {getIcon()}
                  View Attachment
                </button>
              )}
            </div>
          ) : (
            // Staff file container
            <div className="rounded-2xl overflow-hidden bg-white dark:bg-neutral-700 border border-solid border-neutral-200 dark:border-neutral-600 shadow-sm"
              style={{ borderBottomLeftRadius: '4px' }}
            >
              {isImage && (
                <button onClick={() => setLightboxOpen(true)} className="cursor-zoom-in block">
                  <img src={displayUrl} alt="Attachment" className="max-w-full max-h-56 object-contain" loading="lazy" />
                </button>
              )}
              {isPdf && (
                <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-sm font-medium hover:opacity-80 transition-opacity text-neutral-600 dark:text-neutral-300">
                  {getIcon()}
                  View PDF Document
                </button>
              )}
              {isVideo && <video src={displayUrl} controls className="max-w-full max-h-56" preload="metadata" />}
              {!isImage && !isPdf && !isVideo && (
                <button onClick={() => setLightboxOpen(true)} className="flex items-center gap-2 px-4 py-3 text-sm hover:opacity-80 transition-opacity text-neutral-600 dark:text-neutral-300">
                  {getIcon()}
                  View Attachment
                </button>
              )}
            </div>
          )}

          {isLastInGroup && (
            <span className="text-[10px] mt-1 px-1 text-neutral-400 dark:text-neutral-500">
              {formatTime(timestamp)}
            </span>
          )}
        </div>
      </div>

      {/* Media Lightbox */}
      {lightboxOpen && blobUrl && (
        <MediaLightbox
          url={blobUrl}
          filename={fileId}
          contentType={contentType}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
};

function GeneratedDocumentMessage({ message, formatTime }) {
  const { blobUrl, loading, error } = useAuthFile(getFileUrl(`document:${message.documentId}`));
  const [preview, setPreview] = useState(false);
  const label = /^Medical Certificate\b/i.test(message.text || '') ? 'Medical certificate'
    : /^Prescription\b/i.test(message.text || '') ? 'Prescription' : 'Issued document';
  return (
    <div className="flex flex-col items-start mb-2">
      <div className="w-[min(18rem,100%)] overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-600 dark:bg-neutral-800">
        <div className="flex items-center gap-3 p-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-400"><File className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Issued document</p><p className="break-words text-sm font-semibold text-neutral-900 dark:text-white">{label}</p><p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">PDF document</p></div>
        </div>
        {blobUrl ? <button type="button" onClick={() => setPreview(true)} className="flex min-h-11 w-full items-center justify-center border-t border-neutral-200 px-4 py-2.5 text-sm font-semibold text-primary-700 transition-colors hover:bg-primary-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:border-neutral-700 dark:text-primary-400 dark:hover:bg-neutral-700">View document</button>
          : <p role="status" className="flex min-h-11 items-center gap-2 border-t border-neutral-200 px-4 py-2.5 text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">{loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{loading ? 'Loading document…' : error ? 'Document unavailable. Please try again later.' : 'Document unavailable.'}</p>}
      </div>
      <span className="text-[10px] mt-1 px-1 text-neutral-400">{formatTime(message.stamp)}</span>
      {preview && blobUrl && <MediaLightbox url={blobUrl} filename={label + '.pdf'} contentType="application/pdf" onClose={() => setPreview(false)} />}
    </div>
  );
}

export default React.memo(MessageBubble);
