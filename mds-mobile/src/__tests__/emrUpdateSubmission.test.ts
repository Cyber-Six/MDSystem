import { createEmptyFormData, submitUpdateRecord } from '../services/emr-service';
import { sendGraphQLRequest } from '../services/graphql-client';

jest.mock('../services/graphql-client', () => ({ sendGraphQLRequest: jest.fn() }));
jest.mock('../core', () => ({ axiosRequest: {} }));
jest.mock('expo-file-system/legacy', () => ({}));

const request = jest.mocked(sendGraphQLRequest);

test('dental revision saves and submits its own ticket when a medical ticket is also active', async () => {
  request.mockImplementation(async (operation) => {
    if (operation.includes('GetActiveUpdateTickets')) {
      return { getActiveUpdateTickets: [
        { id: 'medical-ticket', status: 'Pending', scope: 'Medical' },
        { id: 'dental-ticket', status: 'Revision', scope: 'Dental' },
      ] };
    }
    return {};
  });

  await expect(submitUpdateRecord(createEmptyFormData(), 'dental')).resolves.toEqual({
    success: true,
    data: { ticketId: 'dental-ticket' },
  });

  const writes = request.mock.calls.filter(([operation]) => operation.startsWith('mutation'));
  expect(writes.some(([operation]) => operation.includes('createDentalHistory'))).toBe(true);
  expect(writes.some(([operation]) => /CreateUpdateTicket|CancelUpdateTicket|createMedicalHistory/.test(operation))).toBe(false);
  for (const [operation, variables] of writes) {
    expect(operation).toContain('ticketId: $ticketId');
    expect(variables).toMatchObject({ ticketId: 'dental-ticket' });
  }
  expect(writes[writes.length - 1]?.[0]).toContain('SubmitUpdateTicket');
});
