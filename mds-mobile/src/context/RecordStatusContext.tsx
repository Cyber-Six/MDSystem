/**
 * RecordStatusContext — Gates the app on initial record / pending-approval status.
 *
 * After login, fetches checkInitialRecordStatus() and exposes:
 *   - recordStatus: the full RecordStatus result
 *   - isRecordLoading: true while the check runs
 *   - refreshRecordStatus(): re-fetch (e.g. after submitting the form)
 *
 * Screens use `useRecordStatus()` to conditionally show a blocking overlay.
 */

import React, { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import { AppState } from 'react-native';
import { checkInitialRecordStatus, type RecordStatus } from '../services/emr-service';
import { useAuth } from './AuthContext';

interface RecordStatusContextType {
  recordStatus: RecordStatus | null;
  isRecordLoading: boolean;
  refreshRecordStatus: (silent?: boolean) => Promise<void>;
}

const RecordStatusContext = createContext<RecordStatusContextType | undefined>(undefined);

export const RecordStatusProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const [recordStatus, setRecordStatus] = useState<RecordStatus | null>(null);
  const [isRecordLoading, setIsRecordLoading] = useState(true);
  const requestGeneration = useRef(0);

  const refreshRecordStatus = useCallback(async (silent = false) => {
    const request = ++requestGeneration.current;
    if (!silent) setIsRecordLoading(true);
    try {
      const result = await checkInitialRecordStatus({ requireComplete: silent });
      if (request === requestGeneration.current) setRecordStatus(result);
    } catch {
      // If check fails, assume OK to avoid locking user out
      if (!silent && request === requestGeneration.current) setRecordStatus({ needsInitialRecord: false, status: null });
    } finally {
      if (!silent) setIsRecordLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthLoading) {
      setIsRecordLoading(true);
      return;
    }

    if (isAuthenticated) {
      refreshRecordStatus();
    } else {
      requestGeneration.current += 1;
      setRecordStatus(null);
      setIsRecordLoading(false);
    }
  }, [isAuthLoading, isAuthenticated, refreshRecordStatus]);

  useEffect(() => {
    if (!isAuthenticated || !recordStatus?.needsInitialRecord || !['Pending', 'RevisionSubmitted'].includes(recordStatus.status || '')) return;
    const refresh = () => { if (AppState.currentState === 'active') void refreshRecordStatus(true); };
    const timer = setInterval(refresh, 30000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refreshRecordStatus(true); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [isAuthenticated, recordStatus?.needsInitialRecord, recordStatus?.status, refreshRecordStatus]);

  return (
    <RecordStatusContext.Provider value={{ recordStatus, isRecordLoading, refreshRecordStatus }}>
      {children}
    </RecordStatusContext.Provider>
  );
};

export const useRecordStatus = (): RecordStatusContextType => {
  const context = useContext(RecordStatusContext);
  if (context === undefined) {
    throw new Error('useRecordStatus must be used within a RecordStatusProvider');
  }
  return context;
};
