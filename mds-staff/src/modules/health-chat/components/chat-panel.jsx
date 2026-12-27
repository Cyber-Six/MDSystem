import { sameMessageGroup } from '../../../../../packages/core/src/web/chat-grouping';
import { useAction } from '../../../context/action-gate';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Loader2, Lock, ShieldAlert } from 'lucide-react';
import { useHealthChat } from '../context/health-chat-store';
import { getMessages } from '../health-chat-service';
import { mergeMessages } from '../message-history';
import { requestScrollStep } from '../request-scroll';
import { useStaffProfile } from '../../../hooks/use-staff-profile';
import { ChatHeader } from './chat-header';
import MessageBubble from './message-bubble';
import MessageInput from './message-input';
import TypingIndicator from './typing-indicator';
import EmptyChatState from './empty-chat-state';
import RequestBanner from './request-banner';
import TriageControls from './triage-controls';
import RequestHistory from './request-history';
import PrescriptionPanel from './PrescriptionPanel';
import MedicalCertificatePanel from './MedicalCertificatePanel';
import ConsultationPanel from './ConsultationPanel';
import ExpiryWarningBanner from './expiry-warning-banner';
import ConfirmModal from './confirm-modal';

const ChatPanel = ({ emitTyping, connectionStatus, requestGesture }) => {
  const {
    selectedChatId,
    selectedPatientId,
    selectedTicket,
    error,
    refreshMessages,
    refreshConversationList,
    selectChat,
    messages,
    messagesLoading,
    setMessages,
    typingUsers,
    activeTicketId,
    isExtendingSession,
    extendSessionChat,
    isAdmin,
    takeoverTicket,
  } = useHealthChat();

  const { profile } = useStaffProfile();

  const patientDialog = useRef(null);
  const openPatientInfo = useCallback(() => patientDialog.current?.showModal(), []);
  const [showPrescription, setShowPrescription] = useState(false);
  const [showMedicalCertificate, setShowMedicalCertificate] = useState(false);
  const [showConsultation, setShowConsultation] = useState(false);
  const [consultationData, setConsultationData] = useState(null);
  const [showTakeoverConfirm, setShowTakeoverConfirm] = useState(false);
  const [takeoverLoading, setTakeoverLoading] = useState(false);

  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const touch = useRef(null);
  const [composerBusy, setComposerBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const prevScrollHeightRef = useRef(0);
  const isLoadingOlderRef = useRef(false);
  // ChatPanel remounts per request. Ignore pages from a previous instance.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const scrollToBottom = useCallback((behavior = 'auto') => {
    const container = scrollContainerRef.current;
    if (!container) return;

    if (behavior === 'smooth') {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      return;
    }

    container.scrollTop = container.scrollHeight;
  }, []);

  const canLoadOlder = hasMoreMessages && messages.length >= 50 && !!messages[0]?.cursor;
  // Load older messages when scrolling to top
  const handleScroll = useCallback(async () => {
    const container = scrollContainerRef.current;
    if (!container || isLoadingOlderRef.current || loadingOlder || !canLoadOlder || !activeTicketId || messagesLoading) return;

    // Trigger load when scrolled near the top (within 80px)
    if (container.scrollTop < 80) {
      let shouldRestoreScrollPosition = false;
      try {
        setLoadingOlder(true);
        isLoadingOlderRef.current = true;
        prevScrollHeightRef.current = container.scrollHeight;

        const olderMessages = await getMessages(activeTicketId, 0, 50, messages[0].cursor);

        if (!mounted.current) return;

        if (!olderMessages || olderMessages.length === 0) {
          setHasMoreMessages(false);
          isLoadingOlderRef.current = false;
        } else {
          shouldRestoreScrollPosition = true;
          if (olderMessages.length < 50) setHasMoreMessages(false);
          setMessages(prev => mergeMessages(prev, olderMessages));

          // Maintain scroll position after prepending
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (!mounted.current) return;
              if (scrollContainerRef.current) {
                const newScrollHeight = scrollContainerRef.current.scrollHeight;
                scrollContainerRef.current.scrollTop = newScrollHeight - prevScrollHeightRef.current;
              }
              isLoadingOlderRef.current = false;
            });
          });
        }
      } catch (err) {
        console.error('[ChatPanel] Failed to load older messages:', err);
        isLoadingOlderRef.current = false;
      } finally {
        if (mounted.current) {
          // Keep the guard active only while we are preserving scroll after prepending.
          if (!shouldRestoreScrollPosition) {
            isLoadingOlderRef.current = false;
          }
          setLoadingOlder(false);
        }
      }
    }
  }, [loadingOlder, canLoadOlder, activeTicketId, messagesLoading, messages, setMessages]);

  const requests = selectedTicket?.tickets || [];
  const position = requests.findIndex(item => String(item.id) === String(activeTicketId));
  const older = position >= 0 && requests[position + 1];
  const newer = requests[position - 1];
  const blocked = composerBusy || showPrescription || showMedicalCertificate || showConsultation
    || showTakeoverConfirm || takeoverLoading || isExtendingSession || loadingOlder || messagesLoading;

  function atBoundary(direction) {
    const pane = scrollContainerRef.current;
    if (!pane || blocked || isLoadingOlderRef.current || (error && !messages.length)) return false;
    return direction < 0 ? pane.scrollTop <= 1 : pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1;
  }

  function moveRequest(direction) {
    if (!direction || !atBoundary(direction)) return;
    if (direction < 0 && canLoadOlder) {
      handleScroll();
      return;
    }
    const target = direction < 0 ? older : newer;
    if (target) selectChat(selectedPatientId, target.id);
  }

  function handleWheel(event) {
    moveRequest(requestScrollStep(requestGesture.current, event, atBoundary(event.deltaY)));
  }

  function startTouch(event) {
    const point = event.touches[0];
    touch.current = event.touches.length === 1
      ? { y: point.clientY, x: point.clientX, top: atBoundary(-1), bottom: atBoundary(1) }
      : null;
  }

  function endTouch(event) {
    const start = touch.current;
    touch.current = null;
    if (!start || event.touches.length) return;
    const point = event.changedTouches[0];
    const distance = start.y - point.clientY;
    if (Math.abs(distance) < 60 || Math.abs(distance) < Math.abs(start.x - point.clientX)) return;
    if (distance < 0 ? start.top : start.bottom) moveRequest(Math.sign(distance));
  }

  // Mirror the same status checks as chat-header.jsx — selectedTicket.status is the reliable source
  // Also treat as expired if expiresAt has already passed (DB job may not have flipped status yet)
  const isEffectivelyExpired = selectedTicket?.status === 'Ongoing' && Date.parse(selectedTicket.expiresAt) <= Date.now();
  const isExpired  = selectedTicket?.status === 'Expired' || !!isEffectivelyExpired;
  const isClosed   = selectedTicket?.status === 'Closed';
  const isArchived = isExpired || isClosed;
  const isPatientTyping = !isArchived && typingUsers[selectedPatientId || selectedChatId]?.isTyping;
  const isPending  = selectedTicket?.status === 'Open';

  // Admin view-only: ticket is active but assigned to a different staff member
  const can = useAction();
  const assignedMedical = selectedTicket?.medical;
  const isViewOnly = (isAdmin || can('health_chat_allow_takeover')) && !isArchived && !isPending
    && assignedMedical?.email && profile?.email
    && assignedMedical.email !== profile.email;

  const handleTakeover = async () => {
    if (!activeTicketId) return;
    try {
      setTakeoverLoading(true);
      await takeoverTicket(activeTicketId);
      setShowTakeoverConfirm(false);
    } catch (err) {
      console.error('[ChatPanel] Takeover failed:', err);
    } finally {
      setTakeoverLoading(false);
    }
  };

  // Scroll to bottom when messages load or chat changes
  // Skip when loading older messages (pagination) to preserve scroll position
  useEffect(() => {
    if (isLoadingOlderRef.current) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isLoadingOlderRef.current) return;
        scrollToBottom('auto');
      });
    });
  }, [messages, isPatientTyping, selectedChatId, scrollToBottom]);

  const formatTime = (dateStr) => {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  // Close panels when patient changes
  useEffect(() => {
    setShowPrescription(false);
    setShowMedicalCertificate(false);
    setShowConsultation(false);
    setConsultationData(null);
  }, [selectedChatId, selectedPatientId]);

  const patient = selectedTicket?.patient;


  if (!selectedChatId && !selectedPatientId) return <EmptyChatState />;

  return (
    <div data-tutorial-view="health-chat-conversation" className="flex-1 flex h-full min-h-0 min-w-0 overflow-hidden">
    {/* Chat column */}
    <div
      className="flex-1 flex flex-col h-full min-h-0 min-w-0 overflow-hidden bg-white dark:bg-neutral-900"
    >
      {/* Header */}
      <ChatHeader patientDialog={patientDialog} onPatientInfo={openPatientInfo} onBack={() => selectChat(null)} connectionStatus={connectionStatus} />
      {can('health_chat_allow_triage') && selectedTicket && selectedPatientId && activeTicketId && (
        <TriageControls ticket={selectedTicket} chatId={activeTicketId} patientId={selectedPatientId} onPriorityChanged={refreshConversationList} />
      )}
      <RequestBanner ticketId={activeTicketId} purpose={selectedTicket?.purpose}
        previous={position > 0} onLatest={() => selectChat(selectedPatientId, requests[0].id)} />

      <div className="relative flex flex-1 min-h-0 min-w-0 bg-neutral-100 dark:bg-neutral-800">
        <RequestHistory tickets={selectedTicket?.tickets} current={activeTicketId}
          onWheel={handleWheel}
          onSelect={id => selectChat(selectedPatientId, id)} />
      <div
        {...tutorialStep("messages", "Conversation history", "Scroll up past the first message for the previous request, or down past the last for a newer one. Hover over the lines to preview each request.")}
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onTouchStart={startTouch}
        onTouchEnd={endTouch}
        className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain overflow-x-hidden bg-neutral-100 dark:bg-neutral-800"
      >
        <div className="pl-1 pr-5 py-4 w-full box-border">

          {/* Loading older messages spinner */}
          {loadingOlder && (
            <div className="flex items-center justify-center py-3">
              <Loader2 className="w-4 h-4 animate-spin text-neutral-400 dark:text-neutral-500" />
              <span className="ml-2 text-xs text-neutral-400 dark:text-neutral-500">Loading older messages…</span>
            </div>
          )}

          {older && !canLoadOlder && !blocked && (
            <button type="button" onClick={() => selectChat(selectedPatientId, older.id)}
              className="mx-auto mb-3 block rounded-full border border-neutral-300 px-3 py-1 text-xs text-neutral-600 hover:bg-neutral-200 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700">
              ↑ Previous request #{older.id}
            </button>
          )}

          {/* Loading spinner */}
          {messagesLoading && messages.length === 0 && (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-neutral-300 dark:text-neutral-600" />
            </div>
          )}

          {error && !messagesLoading && !messages.length && (
            <button className="block mx-auto p-3 text-xs underline" onClick={refreshMessages}>Could not load messages. Retry</button>
          )}
          {messages.length > 0 && <div className="chat-request-messages">
            {messages.map((message, i) => {
              const prev = messages[i - 1];
              const next = messages[i + 1];

              const isFirst = !sameMessageGroup(prev, message);
              const isLast = !sameMessageGroup(message, next);

              return (
                <MessageBubble
                  onPatientInfo={openPatientInfo}
                  key={message.id}
                  message={message}
                  formatTime={formatTime}
                  isFirstInGroup={isFirst}
                  isLastInGroup={isLast}
                />
              );
            })}
          </div>}

          {newer && !blocked && (
            <button type="button" onClick={() => selectChat(selectedPatientId, newer.id)}
              className="mx-auto mt-3 block rounded-full border border-neutral-300 px-3 py-1 text-xs text-neutral-600 hover:bg-neutral-200 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700">
              ↓ Newer request #{newer.id}
            </button>
          )}

          {/* Typing indicator */}
          <TypingIndicator isTyping={isPatientTyping} label="Patient is typing" />

          <div ref={messagesEndRef} />
        </div>
      </div>

      </div>

      {/* Expiry warning */}
      <ExpiryWarningBanner
        expiresAt={!isViewOnly && selectedTicket?.status === 'Ongoing' ? selectedTicket.expiresAt : null}
        isExtending={isExtendingSession}
        onExtend={() => activeTicketId && extendSessionChat(activeTicketId)}
      />

      {/* Input */}
      {isArchived ? (
        <div className="flex-shrink-0 px-4 py-3 border-t border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900">
          <div className="flex items-center justify-center gap-2 py-2 rounded-xl text-xs text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800">
            <Lock className="w-3.5 h-3.5 flex-shrink-0" />
            {isExpired ? 'This conversation is expired' : 'This conversation is closed'}
          </div>
        </div>
      ) : isViewOnly ? (
        <div className="flex-shrink-0 px-4 py-3 border-t border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 space-y-2">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400">
            <ShieldAlert className="w-3.5 h-3.5 flex-shrink-0" />
            <span>
              Handled by <strong>{assignedMedical.firstName} {assignedMedical.lastName}</strong>
              {assignedMedical.role ? ` — ${assignedMedical.role}` : ''}
            </span>
          </div>
          {can('health_chat_allow_takeover') && <button
            onClick={() => setShowTakeoverConfirm(true)}
            disabled={takeoverLoading}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold
                       transition-all duration-150 disabled:opacity-50
                       bg-primary-500 hover:bg-primary-600 text-secondary-900"
          >
            {takeoverLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            Take Over Ticket
          </button>}
        </div>
      ) : ((can('health_chat_allow_reply') || can('health_chat_allow_triage')) && (
        <MessageInput
          onBusyChange={setComposerBusy}
          emitTyping={emitTyping}
          onOpenPrescription={() => {
            setShowConsultation(false);
            setShowMedicalCertificate(false);
            setShowPrescription(true);
          }}
          onOpenMedicalCertificate={() => {
            setShowConsultation(false);
            setShowPrescription(false);
            setShowMedicalCertificate(true);
          }}
          onOpenConsultation={() => {
            setShowPrescription(false);
            setShowMedicalCertificate(false);
            setConsultationData(null);
            setShowConsultation(true);
          }}
        />
      ))}
    </div>

    {/* Consultation side panel */}
    <ConsultationPanel
      isOpen={showConsultation}
      onClose={() => setShowConsultation(false)}
      patientId={patient?.id}
      patientName={patient ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim() : ''}
      onConsultationSaved={(data) => {
        if (data?._openPrescription) {
          // User clicked "Issue Prescription" from consultation success screen
          const { _openPrescription, ...rest } = data;
          setConsultationData(rest);
          setShowConsultation(false);
          setShowMedicalCertificate(false);
          setShowPrescription(true);
        } else {
          setConsultationData(data);
        }
      }}
    />

    {/* Prescription side panel */}
    <PrescriptionPanel
      isOpen={showPrescription}
      onClose={() => setShowPrescription(false)}
      patientId={patient?.id}
      patientName={patient ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim() : ''}
      patientDob={patient?.dateOfBirth}
      patientSex={patient?.sex}
      activeTicketId={activeTicketId}
      consultationData={consultationData}
    />

      {/* Medical certificate side panel */}
      <MedicalCertificatePanel
        isOpen={showMedicalCertificate}
        onClose={() => setShowMedicalCertificate(false)}
        patientId={patient?.id}
        patientName={patient ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim() : ''}
        patientDob={patient?.dateOfBirth}
        patientSex={patient?.sex}
        activeTicketId={activeTicketId}
        consultationData={consultationData}
      />

    {/* Takeover confirmation modal */}
    <ConfirmModal
      isOpen={showTakeoverConfirm}
      onClose={() => setShowTakeoverConfirm(false)}
      onConfirm={handleTakeover}
      title="Take Over Ticket"
      message={`Replying to this conversation will take it over from ${assignedMedical?.firstName || 'the current staff'}. The previous staff member will lose access to this ticket. Are you sure?`}
      confirmText="Take Over"
      variant="warning"
    />
    </div>
  );
};

export default ChatPanel;
