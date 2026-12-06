import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { RecordStatusProvider, useRecordStatus } from '../context/RecordStatusContext';
import { checkInitialRecordStatus } from '../services/emr-service';

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: true, isLoading: false }) }));
jest.mock('../services/emr-service', () => ({ checkInitialRecordStatus: jest.fn() }));

test('a silent refresh updates the ticket and preserves existing state if the request fails', async () => {
  const check = jest.mocked(checkInitialRecordStatus);
  check.mockResolvedValueOnce({ needsInitialRecord: true, status: 'Pending', credentialStatus: 'Unverified' });
  const { result, unmount } = renderHook(() => useRecordStatus(), { wrapper: ({ children }) => <RecordStatusProvider>{children}</RecordStatusProvider> });
  try {
    await waitFor(() => expect(result.current.recordStatus?.status).toBe('Pending'));
    check.mockResolvedValueOnce({ needsInitialRecord: true, status: 'Revision', credentialStatus: 'Unverified' });
    await act(async () => result.current.refreshRecordStatus(true));
    expect(result.current.recordStatus?.status).toBe('Revision');
    expect(result.current.isRecordLoading).toBe(false);
    check.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.refreshRecordStatus(true));
    expect(result.current.recordStatus?.status).toBe('Revision');
    expect(check).toHaveBeenLastCalledWith({ requireComplete: true });
  } finally { unmount(); }
});
