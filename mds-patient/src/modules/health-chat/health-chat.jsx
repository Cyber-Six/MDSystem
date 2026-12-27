import PatientPageHeader from '../../components/layout/patient-page-header';
import { usePatientRefresh } from '../../components/layout/patient-refresh';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, CircleAlert, History, Lightbulb, MessageCircleHeart, Paperclip, Plus, Send, TriangleAlert, ShieldCheck, Stethoscope } from 'lucide-react';
import ChatBox from './components/ChatBox';
import TicketDivider from './components/TicketDivider';
import TicketStatusBanner from './components/TicketStatusBanner';
import {
  getCurrentActiveTicket,
  getMostRecentTicket,
  getMyTickets,
  getMyTicket,
  getTicketMessages,
  createTicket,
  getChatRestrictions,
  requestChatPriority,
  sendMessage,
  createMessageRequestId,
  closeTicket,
  extendSession
} from './health-chat-service';
import { useHealthChatSocket } from './hooks/use-health-chat-socket';

const compareChatMessages = (left, right) => {
  const parseOrder = message => {
    const match = String(message.cursor || '').match(/^(.+)\|(\d+)$/);
    if (!match) return [new Date(message.stamp).getTime(), 0, Number(message.id) || 0];
    const fraction = match[1].match(/\.(\d+)/)?.[1] || '';
    return [Date.parse(match[1]), Number(fraction.padEnd(6, '0').slice(3, 6)), Number(match[2])];
  };
  const a = parseOrder(left);
  const b = parseOrder(right);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
};

