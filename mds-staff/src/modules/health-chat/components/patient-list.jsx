import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useHealthChat } from '../context/health-chat-store';
import PatientListItem from './patient-list-item';

const PatientList = () => {
  const {
    tickets,
    ticketsLoading,
    selectedChatId,
    selectChat,
    typingUsers,
    needsReplyChats,
    selectedFilters,
    removingPatientIds,
    conversationsHasMore,
    conversationsLoadingMore,
    loadMoreConversations,
  } = useHealthChat();

  const scrollContainerRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);

  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, []);

  // Filter tickets by effective status (expiresAt-aware)
  const visibleTickets = useMemo(() => {
    const filterStatuses = { active: ['Ongoing'], pending: ['Open'], archive: ['Closed', 'Expired'] };
    const allowedStatuses = new Set((selectedFilters || []).flatMap(f => filterStatuses[f] || []));
    const statusPriority = { Ongoing: 0, Open: 1, Expired: 2, Closed: 3 };
    return tickets.filter(ticket => {
      const effectiveStatus = ticket.status === 'Ongoing' && ticket.expiresAt && new Date(ticket.expiresAt).getTime() < now
        ? 'Expired' : ticket.status;
      return allowedStatuses.has(effectiveStatus);
    }).sort((a, b) => {
      const getStatus = (ticket) => ticket.status === 'Ongoing' && ticket.expiresAt && new Date(ticket.expiresAt).getTime() < now
        ? 'Expired' : ticket.status;
      return (statusPriority[getStatus(a)] ?? 4) - (statusPriority[getStatus(b)] ?? 4);
    });
  }, [tickets, selectedFilters, now]);

  // Track known ticket IDs to detect genuinely new entries for enter animation
  // Uses a persistent ref that only grows — IDs are never removed so re-renders
  // after status changes or re-sorting don't falsely trigger enter animations.
  const knownTicketIds = useRef(new Set());
  const [newTicketIds, setNewTicketIds] = useState(new Set());
  const isInitialLoad = useRef(true);

  useEffect(() => {
    const currentIds = new Set(visibleTickets.map(t => String(t.id)));

    // On initial load, seed the known set without animating
    if (isInitialLoad.current) {
      knownTicketIds.current = currentIds;
      isInitialLoad.current = false;
      return;
    }

    const entering = new Set();
    currentIds.forEach(id => {
      if (!knownTicketIds.current.has(id)) {
        entering.add(id);
      }
    });

    // Add new IDs to known set (never remove — prevents re-animation on re-sort)
    currentIds.forEach(id => knownTicketIds.current.add(id));

    if (entering.size > 0) {
      const start = setTimeout(() => setNewTicketIds(entering), 0);
      const end = setTimeout(() => setNewTicketIds(new Set()), 500);
      return () => { clearTimeout(start); clearTimeout(end); };
    }
  }, [visibleTickets]);

  useEffect(() => {
    const root = scrollContainerRef.current;
    const target = loadMoreSentinelRef.current;
    if (!root || !target || !conversationsHasMore) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMoreConversations();
        }
      },
      { root, rootMargin: '120px', threshold: 0 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [conversationsHasMore, loadMoreConversations]);

  if (ticketsLoading && visibleTickets.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin" style={{ color: '#d5d1cb' }} />
      </div>
    );
  }

  if (visibleTickets.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center py-12 px-6 text-center">
        {ticketsLoading ? (
          <Loader2 className="w-5 h-5 animate-spin" style={{ color: '#f4c430' }} />
        ) : (
          <p className="text-xs" style={{ color: '#a19b93' }}>
            {selectedFilters.length === 0 ? 'Select a status to show conversations.' : 'No conversations found.'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
      <style>{`
        @keyframes listSlideIn {
          from { opacity: 0; transform: translateY(-12px); max-height: 0; }
          to { opacity: 1; transform: translateY(0); max-height: 80px; }
        }
        @keyframes listSlideOut {
          from { opacity: 1; transform: translateX(0); max-height: 80px; }
          to { opacity: 0; transform: translateX(100%); max-height: 0; }
        }
      `}</style>
      {visibleTickets.map((ticket) => {
        const ticketId = String(ticket.id);
        const patientId = String(ticket.patientId);
        const isNew = newTicketIds.has(ticketId);
        const isRemoving = removingPatientIds?.has(patientId);

        return (
          <div
            key={ticket.id}
            style={isRemoving ? {
              animation: 'listSlideOut 300ms ease-in forwards',
              pointerEvents: 'none',
            } : isNew ? {
              animation: 'listSlideIn 400ms ease-out',
            } : undefined}
          >
            <PatientListItem
              ticket={ticket}
              isSelected={String(ticket.id) === String(selectedChatId)}
              isTyping={typingUsers[ticket.id]?.isTyping}
              needsReply={!!needsReplyChats[patientId]}
              hideStatus={selectedFilters.length === 1 && ['active', 'pending'].includes(selectedFilters[0])}
              onClick={() => selectChat(ticket.id)}
            />
          </div>
        );
      })}

      {conversationsHasMore && <div ref={loadMoreSentinelRef} className="h-px" aria-hidden />}

      {/* Loading indicator at bottom of list */}
      {ticketsLoading && visibleTickets.length > 0 && (
        <div className="flex items-center justify-center py-3 border-t border-neutral-100 dark:border-neutral-800">
          <Loader2 className="w-4 h-4 animate-spin text-primary-500" />
        </div>
      )}

      {conversationsLoadingMore && (
        <div className="flex items-center justify-center py-3 border-t border-neutral-100 dark:border-neutral-800">
          <Loader2 className="w-4 h-4 animate-spin text-primary-500" />
        </div>
      )}
    </div>
  );
};

export default PatientList;
