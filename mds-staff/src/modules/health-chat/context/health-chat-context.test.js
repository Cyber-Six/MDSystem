import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HealthChatProvider } from './health-chat-context';
import { useHealthChat } from './health-chat-store';
import { approveTicket, getPatientConversations, getMessages, takeoverOngoingTicket } from '../health-chat-service';

jest.mock('../health-chat-service', () => ({
  getPatientConversations: jest.fn(async () => ({
    conversations: [101, 202].map(patientId => ({
      patientId, patient: { id: patientId }, latestTicket: { id: patientId, status: 'Ongoing' }, tickets: [],
    })),
    total: 2,
  })),
  getMessages: jest.fn(),
  approveTicket: jest.fn(),
  takeoverOngoingTicket: jest.fn(),
}));
jest.mock('../../../context/permissions-context', () => ({ usePermissions: () => ({ isAdmin: false }) }));
jest.mock('../../../hooks/use-staff-profile', () => ({ useStaffProfile: () => ({ profile: null }) }));

let current;
function Probe() {
  const value = useHealthChat();
  useEffect(() => { current = value; });
  return null;
}

test('ignores a previous patient response and merges a refresh with loaded history', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  let resolveFirst;
  getMessages.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce([{ id: 2, stamp: '2026-01-01T00:00:02Z' }])
    .mockResolvedValueOnce([{ id: 3, stamp: '2026-01-01T00:00:03Z' }]);
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    let first;
    await act(async () => { first = current.selectChat(101); });
    await act(async () => { await current.selectChat(202); });
    await act(async () => { resolveFirst([{ id: 1, stamp: '2026-01-01T00:00:01Z' }]); await first; });
    expect(current.messages.map(message => message.id)).toEqual([2]);
    await act(async () => { await current.refreshMessages(); });
    expect(current.messages.map(message => message.id)).toEqual([2, 3]);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('a delayed approval does not switch the selected patient', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  getMessages.mockReset().mockResolvedValue([]);
  let resolveApproval;
  approveTicket.mockReturnValueOnce(new Promise(resolve => { resolveApproval = resolve; }));
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    await act(async () => { await current.selectChat(101); });
    let approval;
    await act(async () => { approval = current.approveTicket(101); });
    await act(async () => { await current.selectChat(202); });
    await act(async () => { resolveApproval({ success: true, chat: { id: 101, patientId: 101, status: 'Ongoing' } }); await approval; });
    expect(current.selectedPatientId).toBe(202);
    expect(current.selectedTicket?.patientId).toBe(202);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('ignores an old response after leaving and returning to the same patient', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  getMessages.mockReset();
  let resolveOld;
  getMessages.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 3, stamp: '2026-01-01T00:00:03Z' }]);
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    let oldRequest;
    await act(async () => { oldRequest = current.selectChat(101); });
    await act(async () => { await current.selectChat(202); });
    await act(async () => { await current.selectChat(101); });
    await act(async () => { resolveOld([{ id: 1, stamp: '2026-01-01T00:00:01Z' }]); await oldRequest; });
    expect(current.messages.map(message => message.id)).toEqual([3]);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('a delayed takeover does not alter the newly selected patient', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  getMessages.mockReset().mockResolvedValue([]);
  let resolveTakeover;
  takeoverOngoingTicket.mockReturnValueOnce(new Promise(resolve => { resolveTakeover = resolve; }));
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    await act(async () => { await current.selectChat(101); });
    let takeover;
    await act(async () => { takeover = current.takeoverTicket(101); });
    await act(async () => { await current.selectChat(202); });
    await act(async () => { resolveTakeover({ success: true, chat: { id: 101, patientId: 101, medicalId: 77 } }); await takeover; });
    expect(current.selectedPatientId).toBe(202);
    expect(current.selectedTicket?.patientId).toBe(202);
    expect(current.selectedTicket?.medicalId).not.toBe(77);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('a session extension updates the patient conversation using its active ticket ID', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  const extendedExpiry = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const latestTicket = { id: '27', status: 'Ongoing', expiresAt };
  const history = { id: '26', status: 'Expired', expiresAt: null };
  getPatientConversations.mockResolvedValueOnce({
    conversations: [{ patientId: 101, patient: { id: 101 }, latestTicket, tickets: [latestTicket, history] }],
    total: 1,
  });
  getMessages.mockResolvedValue([]);
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    await act(async () => { await current.selectChat(101); });
    await act(async () => { current.updateTicketExpiresAt('27', extendedExpiry); });
    await act(async () => { current.updateTicketExpiresAt('27', expiresAt); });
    expect(current.selectedTicket.expiresAt).toBe(extendedExpiry);
    expect(current.selectedTicket.tickets).toEqual([
      { ...latestTicket, expiresAt: extendedExpiry }, history,
    ]);
    expect(current.conversations[0].latestTicket.expiresAt).toBe(extendedExpiry);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

test('switching requests isolates purpose, status, late loads and socket messages for one patient', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  const active = { id: '42', status: 'Ongoing', purpose: 'Second request' };
  const closed = { id: '41', status: 'Closed', purpose: 'First request' };
  const list = {
    conversations: [{ patientId: 101, patient: { id: 101 }, latestTicket: active, tickets: [active, closed] }],
    total: 1,
  };
  getPatientConversations.mockResolvedValueOnce(list).mockResolvedValueOnce(list);
  let finish;
  getMessages.mockReset()
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([{ id: 7, consultationVirtualId: 41 }])
    .mockResolvedValue([]);
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<HealthChatProvider><Probe /></HealthChatProvider>); });
    let pending;
    await act(async () => { pending = current.selectChat(101); });
    expect(getMessages).toHaveBeenCalledWith('42', 0, 50);
    await act(async () => { await current.selectChat(101, 41); });
    expect(getMessages).toHaveBeenLastCalledWith('41', 0, 50);
    await act(async () => {
      finish([{ id: 8, consultationVirtualId: 42 }]);
      await pending;
      current.addMessage(42, { id: 9, consultationVirtualId: 42 });
      await current.refreshConversationList();
    });
    expect(current.selectedTicket).toMatchObject({ status: 'Closed', purpose: 'First request' });
    expect(current.activeTicketId).toBe('41');
    expect(current.messages.map(m => m.id)).toEqual([7]);
    await act(async () => { await current.refreshMessages(); });
    expect(getMessages).toHaveBeenLastCalledWith('41', 0, 50);
    await act(async () => { await current.selectChat(101, '42'); });
    expect(current.selectedTicket.status).toBe('Ongoing');
    expect(current.messages).toEqual([]);
  } finally {
    await act(async () => { root.unmount(); });
  }
});
