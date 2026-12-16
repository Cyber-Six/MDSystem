import React, { createContext, useContext } from 'react';

export const ActionContext = createContext(() => false);
export const useAction = () => useContext(ActionContext);

export default function ActionGate({ action, children }) {
  const can = useAction();
  return can(action) ? children : null;
}
