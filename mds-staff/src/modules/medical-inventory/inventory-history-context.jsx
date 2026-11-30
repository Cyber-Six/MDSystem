import React, { createContext, useContext, useEffect, useState } from 'react';

const ReleaseHistory = createContext(null);
const transactionKey = 'mds_inventory_transactions';
const stockActions = new Set(['add', 'adjust_add', 'adjust_minus', 'transfer']);

const stockOnly = (records) => records.filter(record =>
  stockActions.has(record?.action) && record.patientId == null && record.patientName == null
);

export function readStockTransactions() {
  try {
    const raw = localStorage.getItem(transactionKey);
    if (!raw) return [];
    const records = JSON.parse(raw);
    return Array.isArray(records) ? stockOnly(records) : [];
  } catch {
    return [];
  }
}

export function saveStockTransactions(records) {
  try {
    const stock = stockOnly(records);
    if (stock.length) localStorage.setItem(transactionKey, JSON.stringify(stock));
    else localStorage.removeItem(transactionKey);
  } catch { /* Storage may be unavailable. */ }
}

function SessionHistory({ children }) {
  const state = useState([]);
  return <ReleaseHistory.Provider value={state}>{children}</ReleaseHistory.Provider>;
}

export const useReleaseHistory = () => useContext(ReleaseHistory);

export function clearLegacyPatientHistory() {
  try {
    localStorage.removeItem('mds_direct_release_history');
    saveStockTransactions(readStockTransactions());
  } catch { /* Storage may be unavailable. */ }
}

export function InventoryHistoryProvider({ children }) {
  const [session, setSession] = useState(0);

  useEffect(() => {
    const reset = () => setSession(previous => previous + 1);
    const onStorage = event => {
      if (event.key === null) return reset();
      if (event.key !== 'staff_refreshToken') return;
      // Token rotation preserves the user and device portions of the refresh token.
      const identity = value => value?.split(':', 2).join(':');
      if (identity(event.oldValue) !== identity(event.newValue)) reset();
    };
    window.addEventListener('mds:auth-changed', reset);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('mds:auth-changed', reset);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return <SessionHistory key={session}>{children}</SessionHistory>;
}
