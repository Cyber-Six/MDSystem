import { axiosRequest } from '../../packages-core-adapter';
import {
  ALL_BRANCHES,
  BRANCH,
  TICKET_STATUS,
  approveInitialRecord,
  approveReviewedRecord,
  getStatusUpdateTickets,
  getUserUpdateTicket,
  setPersonalRecordLog,
  staffUpdateTicket,
} from './initial-record-service';

jest.mock('../../packages-core-adapter', () => ({ axiosRequest: { post: jest.fn() } }));

describe('initial record service', () => {
  beforeEach(() => jest.resetAllMocks());

  it('exports branch and ticket-status constants', () => {
    expect(ALL_BRANCHES).toEqual(Object.values(BRANCH));
    expect(TICKET_STATUS.APPROVED).toBe('Approved');
  });

  it('caches ticket lists independent of status ordering and supports force refresh', async () => {
    axiosRequest.post.mockResolvedValue({ data: { data: { getStatusUpdateTickets: [{ id: 't1' }] } } });
    await expect(getStatusUpdateTickets(['Pending', 'Revision'], BRANCH.MANILA)).resolves.toEqual([{ id: 't1' }]);
    await expect(getStatusUpdateTickets(['Revision', 'Pending'], BRANCH.MANILA)).resolves.toEqual([{ id: 't1' }]);
    expect(axiosRequest.post).toHaveBeenCalledTimes(1);
    await getStatusUpdateTickets(['Pending', 'Revision'], BRANCH.MANILA, 0, 20, { force: true });
    expect(axiosRequest.post).toHaveBeenCalledTimes(2);
  });

  it('discards an in-flight response after the staff session changes', async () => {
    localStorage.setItem('staff_refreshToken', 'synthetic-session-a');
    let resolveRequest;
    axiosRequest.post.mockImplementationOnce(() => new Promise(resolve => { resolveRequest = resolve; }));
    const pending = getStatusUpdateTickets(['Pending'], BRANCH.MANILA);
    localStorage.setItem('staff_refreshToken', 'synthetic-session-b');
    resolveRequest({ data: { data: { getStatusUpdateTickets: [{ id: 'old-ticket' }] } } });
    await expect(pending).rejects.toThrow('Staff session changed');
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getStatusUpdateTickets: [{ id: 'new-ticket' }] } } });
    await expect(getStatusUpdateTickets(['Pending'], BRANCH.MANILA)).resolves.toEqual([{ id: 'new-ticket' }]);
    localStorage.removeItem('staff_refreshToken');
  });

  it('returns individual tickets and uses null default', async () => {
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getUserUpdateTicket: { id: 't1' } } } });
    await expect(getUserUpdateTicket('p1')).resolves.toEqual({ id: 't1' });
    axiosRequest.post.mockResolvedValueOnce({ data: { data: {} } });
    await expect(getUserUpdateTicket('p1')).resolves.toBeNull();
  });

  it('queries the selected ticket even when the patient has multiple updates', async () => {
    const ticket = { id: 't1', status: 'Cancelled' };
    axiosRequest.post.mockResolvedValueOnce({ data: { data: { getUserUpdateTicket: ticket } } });
    await expect(getUserUpdateTicket('p1', 't1')).resolves.toEqual(ticket);
    expect(axiosRequest.post).toHaveBeenCalledWith('/emr/medical', expect.objectContaining({
      query: expect.stringContaining('getUserUpdateTicket(userId: $userId, ticketId: $ticketId)'),
      variables: { userId: 'p1', ticketId: 't1' },
    }));
  });

  it('updates tickets and personal logs at their corresponding endpoints', async () => {
    axiosRequest.post
      .mockResolvedValueOnce({ data: { data: { staffUpdateTicket: 'Revision' } } })
      .mockResolvedValueOnce({ data: { data: { setPersonalRecordLog: 'Approved' } } });
    await expect(staffUpdateTicket('p1', 'Revision')).resolves.toBe('Revision');
    await expect(setPersonalRecordLog('p1', 'Approved')).resolves.toBe('Approved');
    expect(axiosRequest.post.mock.calls[0][0]).toBe('/emr/medical');
    expect(axiosRequest.post.mock.calls[0][1].variables).toEqual({ userId: 'p1', status: 'Revision', notes: null });
    expect(axiosRequest.post.mock.calls[1][0]).toBe('/profile/medical');
  });

  it('shows the server conflict message when another reviewer changes the ticket', async () => {
    axiosRequest.post.mockRejectedValueOnce({
      response: { status: 409, data: { errors: [{ message: 'This request changed. Reopen it.' }] } },
    });
    await expect(staffUpdateTicket('p1', 'Rejected', 'Reason', 't1'))
      .rejects.toThrow('This request changed. Reopen it.');
  });

  it('approves the personal log before the ticket and stops on the first failure', async () => {
    axiosRequest.post
      .mockResolvedValueOnce({ data: { data: { setPersonalRecordLog: 'Approved' } } })
      .mockResolvedValueOnce({ data: { data: { staffUpdateTicket: 'Approved' } } });
    await expect(approveInitialRecord('p1')).resolves.toBe('Approved');
    expect(axiosRequest.post.mock.calls.map(([url]) => url)).toEqual(['/profile/medical', '/emr/medical']);

    axiosRequest.post.mockReset().mockResolvedValue({ data: { errors: [{ message: 'Profile failed' }] } });
    await expect(approveInitialRecord('p2')).rejects.toThrow('Profile failed');
    expect(axiosRequest.post).toHaveBeenCalledTimes(1);
  });

  it('approves a clinical update without trying to reapprove an unrelated personal log', async () => {
    axiosRequest.post.mockResolvedValue({ data: { data: { staffUpdateTicket: 'Approved' } } });
    await expect(approveReviewedRecord('p1', false)).resolves.toBe('Approved');
    expect(axiosRequest.post).toHaveBeenCalledTimes(1);
    expect(axiosRequest.post.mock.calls[0][0]).toBe('/emr/medical');
  });
});

test('requests and preserves patient types in ticket lists', async () => {
  const tickets = [{ id: 'synthetic-student', profile_type: 'Student' }, { id: 'synthetic-employee', profile_type: 'Employee' }];
  axiosRequest.post.mockResolvedValueOnce({ data: { data: { getStatusUpdateTickets: tickets } } });
  await expect(getStatusUpdateTickets(['Pending'], BRANCH.BOTH, 0, 20, { force: true })).resolves.toEqual(tickets);
  expect(axiosRequest.post.mock.lastCall[1].query).toContain('profile_type');
});
