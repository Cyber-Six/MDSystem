import { createAccountAvatar } from '../../../../../packages/core/src/web/account-avatar';
import EmojiPicker from '../../../../../packages/core/src/web/chat-emoji-picker';
import { sameMessageGroup } from '../../../../../packages/core/src/web/chat-grouping';
import { formatMediaUploadLimit, useMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';
import { axiosRequest } from '../../../packages-core-adapter';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import React, { useState, useRef, useEffect } from 'react';
import { ClipboardList, Send, AlertCircle, X, Lock, RefreshCw, Stethoscope, Clock, Pill, Plus, Paperclip, Loader2 } from 'lucide-react';
import MessageBubble from './MessageBubble';
import TypingIndicator from './TypingIndicator';
import { FilePreview } from './FileAttachment';
import { useClipboardPaste } from './use-clipboard-paste';
import ConfirmModal from './ConfirmModal';
import ExpiryWarningBanner, { InactivityCountdown } from './ExpiryWarningBanner';
import { uploadFile } from '../health-chat-service';

const AccountAvatar = createAccountAvatar(axiosRequest);

const ChatBox = ({
  messages,
  isLoading,
  isInitializing,
  connectionStatus,
  error,
  inputValue,
  inputRef,
  messagesScrollRef,
  onInputChange,
  onKeyDown,
  onSubmit,
  onCloseTicket,
  onOpenCloseModal,
  onNewChat,
  showCloseModal,
  onCancelCloseModal,
  formatTime,
  onRetry,
  onRefresh,
  onLoadOlderMessages,
  hasOlderMessages,
  isLoadingOlderMessages,
  ticketStatus,
  closedBy,
  ticketPurpose,
  ticketId,
  staffId,
  staffName,
  staffRole,
  isStaffTyping,
  attachedFile,
  onFileStaged,
  onFileRemoved,
  isSocketConnected,
  onOpenMedicineRequest,
  expiresAt,
  isExtendingSession,
  onExtendSession,
}) => {

  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);  const isFrozen = ['Closed', 'Expired'].includes(ticketStatus);
  const rejectionMessage = ticketStatus === 'Closed' && messages.find(message =>
    message.promptType === 'system' && /^Ticket rejected\./i.test(message.text || '')
  );
  const isRejected = Boolean(rejectionMessage);
  const closureMessage = [...messages].reverse().find(message => message.promptType === 'system' && /^Staff closed this ticket\./i.test(message.text || ''));
  const isPending = ticketStatus === 'Open';
  const isActive = ticketStatus === 'Ongoing';
  const canSendMessage = isActive && connectionStatus === 'connected' && !isInitializing;
  const normalizedStaffName = staffName?.trim();
  const displayStaffName = normalizedStaffName && !/^unknown(?:\s+user)?$/i.test(normalizedStaffName)
    ? normalizedStaffName
    : 'Medical Staff';
  const actionSender = isRejected ? rejectionMessage?.sender : closureMessage?.sender;
  const actionName = [actionSender?.firstName, actionSender?.lastName].filter(Boolean).join(' ').trim();
  const closedLabel = isRejected
    ? `Request declined by ${actionName || displayStaffName}`
    : closedBy === 'Patient' ? 'Closed by you'
      : closedBy === 'System' || ticketStatus === 'Expired' ? 'Chat expired'
        : closedBy === 'Staff' || closedBy === 'Medical' ? `Closed by ${actionName || 'medical staff'}`
          : 'Chat closed';

  // Plus action menu
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [isFileUploading, setIsFileUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const plusMenuRef = useRef(null);
  const localFileInputRef = useRef(null);

  const loadOlderPreservingAnchor = async () => {
    const container = messagesScrollRef.current;
    const firstVisible = container && [...container.querySelectorAll('[data-chat-message-id]')]
      .find(node => node.getBoundingClientRect().bottom > container.getBoundingClientRect().top);
    const anchorId = firstVisible?.getAttribute('data-chat-message-id');
    const anchorTop = firstVisible?.getBoundingClientRect().top;
    await onLoadOlderMessages?.();
    if (anchorId == null || anchorTop == null) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!container) return;
      const anchor = [...container.querySelectorAll('[data-chat-message-id]')]
        .find(node => node.getAttribute('data-chat-message-id') === anchorId);
      if (anchor) container.scrollTop += anchor.getBoundingClientRect().top - anchorTop;
    }));
  };

  useEffect(() => {
    if (!showPlusMenu) return;
    const handleClickOutside = (e) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target)) {
        setShowPlusMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showPlusMenu]);

  useEffect(() => {
    if (attachedFile) setAttachmentError('');
  }, [attachedFile]);

  useEffect(() => {
    if (!isActive) setAttachmentError('');
  }, [isActive]);

  const handleLocalFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    const allowed = 'image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime'.split(',');
    if (!allowed.includes(file.type)) {
      setAttachmentError('Unsupported file type.');
      return;
    }
    const sizeError = getFileSizeError(file, fileSizeMB);
    if (sizeError) {
      setAttachmentError(sizeError);
      return;
    }
    setIsFileUploading(true);
    try {
      const fileId = await uploadFile(file);
      setAttachmentError('');
      onFileStaged({ fileId, fileName: file.name, fileType: file.type, fileSize: file.size });
    } catch (err) {
      setAttachmentError(err.response?.data?.message || 'Upload failed. Please try again.');
    } finally {
      setIsFileUploading(false);
    }
  };

  const { handlePaste } = useClipboardPaste({
    onFileStaged,
    onError: setAttachmentError,
    fileSizeMB,
    disabled: !canSendMessage || isLoading || !!attachedFile,
  });

  const getStatusDot = () => {
    if (isFrozen) return '#a19b93';
    if (isPending) return '#f4c430';
    // Show green if socket connected OR polling fallback is working
    if (isActive && (isSocketConnected || connectionStatus === 'connected')) return '#22c55e';
    return '#f4c430';
  };

  const getStatusLabel = () => {
    if (isFrozen) return 'Conversation closed';
    if (isPending) return 'Waiting for staff';
    if (isInitializing) return 'Connecting…';
    if (connectionStatus === 'offline' || connectionStatus === 'error') return 'Disconnected';
    if (isStaffTyping) return 'Typing…';
    if (isSocketConnected || connectionStatus === 'connected') return 'Connected';
    return 'Connecting…';
  };

  const getPlaceholder = () => {
    if (isInitializing) return 'Connecting…';
    if (connectionStatus === 'offline') return 'Service unavailable…';
    if (connectionStatus === 'error') return 'Connection error — please retry.';
    if (isFrozen) return 'This conversation is closed';
    if (isPending) return 'Waiting for staff approval…';
    return 'Type a message…';
  };

  return (
    <div
      className="flex flex-col h-full font-sans bg-white dark:bg-neutral-800"
    >

      {/* ── Header ── */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-neutral-200 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900 sm:px-4"
      >
        {/* Left: avatar + name + status */}
        <div className="flex min-w-0 flex-[1_1_11rem] items-center gap-2">
          <div
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-500 text-neutral-900 shadow-sm"
          >
            {staffId ? <AccountAvatar userId={staffId} /> : <Stethoscope size={18} />}
            {/* Status dot */}
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-solid border-white dark:border-neutral-900 transition-all duration-300"
              style={{ background: getStatusDot() }}
            />
          </div>
          <div className="min-w-0">
            <p
              className="truncate font-bold text-sm sm:text-base text-neutral-800 dark:text-neutral-100 leading-tight m-0"
            >
              {displayStaffName}
              <span className="ml-2 inline-block rounded-md bg-neutral-100 px-1.5 py-0.5 align-middle text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                {isActive ? 'Active' : isPending ? 'Pending' : ticketStatus}
              </span>
            </p>
            <p
              className="m-0 mt-0.5 text-xs leading-snug text-neutral-600 dark:text-neutral-300"
            >
              {isActive ? (
                <><span className="font-semibold text-green-700 dark:text-green-400">Chat open</span><span aria-hidden="true"> · </span>{isStaffTyping ? 'Staff typing…' : getStatusLabel()}{expiresAt && <> <span aria-hidden="true">· </span><InactivityCountdown expiresAt={expiresAt} /></>}</>
              ) : isFrozen ? (
                <span className="font-semibold">{closedLabel}</span>
              ) : isStaffTyping ? (
                <span className="text-primary-600 dark:text-primary-400 font-medium">Typing…</span>
              ) : staffRole && !isFrozen && !isPending ? (
                staffRole
              ) : (
                getStatusLabel()
              )}
            </p>
          </div>
        </div>

        {/* Right: refresh + close */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isFrozen && <button type="button" onClick={onNewChat} className="cursor-pointer rounded-full bg-primary-500 px-3 py-2 text-xs font-semibold text-neutral-900 hover:bg-primary-600">New Chat</button>}
          {/* Socket reconnect button */}
          {!isSocketConnected && !isInitializing && isActive && (
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="grid h-9 w-9 cursor-pointer place-items-center rounded-full border-0 bg-neutral-100 transition-colors disabled:opacity-50 text-neutral-500 dark:bg-neutral-700 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
              title="Refresh messages"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
          {/* Close ticket button - only show when active */}
          {isActive && (
            <div className="flex flex-col items-center gap-0.5">
            <button
              onClick={onOpenCloseModal}
              disabled={isLoading}
              className="flex cursor-pointer items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold
                         transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed
                         text-red-600 dark:text-red-400
                         border border-solid border-red-200 dark:border-red-800/60 bg-white dark:bg-neutral-800
                         hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <X className="w-3.5 h-3.5" />
              Close Ticket
            </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Messages area — ONLY this div scrolls ── */}
      <div
        ref={messagesScrollRef}
        role="region"
        aria-label={isFrozen ? 'Previous conversation messages' : 'Chat messages'}
        className="flex-1 min-h-0 overflow-y-auto bg-neutral-100/70 dark:bg-neutral-800"
      >
        {ticketPurpose && (
          <div className="flex items-start gap-3 border-0 border-b border-solid border-primary-500/25 bg-amber-50 px-4 py-2.5 dark:bg-[#29241b] [@media(min-height:600px)]:sticky [@media(min-height:600px)]:top-0 [@media(min-height:600px)]:z-10 [@media(min-height:600px)]:max-h-[30%] [@media(min-height:600px)]:overflow-y-auto">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-500/20 text-primary-800 dark:text-primary-400">
              <ClipboardList size={17} aria-hidden="true" />
            </span>
            <div className="min-w-0 text-neutral-800 dark:text-neutral-100">
              <p className="m-0 text-xs font-semibold">Consultation request <span className="ml-1 font-normal text-neutral-500 dark:text-neutral-400">Ticket #{ticketId}</span></p>
              <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm">{ticketPurpose}</p>
            </div>
          </div>
        )}
        <div className="px-3 py-4 sm:px-5 sm:py-5 space-y-1">

          {hasOlderMessages && (
            <div className="flex justify-center pb-3">
              <button type="button" onClick={loadOlderPreservingAnchor} disabled={isLoadingOlderMessages}
                className="cursor-pointer rounded-full border-0 bg-white px-3 py-1 text-xs font-semibold text-neutral-600 shadow-sm dark:bg-neutral-800 dark:text-neutral-300 disabled:opacity-50">
                {isLoadingOlderMessages ? 'Loading older messages…' : 'Load older messages'}
              </button>
            </div>
          )}

          {/* Initializing */}
          {messages.length === 0 && isInitializing && !ticketPurpose && (
            <div className="flex flex-col items-center justify-center py-16 text-neutral-400">
              <div
                className="w-8 h-8 rounded-full border-2 border-solid border-primary-500 border-t-transparent animate-spin mb-3"
              />
              <p className="text-sm">Loading your conversation…</p>
            </div>
          )}

          {/* Offline */}
          {messages.length === 0 && !isInitializing && connectionStatus === 'offline' && (
            <div className="flex flex-col items-center justify-center py-16 text-neutral-400">
              <AlertCircle className="w-10 h-10 mb-3 text-neutral-300" />
              <p className="text-sm mb-4">Service unavailable right now</p>
              <button
                onClick={onRetry}
                className="cursor-pointer px-5 py-2 rounded-full border-0 bg-primary-500 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600"
              >
                Retry
              </button>
            </div>
          )}

          {/* Frozen empty */}
          {isFrozen && messages.length === 0 && !ticketPurpose && (
            <div className="flex flex-col items-center justify-center py-16 text-neutral-400">
              <Lock className="w-10 h-10 mb-3 text-neutral-300" />
              <p className="text-sm">This conversation has ended</p>
            </div>
          )}

          {/* Messages — avatar grouped by consecutive sender */}
          {messages.map((message, i) => {
            const prev = messages[i - 1];
            const next = messages[i + 1];
            const isFirstInGroup = !sameMessageGroup(prev, message);
            const isLastInGroup = !sameMessageGroup(message, next);
            return (
              <div key={message.id} data-chat-message-id={String(message.id)}>
                <MessageBubble
                  message={message}
                  formatTime={formatTime}
                  isFirstInGroup={isFirstInGroup}
                  isLastInGroup={isLastInGroup}
                />
              </div>
            );
          })}

          {/* Typing indicator */}
          <TypingIndicator isTyping={isStaffTyping} label={displayStaffName} />

          {/* Error inline */}
          {error && (
            <div
              className="flex items-center gap-2 px-4 py-3 rounded-xl text-sm bg-red-50 dark:bg-red-950/40 border border-solid border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              {error}
            </div>
          )}

        </div>
      </div>

      {/* ── File preview ── */}
      {attachedFile && (
        <div
          className="px-4 py-3 sm:px-5 flex-shrink-0 border-0 border-t border-solid border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800"
        >
          <FilePreview file={attachedFile} onRemove={onFileRemoved} />
        </div>
      )}

      {/* ── Expiry warning banner ── */}
      <ExpiryWarningBanner
        expiresAt={expiresAt}
        isExtending={isExtendingSession}
        onExtend={onExtendSession}
      />

      {/* ── Input area ── */}
      <div
        className="px-3 py-3 sm:px-4 flex-shrink-0 bg-white dark:bg-neutral-800 border-0 border-t border-solid border-neutral-200 dark:border-neutral-700"
      >
        {attachmentError && (
          <div className="mb-2 flex items-center gap-2 px-3 py-2 rounded-xl text-xs bg-red-50 dark:bg-red-950/40 border border-solid border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            {attachmentError}
          </div>
        )}

        {/* Frozen */}
        {isFrozen && (
          <div
            className="flex items-center justify-center gap-2 py-2.5 rounded-full text-sm text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-700"
          >
            <Lock className="w-3.5 h-3.5" />
            {isRejected ? closedLabel : 'This conversation is closed'}
          </div>
        )}

        {/* Pending */}
        {isPending && (
          <div
            className="flex items-center justify-center gap-2 py-2.5 rounded-full text-sm font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30"
          >
            <Clock className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            Messages unlock after staff approval
          </div>
        )}

            {/* Active input */}
        {isActive && (
          <div className="relative flex items-center gap-2">
            {/* Hidden file input */}
            <input
              ref={localFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/quicktime"
              onChange={handleLocalFileSelect}
              className="hidden"
            />

            {/* Plus action menu */}
            <div ref={plusMenuRef} className="relative flex-shrink-0">
              <style>{`
                @keyframes hc-sheet-up {
                  from { opacity: 0; transform: translateY(14px) scale(0.97); }
                  to   { opacity: 1; transform: translateY(0)   scale(1); }
                }
              `}</style>
              {showPlusMenu && (
                <div
                  className="absolute bottom-full left-0 mb-2 z-50 w-[min(220px,70vw)] max-h-[min(40dvh,11rem)] rounded-2xl overflow-y-auto
                             bg-white dark:bg-neutral-800
                             border border-solid border-neutral-200 dark:border-neutral-700
                             shadow-xl dark:shadow-[0_8px_32px_rgba(0,0,0,0.45),0_2px_8px_rgba(0,0,0,0.3)]
                             backdrop-blur-md"
                  style={{ animation: 'hc-sheet-up 0.22s cubic-bezier(0.34,1.56,0.64,1) both' }}
                >
                  {/* Attach File */}
                  <button
                    type="button"
                    onClick={() => { localFileInputRef.current?.click(); setShowPlusMenu(false); }}
                    disabled={!canSendMessage || isLoading || !!attachedFile}
                    className="w-full flex cursor-pointer items-center justify-between gap-4 border-0 bg-transparent px-5 py-4
                               text-neutral-800 dark:text-neutral-100
                               hover:bg-neutral-100 dark:hover:bg-white/[0.07]
                               active:bg-neutral-200 dark:active:bg-white/10
                               disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <span className="text-[15px] font-medium tracking-[-0.01em]">
                      {isFileUploading ? 'Uploading…' : 'Attach file'}{!isFileUploading && uploadLimit}
                    </span>
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 bg-blue-500 text-white">
                      {isFileUploading
                        ? <Loader2 className="w-4 h-4 text-white animate-spin" />
                        : <Paperclip className="w-4 h-4 text-white" />
                      }
                    </span>
                  </button>

                  <div className="mx-4 h-px bg-neutral-200 dark:bg-neutral-700" />

                  {/* Medicine Request */}
                  <button
                    type="button"
                    onClick={() => { onOpenMedicineRequest?.(); setShowPlusMenu(false); }}
                    className="w-full flex cursor-pointer items-center justify-between gap-4 border-0 bg-transparent px-5 py-4
                               text-neutral-800 dark:text-neutral-100
                               hover:bg-neutral-100 dark:hover:bg-white/[0.07]
                               active:bg-neutral-200 dark:active:bg-white/10
                               transition-colors"
                  >
                    <span className="text-[15px] font-medium tracking-[-0.01em]">Medicine request</span>
                    <span className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 bg-green-600 text-white">
                      <Pill className="w-4 h-4 text-white" />
                    </span>
                  </button>
                </div>
              )}
              {/* Plus trigger button */}
              <button
                type="button"
                onClick={() => setShowPlusMenu(v => !v)}
                disabled={!canSendMessage || isLoading}
                aria-label={showPlusMenu ? 'Close chat actions' : 'Open chat actions'}
                className={`w-11 h-11 flex-shrink-0 cursor-pointer rounded-full border-0 flex items-center justify-center transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed
                            ${showPlusMenu
                              ? 'bg-neutral-800 text-white dark:bg-neutral-100 dark:text-neutral-900'
                              : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-600'
                            }`}
              >
                <Plus
                  className="w-5 h-5 transition-transform duration-200"
                  style={{ transform: showPlusMenu ? 'rotate(45deg)' : 'rotate(0deg)' }}
                />
              </button>
            </div>

            <EmojiPicker disabled={!canSendMessage || isLoading} inputRef={inputRef} onChange={onInputChange} />

            {/* Textarea */}
            <div className="min-w-0 flex-1 relative">
              <textarea
                ref={inputRef}
                aria-label="Message to medical staff"
                value={inputValue}
                onChange={event => onInputChange(event.target.value)}
                onKeyDown={onKeyDown}
                onPaste={handlePaste}
                placeholder={getPlaceholder()}
                disabled={!canSendMessage || isLoading}
                className="block w-full px-2 sm:px-4 py-2.5 text-sm rounded-3xl resize-none leading-snug
                           text-neutral-800 dark:text-neutral-100 placeholder-neutral-400 transition-colors duration-200
                           focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed
                           bg-neutral-100 dark:bg-neutral-700
                           border border-solid border-neutral-200 dark:border-neutral-700
                           focus:border-primary-500 dark:focus:border-primary-400
                           focus:ring-2 focus:ring-primary-500/20"
                style={{
                  maxHeight: '60px',
                  scrollbarWidth: 'none'
                }}
                rows={1}
              />
            </div>

            {/* Send */}
            <button
              type="button"
              onClick={onSubmit}
              disabled={!canSendMessage || isLoading || (!inputValue.trim() && !attachedFile)}
              className={`flex-shrink-0 w-11 h-11 cursor-pointer rounded-full border-0 flex items-center justify-center
                         transition-colors duration-200 active:scale-95 disabled:cursor-not-allowed
                         ${canSendMessage && (inputValue.trim() || attachedFile)
                           ? 'bg-primary-500 text-neutral-800 hover:bg-primary-600'
                           : 'bg-neutral-200 text-neutral-400 dark:bg-neutral-700 dark:text-neutral-500'}`}
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Close Ticket Confirmation Modal */}
      <ConfirmModal
        isOpen={showCloseModal}
        onClose={onCancelCloseModal}
        onConfirm={onCloseTicket}
        title="Close Ticket"
        message="Are you sure you want to close this ticket? You will no longer be able to send messages."
        confirmText="Close Ticket"
        cancelText="Cancel"
        variant="warning"
      />

    </div>
  );
};

export default ChatBox;