const HealthChat = () => {
  const [guideOpen, setGuideOpen] = useState(false);
  const navigate = useNavigate();
  const [ticket, setTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [, setPreviousTickets] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [attachedFile, setAttachedFile] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [connectionStatus, setConnectionStatus] = useState('checking');
  const [isStaffTyping, setIsStaffTyping] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [urgent, setUrgent] = useState(false);
  const [restrictions, setRestrictions] = useState([]);
  useEffect(() => {
    let active = true;
    getChatRestrictions().then(rows => { if (active) setRestrictions(rows); }).catch(() => {});
    return () => { active = false; };
  }, [showCreateForm]);
  const allRestriction = restrictions.find(row => row.scope === 'ALL' && Date.parse(row.expiresAt) > Date.now());
  const urgentRestriction = allRestriction || restrictions.find(row => row.scope === 'URGENT' && Date.parse(row.expiresAt) > Date.now());
  const urgencyNotice = 'Use urgent only for a health concern that needs prompt review. For routine questions or documents, send a regular request. Replies may take time. In an emergency, contact local emergency services now.';
  const urgentConfirmation = 'This requests priority review only. It does not dispatch emergency help or guarantee an immediate reply. In an emergency, contact local emergency services now. Do not wait for chat.';
  const [ticketPurpose, setTicketPurpose] = useState('');
  const [showCloseModal, setShowCloseModal]       = useState(false);
  const [isExtendingSession, setIsExtendingSession] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const olderMessagesCursorRef = useRef(null);
  const activeMessagesChatIdRef = useRef(null);
  const messagesRequestSequenceRef = useRef(0);
  const messagesChatGenerationRef = useRef(0);

  const messagesScrollRef = useRef(null);
  const previousConversationRef = useRef(null);
  const inputRef = useRef(null);
  const hasInitialized = useRef(false);
  const pendingBottomSnapRef = useRef(true);
  const skipNextAutoScrollRef = useRef(false);
  const pendingMessageRequestsRef = useRef({});

  // Load messages for a ticket (defined early for use in callbacks)
  const loadMessages = useCallback(async (chatId, { snapToBottom = true } = {}) => {
    const nextChatId = String(chatId);
    const switchedChat = activeMessagesChatIdRef.current !== nextChatId;
    const requestSequence = ++messagesRequestSequenceRef.current;
    if (switchedChat) {
      messagesChatGenerationRef.current += 1;
      activeMessagesChatIdRef.current = nextChatId;
      olderMessagesCursorRef.current = null;
      setMessages([]);
      setHasOlderMessages(false);
      setIsLoadingOlderMessages(false);
    }

    try {
      const fetchedMessages = await getTicketMessages(chatId);
      if (requestSequence !== messagesRequestSequenceRef.current) return;
      pendingBottomSnapRef.current = snapToBottom || switchedChat;
      skipNextAutoScrollRef.current = !pendingBottomSnapRef.current;
      setMessages(previous => {
        const byId = new Map(previous.map(message => [String(message.id), message]));
        for (const message of fetchedMessages || []) byId.set(String(message.id), message);
        return [...byId.values()].sort(compareChatMessages);
      });
      if (!olderMessagesCursorRef.current) {
        olderMessagesCursorRef.current = fetchedMessages?.[0]?.cursor || null;
        setHasOlderMessages((fetchedMessages || []).length === 50);
      }
    } catch (err) {
      if (requestSequence !== messagesRequestSequenceRef.current) return;
      console.error('[HealthChat] Failed to load messages:', err);
      setError('Failed to load messages.');
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    if (!ticket?.id || isLoadingOlderMessages || !hasOlderMessages) return;
    const sequence = messagesChatGenerationRef.current;
    setIsLoadingOlderMessages(true);
    try {
      const before = olderMessagesCursorRef.current || messages[0]?.cursor;
      if (!before) return;
      const older = await getTicketMessages(ticket.id, before, 50);
      if (activeMessagesChatIdRef.current !== String(ticket.id) || sequence !== messagesChatGenerationRef.current) return;
      skipNextAutoScrollRef.current = true;
      setMessages(prev => {
        const byId = new Map(prev.map(message => [String(message.id), message]));
        for (const message of older || []) byId.set(String(message.id), message);
        return [...byId.values()].sort(compareChatMessages);
      });
      setHasOlderMessages((older || []).length === 50);
      olderMessagesCursorRef.current = older?.[0]?.cursor || before;
    } catch {
      if (sequence === messagesChatGenerationRef.current) setError('Failed to load older messages.');
    } finally {
      if (sequence === messagesChatGenerationRef.current) setIsLoadingOlderMessages(false);
    }
  }, [ticket?.id, isLoadingOlderMessages, hasOlderMessages, messages]);

  const appendMessageIfMissing = useCallback((nextMessage) => {
    if (!nextMessage) return;

    setMessages(prev => {
      const nextId = nextMessage.id != null ? String(nextMessage.id) : null;
      if (nextId && prev.some(msg => String(msg.id) === nextId)) {
        return prev;
      }
      return [...prev, nextMessage].sort(compareChatMessages);
    });
  }, []);

  const applyExpiry = useCallback((chatId, expiresAt) => {
    if (!expiresAt || !Number.isFinite(Date.parse(expiresAt))) return;
    setTicket(prev => String(prev?.id) === String(chatId) && prev?.status === 'Ongoing'
      && Date.parse(expiresAt) > (Date.parse(prev.expiresAt) || 0)
      ? { ...prev, expiresAt }
      : prev);
  }, []);

  const applyMessageActivity = useCallback((chatId, message) => {
    const stamp = Date.parse(message.cursor?.split('|')[0] || message.stamp);
    if (Number.isFinite(stamp)) {
      applyExpiry(chatId, new Date(stamp + 3 * 86_400_000).toISOString());
    }
  }, [applyExpiry]);

  // Socket event handlers (must be defined before useHealthChatSocket)
  // Handle new message from socket
  const handleNewMessage = useCallback((newMessage) => {
    appendMessageIfMissing(newMessage);
    // Clear typing indicator when message received
    setIsStaffTyping(false);
    applyMessageActivity(newMessage.consultationVirtualId, newMessage);
  }, [appendMessageIfMissing, applyMessageActivity]);

  // Handle typing indicator from socket
  const handleTypingIndicator = useCallback((isTyping) => {
    setIsStaffTyping(isTyping);
  }, []);

  // Handle ticket approved via socket
  const handleTicketApproved = useCallback((updatedTicket) => {
    console.log('[HealthChat] Ticket approved event received:', updatedTicket);
    setTicket(updatedTicket);
    // Reload messages in case there's a system message
    if (updatedTicket?.id) {
      loadMessages(updatedTicket.id);
    }
  }, [loadMessages]);

  // Handle ticket closed via socket
  const handleTicketClosed = useCallback((data) => {
    console.log('[HealthChat] Ticket closed event received:', data);
    setTicket(prev => {
      if (!prev) return null;
      // Prefer the full chat record from the event (has session_end, closedBy, etc.)
      // Fall back to merging individual fields so the divider shows correct info immediately.
      if (data?.chat) {
        return { ...prev, ...data.chat };
      }
      const closedBy = data?.closedBy || prev.closedBy || null;
      const isExpired =
        closedBy === 'System' ||
        (prev.expiresAt && new Date(prev.expiresAt) < new Date());
      return {
        ...prev,
        status: isExpired ? 'Expired' : 'Closed',
        closedBy,
        session_end: prev.session_end || new Date().toISOString(),
      };
    });
    // Reload messages to show system message
    const chatId = data?.chatId ?? data?.chat?.id;
    if (chatId) {
      loadMessages(chatId);
    }
  }, [loadMessages]);

  const handleSessionExtended = useCallback(({ chatId, expiresAt, chat }) => {
    applyExpiry(chatId, expiresAt);
    if (chat?.lastMessage) appendMessageIfMissing(chat.lastMessage);
  }, [applyExpiry, appendMessageIfMissing]);

  // Handle staff change (transfer/takeover) — update ticket medical info for header
  const handleStaffChanged = useCallback((newMedical) => {
    setTicket(prev => {
      if (!prev) return prev;
      return { ...prev, medical: newMedical, medicalId: newMedical.id };
    });
  }, []);

  // Socket hook
  const { isConnected: isSocketConnected, socketError, emitTyping } = useHealthChatSocket({
    chatId: ticket?.id,
    chatStatus: ticket?.status,
    onNewMessage: handleNewMessage,
    onTyping: handleTypingIndicator,
    onTicketApproved: handleTicketApproved,
    onTicketClosed: handleTicketClosed,
    onSessionExtended: handleSessionExtended,
    onStaffChanged: handleStaffChanged,
  });

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const pane = messagesScrollRef.current;
        pane?.scrollTo({ top: pane.scrollHeight, behavior });
      });
    });
  }, []);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    const previousConversation = previousConversationRef.current;
    if (previousConversation) previousConversation.scrollTop = previousConversation.scrollHeight;
    else scrollToBottom(pendingBottomSnapRef.current ? 'auto' : 'smooth');
    pendingBottomSnapRef.current = false;
  }, [messages, scrollToBottom, ticket?.status]);

  // Check the current ticket at its deadline and while realtime updates are unavailable.
  useEffect(() => {
    const { id, status, expiresAt } = ticket || {};
    if (!id || !['Open', 'Ongoing'].includes(status)) return;
    let cancelled = false;
    let checking = false;
    let deadlineTimer;

    async function refreshTicket() {
      if (cancelled || checking) return;
      checking = true;
      try {
        const updated = await getMyTicket(id);
        if (cancelled || !updated) return;
        setTicket(prev => {
          if (String(prev?.id) !== String(id) || !['Open', 'Ongoing'].includes(prev.status)) return prev;
          if (updated.status === 'Open' && prev.status === 'Ongoing') return prev;
          if (updated.status === 'Ongoing' && Date.parse(prev.expiresAt) > Date.parse(updated.expiresAt)) return prev;
          return updated;
        });
        if (updated.status !== status || updated.expiresAt !== expiresAt || !isSocketConnected || socketError) {
          await loadMessages(id, { snapToBottom: false });
        }
      } catch (err) {
        console.error('[HealthChat] Ticket refresh failed:', err);
      } finally {
        checking = false;
      }
    }

    const deadline = Date.parse(expiresAt);
    if (status === 'Ongoing' && Number.isFinite(deadline)) {
      const checkDeadline = async () => {
        await refreshTicket();
        if (!cancelled) deadlineTimer = setTimeout(checkDeadline, 5_000);
      };
      deadlineTimer = setTimeout(checkDeadline, Math.max(0, deadline - Date.now()));
    }
    const poll = status === 'Open' || !isSocketConnected || socketError
      ? setInterval(refreshTicket, 15_000)
      : null;
    return () => {
      cancelled = true;
      clearTimeout(deadlineTimer);
      clearInterval(poll);
    };
  }, [ticket?.id, ticket?.status, ticket?.expiresAt, isSocketConnected, socketError, loadMessages]);

  const initializeHealthChat = useCallback(async ({ background = false } = {}) => {
    try {
      if (!background) {
        setIsInitializing(true);
        setConnectionStatus('checking');
      }
      setError(null);

      // First, try to get an active ticket
      const activeTicket = await getCurrentActiveTicket();
      if (activeTicket) {
        setTicket(activeTicket);
        await loadMessages(activeTicket.id, { snapToBottom: !background });
        setConnectionStatus('connected');
        return;
      }

      // If no active ticket, load and show the most recent previous ticket
      const mostRecent = await getMostRecentTicket();
      if (mostRecent) {
        setTicket(mostRecent);
        await loadMessages(mostRecent.id, { snapToBottom: !background });
        setConnectionStatus('connected');
        return;
      }

      // If no active and no previous tickets, just show empty state
      setConnectionStatus('connected');
    } catch {
      setError('Failed to load health chat. Please try again.');
      setConnectionStatus('error');
    } finally {
      setIsInitializing(false);
    }
  }, [loadMessages]);

  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    initializeHealthChat();
  }, [initializeHealthChat]);

  usePatientRefresh(() => initializeHealthChat({ background: true }));

  // Refresh messages (manual refresh via HTTP when sockets fail)
  async function refreshMessages() {
    if (!ticket?.id) return;
    try {
      setError(null);
      await loadMessages(ticket.id);
    } catch {
      setError('Failed to refresh messages. Please try again.');
    }
  }

  async function loadPreviousTickets() {
    try {
      const closedResult = await getMyTickets('Closed', 0, 10);
      const expiredResult = await getMyTickets('Expired', 0, 10);
      setPreviousTickets([
        ...(closedResult?.chats || []),
        ...(expiredResult?.chats || [])
      ]);
    } catch (err) {
      console.error('[HealthChat] Failed to load previous tickets:', err);
    }
  }

  async function handleCreateTicket(e) {
    e.preventDefault();
    if (!ticketPurpose.trim()) { setError('Please describe your health concern.'); return; }
    if (isLoading || allRestriction) return;
    const sendUrgent = urgent && !urgentRestriction;
    if (sendUrgent && !window.confirm(urgentConfirmation + '\n\nSend an urgent request?')) return;
    try {
      setIsLoading(true);
      setError(null);
      const result = await createTicket(ticketPurpose.trim(), null, sendUrgent);
      if (result.success && result.chat) {
        setTicket(result.chat);
        setMessages([]);
        setShowCreateForm(false);
        setTicketPurpose('');
        setUrgent(false);
        setConnectionStatus('connected');
        // Load any initial messages (like system messages)
        if (result.chat.id) {
          await loadMessages(result.chat.id);
        }
      } else {
        setError(result.message || 'Failed to create ticket.');
      }
    } catch (err) {
      setError(err.message || 'Failed to create ticket. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleRequestPriority() {
    if (isLoading || urgentRestriction || !window.confirm(urgentConfirmation + '\n\nRequest priority review?')) return;
    const id = ticket.id;
    setIsLoading(true);
    setError(null);
    try {
      await requestChatPriority(id);
      const updated = await getMyTicket(id);
      setTicket(current => current?.id === id && updated ? updated : current);
    } catch (err) {
      setError(err.message || 'Could not request priority review.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    const hasText = inputValue.trim().length > 0;
    const hasFile = attachedFile !== null;
    if (!hasText && !hasFile) return;
    if (!ticket?.id) return;
    try {
      setIsLoading(true);
      setError(null);
      emitTyping(false);
      if (hasFile) {
        const signature = JSON.stringify([ticket.id, 'file', attachedFile.fileId]);
        const pending = pendingMessageRequestsRef.current.file;
        const requestId = pending?.signature === signature ? pending.id : createMessageRequestId();
        pendingMessageRequestsRef.current.file = { signature, id: requestId };
        const result = await sendMessage(ticket.id, null, attachedFile.fileId, 'file', requestId);
        if (result.success && result.message && activeMessagesChatIdRef.current === String(ticket.id)) {
          appendMessageIfMissing(result.message);
          applyMessageActivity(ticket.id, result.message);
          delete pendingMessageRequestsRef.current.file;
          setAttachedFile(null);
        }
      }
      if (hasText) {
        const messageText = inputValue.trim();
        const signature = JSON.stringify([ticket.id, 'text', messageText]);
        const pending = pendingMessageRequestsRef.current.text;
        const requestId = pending?.signature === signature ? pending.id : createMessageRequestId();
        pendingMessageRequestsRef.current.text = { signature, id: requestId };
        const result = await sendMessage(ticket.id, messageText, null, 'text', requestId);
        if (result.success && result.message && activeMessagesChatIdRef.current === String(ticket.id)) {
          appendMessageIfMissing(result.message);
          applyMessageActivity(ticket.id, result.message);
          delete pendingMessageRequestsRef.current.text;
          setInputValue('');
        }
      }
    } catch (err) {
      if (activeMessagesChatIdRef.current === String(ticket.id)) {
        setError(err.message || 'Failed to send message.');
      }
    } finally {
      setIsLoading(false);
      // Refocus input after sending so user can continue typing
      // Use double requestAnimationFrame for reliable focus after state updates
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          inputRef.current?.focus();
        });
      });
    }
  }

  async function handleCloseTicket() {
    if (!ticket?.id) return;
    setShowCloseModal(false);
    try {
      setIsLoading(true);
      const result = await closeTicket(ticket.id);
      if (result.success) {
        setTicket(prev => String(prev?.id) === String(ticket.id) ? { ...prev, ...result.chat, status: 'Closed' } : prev);
        if (activeMessagesChatIdRef.current === String(ticket.id)) await loadMessages(ticket.id);
      }
    } catch (err) {
      setError(err.message || 'Failed to close ticket.');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleExtendSession() {
    if (!ticket?.id || isExtendingSession) return;
    try {
      setIsExtendingSession(true);
      setError(null);
      const result = await extendSession(ticket.id);
      if (result.success && result.chat) {
        applyExpiry(ticket.id, result.chat.expiresAt);
        if (activeMessagesChatIdRef.current === String(ticket.id)) await loadMessages(ticket.id);
      } else {
        setError(result.message || 'Failed to extend session.');
      }
    } catch (err) {
      setError(err.message || 'Failed to extend session.');
    } finally {
      setIsExtendingSession(false);
    }
  }

  // Handle canceling pending ticket
  async function handleCancelTicket() {
    if (!ticket?.id) return;

    try {
      setIsLoading(true);
      setError(null);

      const result = await closeTicket(ticket.id);

      if (result.success) {
        // Clear the ticket and messages
        setTicket(null);
        setMessages([]);
        // Load previous tickets
        await loadPreviousTickets();
      } else {
        setError(result.message || 'Failed to cancel request.');
      }
    } catch (err) {
      console.error('[HealthChat] Cancel ticket failed:', err);
      setError(err.message || 'Failed to cancel request.');
    } finally {
      setIsLoading(false);
    }
  }

  // Handle input change with typing indicator
  function handleInputChange(value) {
    setInputValue(value);
    if (value.trim()) emitTyping(true);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(e);
    }
  }

  function formatTime(dateStr) {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  // Check if we should show create form
  // Don't show during initialization to prevent flash
  const shouldShowCreateForm = !isInitializing && (!ticket || ['Closed', 'Expired'].includes(ticket?.status));

  return (
    <div data-active-chat={Boolean(ticket && !showCreateForm && ['Open', 'Ongoing', 'Closed', 'Expired'].includes(ticket.status))} className="patient-module space-y-4 font-sans sm:space-y-5">

      <PatientPageHeader page="chat" title="Health Chat">
        {!showCreateForm && ['Open', 'Ongoing'].includes(ticket?.status) && ticket.urgent ? (
          <span role="status" className="inline-flex items-center gap-2 font-bold text-red-800 dark:text-red-200">
            <TriangleAlert aria-hidden="true" className="h-5 w-5" />Marked urgent
          </span>
        ) : !showCreateForm && ['Open', 'Ongoing'].includes(ticket?.status) && !ticket.urgencyRequested && !urgentRestriction ? (
          <button type="button" onClick={handleRequestPriority} disabled={isLoading} className="font-semibold underline">
            Request priority review
          </button>
        ) : 'Share your health concerns with the medical team'}
      </PatientPageHeader>

      <section className="patient-guide shrink-0 rounded-2xl border border-solid dark:border-neutral-700 dark:bg-neutral-800">
        <button type="button" onClick={() => setGuideOpen(open => !open)} aria-expanded={guideOpen} aria-controls="health-chat-guide" className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-transparent px-4 py-3 text-left">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-500 text-white"><Lightbulb className="h-5 w-5" /></span>
          <h2 className="m-0 flex-1 text-sm font-bold text-neutral-800 dark:text-neutral-100">How Health Chat Works</h2>
          <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{guideOpen ? 'Hide' : 'Show'}</span>
          <ChevronDown aria-hidden="true" className={`h-4 w-4 text-neutral-500 transition-transform ${guideOpen ? 'rotate-180' : ''}`} />
        </button>
        {guideOpen && (
          <ol id="health-chat-guide" className="m-0 grid list-none grid-cols-1 gap-2 px-4 pb-4 pt-1 lg:grid-cols-2">
            {[
              'Select Start Health Chat and describe your health concern.',
              'Use Mark as urgent only for concerns that need prompt review. For emergencies, contact local emergency services.',
              'Once approved, exchange messages and share supported files with staff.',
              'Close the conversation when finished. You can review previous conversations later.',
            ].map(step => (
              <li key={step} className="flex items-start gap-2.5 rounded-xl bg-white px-3 py-2.5 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                <span aria-hidden="true" className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400"><Check className="h-3 w-3" /></span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Main Content */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5">
        {/* Loading state during initialization */}
        {isInitializing && (
          <div className="patient-panel rounded-2xl border border-solid bg-white p-12 dark:border-neutral-700 dark:bg-neutral-800">
            <div className="flex flex-col items-center justify-center text-neutral-500 dark:text-neutral-400">
              <div className="mb-4 h-8 w-8 animate-spin rounded-full border-2 border-solid border-primary-500 border-t-transparent" />
              <p className="m-0 text-sm">Loading health chat...</p>
            </div>
          </div>
        )}

        {/* Create Ticket Form - Show when no active ticket or ticket is closed */}
        {shouldShowCreateForm && !showCreateForm && !ticket && (
          <div className="overflow-hidden patient-panel rounded-2xl border border-solid bg-white dark:border-neutral-700 dark:bg-neutral-800">
            {/* CTA */}
            <div className="px-5 py-8 text-center sm:px-7 sm:py-10">
              <span aria-hidden="true" className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-blue-500 text-white shadow-sm">
                <Stethoscope className="h-7 w-7" />
              </span>
              <h2 className="m-0 mb-1 text-lg font-bold text-neutral-800 dark:text-neutral-100 sm:text-xl">
                {ticket ? 'Start a new consultation' : 'Need to talk to our medical team?'}
              </h2>
              <p className="m-0 mb-5 text-sm text-neutral-500 dark:text-neutral-400">
                Ask questions, share concerns — we're here to help.
              </p>
              <div className="mb-6 flex flex-wrap justify-center gap-2">
                {[
                  { icon: MessageCircleHeart, label: 'Chat with staff', tone: 'bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300' },
                  { icon: Paperclip, label: 'Share photos & files', tone: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300' },
                  { icon: ShieldCheck, label: 'Private & secure', tone: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' },
                ].map(({ icon: ChipIcon, label, tone }) => (
                  <span key={label} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${tone}`}>
                    <ChipIcon aria-hidden="true" className="h-3.5 w-3.5" />
                    {label}
                  </span>
                ))}
              </div>
              <button
                onClick={() => setShowCreateForm(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border-0 bg-primary-500 px-7 py-3 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600 active:scale-95"
              >
                <Plus className="h-4 w-4" />
                {ticket ? 'New Chat' : 'Start Health Chat'}
              </button>
            </div>
            {/* Previous conversation preview */}
            {ticket && ['Closed', 'Expired'].includes(ticket.status) && (
              <div className="border-0 border-t border-solid border-neutral-200 p-4 dark:border-neutral-700 sm:p-5">
                <p className="m-0 mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  <History aria-hidden="true" className="h-3.5 w-3.5" />
                  Previous conversation
                </p>
                <div ref={previousConversationRef} className="flex max-h-52 flex-col space-y-2 overflow-y-auto rounded-xl bg-neutral-100/70 p-3 dark:bg-neutral-700/60" role="region" aria-label="Previous conversation messages" tabIndex={0}>
                  {messages.map((msg) => (
                    <div key={msg.id} className="flex flex-col">
                      {msg.promptType === 'system' ? (
                        <div className="flex justify-center px-4 py-1.5">
                          <div className="inline-flex items-center gap-1 rounded-full border border-solid border-neutral-200 bg-white px-2.5 py-1 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                            {msg.text}
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className={`flex gap-2 ${msg.userType === 'Patient' ? 'flex-row-reverse' : 'flex-row'} items-end max-w-[85%] ${msg.userType === 'Patient' ? 'self-end' : 'self-start'}`}>
                            {msg.userType === 'Patient' ? (
                              <div className="whitespace-pre-wrap rounded-[18px] rounded-br-[4px] bg-primary-500 px-3 py-1.5 text-sm leading-relaxed text-neutral-800">
                                {msg.text}
                              </div>
                            ) : (
                              <div className="whitespace-pre-wrap rounded-[18px] rounded-bl-[4px] border border-solid border-neutral-200 bg-white px-3 py-1.5 text-sm leading-relaxed text-neutral-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                                {msg.text}
                              </div>
                            )}
                          </div>
                          <span className={`text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 ${msg.userType === 'Patient' ? 'self-end' : 'self-start'}`}>
                            {formatTime(msg.stamp)}
                          </span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                <TicketDivider
                  closedAt={ticket.session_end || ticket.archived_at || ticket.expiresAt}
                  closedBy={ticket.closedBy || (ticket.status === 'Expired' ? 'System' : 'Unknown')}
                  ticketStatus={ticket.status}
                />
              </div>
            )}

          </div>
        )}

        {/* Create ticket form */}
        {shouldShowCreateForm && showCreateForm && (
          <div className="patient-panel rounded-2xl border border-solid bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
            {/* Form header */}
            <div className="mb-4 flex items-center gap-3 sm:mb-5">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-500 text-white shadow-sm">
                <MessageCircleHeart className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">
                  Tell us what's on your mind
                </h2>
                <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">
                  Be as detailed as you'd like — the more context, the better we can help.
                </p>
              </div>
            </div>

            <form onSubmit={handleCreateTicket}>
              <div className="mb-5">
                <textarea
                  value={ticketPurpose}
                  onChange={(e) => setTicketPurpose(e.target.value)}
                  placeholder="e.g. I've had a headache for 3 days and it's not getting better..."
                  className="min-h-[110px] w-full resize-none rounded-xl border border-solid border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-800 placeholder-neutral-400 transition-colors focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:focus:border-primary-400"
                  rows={4}
                  disabled={isLoading}
                />
                {/* Character feel — helpful hint */}
                <p className="m-0 mt-2 flex items-center justify-end gap-1.5 text-right text-xs text-neutral-500 dark:text-neutral-400">
                  {ticketPurpose.length > 0 ? (
                    `${ticketPurpose.length} characters`
                  ) : (
                    <>
                      <Lightbulb aria-hidden="true" className="h-3.5 w-3.5 text-primary-500" />
                      Tip: include duration, severity, and any relevant history
                    </>
                  )}
                </p>
              </div>

              <div className="mb-4 space-y-2 text-sm">
                {urgentRestriction ? (
                  <p role="status">
                    {allRestriction ? 'New' : 'Urgent'} requests are suspended until {new Date(urgentRestriction.expiresAt).toLocaleString()}.
                    Contact the clinic for help.
                  </p>
                ) : (
                  <div className={`rounded-xl border p-3 ${urgent
                    ? 'border-red-700 bg-red-50 ring-1 ring-red-700 dark:border-red-400 dark:bg-red-950 dark:ring-red-400'
                    : 'border-red-200 bg-red-50/50 dark:border-red-900 dark:bg-red-950/30'}`}>
                    <label className="flex min-h-10 cursor-pointer items-center gap-2 font-bold text-red-800 dark:text-red-200">
                      <TriangleAlert aria-hidden="true" className="h-5 w-5 shrink-0" />
                      Mark as urgent
                      <input type="checkbox" aria-describedby="urgency-guidance" checked={urgent}
                        onChange={e => setUrgent(e.target.checked)} disabled={isLoading}
                        className="ml-auto h-5 w-5 shrink-0 accent-red-700" />
                    </label>
                    <p id="urgency-guidance" className="mt-1 text-sm leading-5 text-neutral-800 dark:text-neutral-100">
                      {urgencyNotice}
                    </p>
                  </div>
                )}
                {urgentRestriction && <p className="text-sm">{urgencyNotice}</p>}
              </div>

              {error && (
                <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-solid border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
                  <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => { setShowCreateForm(false); setTicketPurpose(''); setUrgent(false); setError(null); }}
                  disabled={isLoading}
                  className="sm:flex-1 cursor-pointer rounded-full border-0 bg-neutral-100 py-2.5 text-sm font-semibold text-neutral-700 transition-colors hover:bg-neutral-200 disabled:opacity-50 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading || Boolean(allRestriction) || !ticketPurpose.trim()}
                  className={`flex sm:flex-[2] cursor-pointer items-center justify-center gap-2 rounded-full border-0 py-2.5 text-sm font-semibold transition-colors active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${urgent && !urgentRestriction
                    ? 'bg-red-700 text-white hover:bg-red-800'
                    : 'bg-primary-500 text-neutral-800 hover:bg-primary-600'}`}
                >
                  {isLoading ? (
                    <>
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-solid border-neutral-800/40 border-t-neutral-800" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Send aria-hidden="true" className="h-4 w-4" />
                      {urgent && !urgentRestriction ? 'Send Urgent Request' : 'Send Request'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Chat Box - Show when ticket exists and is active (Open or Ongoing) */}
        {!isInitializing && !showCreateForm && ticket && ['Open', 'Ongoing', 'Closed', 'Expired'].includes(ticket.status) && (
          <div data-chat-conversation={ticket.status} className="flex flex-col gap-4">
            {/* Status Banner */}
            {ticket.status === 'Open' && <div data-chat-status>
              <TicketStatusBanner
                status={ticket.status}
                onCancel={handleCancelTicket}
                isLoading={isLoading}
              />
            </div>}

            {/* Chat Interface */}
            <div data-chat-panel className="h-[clamp(220px,calc(var(--patient-viewport-height,100dvh)-10rem),760px)] sm:h-[min(68dvh,760px)] overflow-hidden patient-panel rounded-2xl border border-solid bg-white dark:border-neutral-700 dark:bg-neutral-800">
              <ChatBox
                messages={messages}
                isLoading={isLoading}
                isInitializing={isInitializing}
                connectionStatus={connectionStatus}
                error={error}
                inputValue={inputValue}
                inputRef={inputRef}
                messagesScrollRef={messagesScrollRef}
                onInputChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onSubmit={handleSendMessage}
                onCloseTicket={handleCloseTicket}
                onOpenCloseModal={() => setShowCloseModal(true)}
                onNewChat={() => setShowCreateForm(true)}
                showCloseModal={showCloseModal}
                onCancelCloseModal={() => setShowCloseModal(false)}
                formatTime={formatTime}
                onRetry={initializeHealthChat}
                onRefresh={refreshMessages}
                onLoadOlderMessages={loadOlderMessages}
                hasOlderMessages={hasOlderMessages}
                isLoadingOlderMessages={isLoadingOlderMessages}
                ticketStatus={ticket.status}
                closedBy={ticket.closedBy}
                ticketPurpose={ticket.purpose}
                ticketCreatedAt={ticket.session_start}
                staffName={ticket.medical?.firstName
                  ? `${ticket.medical.firstName}${ticket.medical.lastName ? ' ' + ticket.medical.lastName : ''}`
                  : null}
                staffRole={ticket.medical?.role || null}
                isStaffTyping={isStaffTyping}
                attachedFile={attachedFile}
                onFileStaged={setAttachedFile}
                onFileRemoved={() => setAttachedFile(null)}
                isSocketConnected={isSocketConnected}
                socketError={socketError}
                onOpenMedicineRequest={() => navigate('/medicine-request')}
                expiresAt={ticket.expiresAt}
                isExtendingSession={isExtendingSession}
                onExtendSession={handleExtendSession}
              />
            </div>
          </div>
        )}

      </div>
    </div>
  );
};

export default HealthChat;
