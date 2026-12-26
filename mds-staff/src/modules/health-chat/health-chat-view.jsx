import { tutorialStep } from '../../tutorial/tutorial-steps';
import React, { useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { RefreshCw, Stethoscope } from 'lucide-react';
import { HealthChatProvider } from './context/health-chat-context';
import { useHealthChat } from './context/health-chat-store';
import { useHealthChatSocket } from './hooks/use-health-chat-socket';
import FilterTabs from './components/filter-tabs';
import PatientList from './components/patient-list';
import './request-history.css';
import ChatPanel from './components/chat-panel';
import { SidebarContext } from '../../components/layout/StaffLayout';

const DEFAULT_LIST_WIDTH = 320;
const MIN_LIST_WIDTH = 220;
const MAX_LIST_WIDTH = 520;
const MIN_CHAT_WIDTH = 360;
const LIST_WIDTH_STORAGE_KEY = 'mds-staff-health-chat-list-width';

const HealthChatContent = () => {
  const { isConnected, emitTyping } = useHealthChatSocket();
  const { socketError, refreshMessages, selectChat, conversations, selectedPatientId, activeTicketId } = useHealthChat();
  const { state, key: navigationKey } = useLocation();
  const openedNotificationRef = useRef(null);
  const requestGesture = useRef({});
  const layoutRef = useRef(null);
  const [isResizing, setIsResizing] = useState(false);
  const [listWidth, setListWidth] = useState(DEFAULT_LIST_WIDTH);

  const getClampedListWidth = useCallback((rawWidth) => {
    const containerWidth = layoutRef.current?.getBoundingClientRect().width;
    if (!containerWidth || Number.isNaN(containerWidth)) {
      return Math.min(Math.max(rawWidth, MIN_LIST_WIDTH), MAX_LIST_WIDTH);
    }

    const maxBasedOnContainer = Math.max(MIN_LIST_WIDTH, containerWidth - MIN_CHAT_WIDTH);
    const hardMax = Math.min(MAX_LIST_WIDTH, maxBasedOnContainer);
    return Math.min(Math.max(rawWidth, MIN_LIST_WIDTH), hardMax);
  }, []);

  const handleResizeStart = useCallback((event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    setIsResizing(true);
  }, []);

  const handleResizeWithKeyboard = useCallback((event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();

    const delta = event.key === 'ArrowLeft' ? -20 : 20;
    setListWidth(prev => getClampedListWidth(prev + delta));
  }, [getClampedListWidth]);

  useEffect(() => {
    const raw = window.localStorage.getItem(LIST_WIDTH_STORAGE_KEY);
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed > 0) {
      setListWidth(parsed);
    }
  }, []);

  useEffect(() => {
    const syncToViewport = () => {
      setListWidth(prev => getClampedListWidth(prev));
    };

    syncToViewport();
    window.addEventListener('resize', syncToViewport);
    return () => window.removeEventListener('resize', syncToViewport);
  }, [getClampedListWidth]);

  useEffect(() => {
    window.localStorage.setItem(LIST_WIDTH_STORAGE_KEY, String(Math.round(listWidth)));
  }, [listWidth]);

  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (event) => {
      if (!layoutRef.current) return;
      const bounds = layoutRef.current.getBoundingClientRect();
      const nextWidth = event.clientX - bounds.left;
      setListWidth(getClampedListWidth(nextWidth));
    };

    const handlePointerUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [isResizing, getClampedListWidth]);

  // If we arrived here via a notification click that included a chatId,
  // auto-select that conversation once the list has loaded.
  useEffect(() => {
    if (openedNotificationRef.current === navigationKey || (!state?.chatId && !state?.patientId)) return;
    const conversation = conversations.find((item) =>
      (state.patientId && String(item.patientId) === String(state.patientId))
      || (state.chatId && (
        String(item.latestTicket?.id) === String(state.chatId)
        || item.tickets?.some((ticket) => String(ticket.id) === String(state.chatId))
      ))
    );
    if (!conversation) return;
    openedNotificationRef.current = navigationKey;
    if (conversation.canOpenChat !== false) selectChat(conversation.patientId, state.chatId);
  }, [state, navigationKey, conversations, selectChat]);

  const connStatus = socketError
    ? { dot: '#F59E0B', label: 'Manual refresh' }
    : isConnected
    ? { dot: '#10B981', label: 'Connected' }
    : { dot: '#F59E0B', label: 'Connecting…' };

  return (
    <div data-tutorial-page="health-chat" data-tutorial-view="health-chat" style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }} className="bg-neutral-100 dark:bg-neutral-800">

      {/* ── Page header ── */}
      <div
        className="flex items-center justify-between px-6 py-3 flex-shrink-0 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-700"
      >
        <div className="flex items-center gap-3">
          {/* Icon */}
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: '#f4c430' }}
          >
            <Stethoscope className="w-4 h-4" style={{ color: '#1c1a17' }} />
          </div>

          {/* Title + status — explicit line-heights, no leading-none */}
          <div className="flex flex-col justify-center" style={{ gap: '3px' }}>
            <h1
              className="text-sm font-bold text-secondary-900 dark:text-white"
              style={{ fontFamily: 'Poppins, sans-serif', lineHeight: 1.2, margin: 0 }}
            >
              Health Chat
            </h1>
            <span className="flex items-center gap-1.5">
              <span
                className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                style={{ background: connStatus.dot }}
              />
              <span className="text-neutral-500 dark:text-neutral-400" style={{ fontSize: '10px', fontFamily: 'Fira Code, monospace', lineHeight: 1.2 }}>
                {connStatus.label}
              </span>
            </span>
          </div>
        </div>

        {/* Refresh */}
        <button
          {...tutorialStep("refresh", "Refresh conversations", "If updates are delayed, use Refresh to fetch the latest messages and conversation status.")}
          onClick={refreshMessages}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors
                     text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700
                     hover:bg-neutral-100 dark:hover:bg-neutral-800"
          title="Refresh all messages"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* ── Messenger layout ── */}
      <div ref={layoutRef} className={`health-chat-workspace${selectedPatientId ? ' has-selection' : ''}`} style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>

        {/* Left panel */}
        <div
          {...tutorialStep("conversations", "Find a conversation", "Use the status filters above the conversation list, then select a patient to open the thread.")}
          className="health-chat-list bg-white dark:bg-neutral-900 border-r border-neutral-200 dark:border-neutral-700"
          style={{
            width: `${listWidth}px`,
            minWidth: `${MIN_LIST_WIDTH}px`,
            maxWidth: `${MAX_LIST_WIDTH}px`,
            flexShrink: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <FilterTabs />
          <PatientList />
        </div>

        {/* Resizer */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize conversation list"
          aria-valuemin={MIN_LIST_WIDTH}
          aria-valuemax={MAX_LIST_WIDTH}
          aria-valuenow={Math.round(listWidth)}
          tabIndex={0}
          onPointerDown={handleResizeStart}
          onKeyDown={handleResizeWithKeyboard}
          className="health-chat-resizer group flex-shrink-0 bg-white dark:bg-neutral-900 focus:outline-none"
          style={{
            width: '12px',
            cursor: 'col-resize',
            display: 'flex',
            alignItems: 'stretch',
            justifyContent: 'center',
            touchAction: 'none',
          }}
        >
          <div
            className="h-full transition-colors"
            style={{
              width: '2px',
              backgroundColor: isResizing
                ? '#f4c430'
                : 'rgba(115, 115, 115, 0.45)',
            }}
          />
        </div>

        {/* Right panel */}
        <div className="health-chat-conversation" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: `${MIN_CHAT_WIDTH}px` }}>
          <ChatPanel key={activeTicketId} requestGesture={requestGesture} emitTyping={emitTyping} connectionStatus={connStatus.label} />
        </div>

      </div>
    </div>
  );
};

