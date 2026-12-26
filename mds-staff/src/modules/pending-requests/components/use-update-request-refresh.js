import { useCallback, useEffect } from 'react';
import { useStaffNotifications } from '../../notification/notification-context';
import { getUserUpdateTicket, TICKET_STATUS } from '../initial-record-service';
import useRequestRefresh from './use-request-refresh';

function isCancellableUpdate(ticket) {
  return ticket?.is_initial === false && [
    TICKET_STATUS.PENDING,
    TICKET_STATUS.REVISION,
    TICKET_STATUS.REVISION_SUBMITTED,
  ].includes(ticket.status);
}

export default function useUpdateRequestRefresh(refresh, selectedTicket, setSelectedTicket) {
  const { subscribe } = useStaffNotifications();

  useEffect(() => subscribe('updateTicket', (event) => {
    if (event?.status === TICKET_STATUS.CANCELLED && event.ticketId != null) {
      setSelectedTicket((current) =>
        isCancellableUpdate(current) && String(current.id) === String(event.ticketId) ? null : current);
    }
    refresh({ force: true });
  }), [subscribe, refresh, setSelectedTicket]);

  const checkCancellation = useCallback(async (onConfirmed) => {
    if (!isCancellableUpdate(selectedTicket)) return;
    const latest = await getUserUpdateTicket(selectedTicket.patientId, selectedTicket.id).catch(() => null);
    if (latest?.status !== TICKET_STATUS.CANCELLED || String(latest.id) !== String(selectedTicket.id)) return;
    onConfirmed?.();
    setSelectedTicket((current) => current === selectedTicket ? null : current);
  }, [selectedTicket, setSelectedTicket]);

  useEffect(() => {
    let active = true;
    checkCancellation(() => {
      if (active) refresh({ force: true, silent: true });
    });
    return () => { active = false; };
  }, [checkCancellation, refresh]);

  const refreshQueueAndReview = useCallback((options) => {
    refresh(options);
    checkCancellation();
  }, [refresh, checkCancellation]);

  useRequestRefresh(refreshQueueAndReview);
}