const HealthChatView = () => {
  const { sidebarExpanded } = useContext(SidebarContext);

  // Calculate left position based on sidebar state
  const leftPosition = sidebarExpanded ? '14rem' : '3.75rem'; // 224px when expanded, 60px when collapsed

  return (
    <HealthChatProvider>
      <style>{`
        .health-chat-shell { position: fixed; top: 3.5rem; left: ${leftPosition}; right: 0; bottom: 0; display: flex; flex-direction: column; overflow: hidden; z-index: 5; transition: left 300ms ease-in-out; }
        @media (max-width: 767px) {
          .health-chat-shell { left: 0 !important; }
          .health-chat-list { width: 100% !important; max-width: none !important; min-width: 0 !important; border-right: 0 !important; }
          .health-chat-conversation { min-width: 0 !important; width: 100%; }
          .health-chat-resizer { display: none !important; }
          .health-chat-mobile-back { display: flex !important; }
          .health-chat-header-actions { gap: 0.375rem !important; }
          .health-chat-header-actions button { padding-left: 0.625rem !important; padding-right: 0.625rem !important; }
          .health-chat-workspace.has-selection .health-chat-list { display: none !important; }
          .health-chat-workspace:not(.has-selection) .health-chat-conversation { display: none !important; }
        }
      `}</style>
      <div
        className="health-chat-shell"
      >
        <HealthChatContent />
      </div>
    </HealthChatProvider>
  );
};

export default HealthChatView;
