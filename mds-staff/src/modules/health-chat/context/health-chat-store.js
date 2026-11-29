import { createContext, useContext } from 'react';

const HealthChatContext = createContext(null);

export function useHealthChat() {
  const context = useContext(HealthChatContext);
  if (!context) throw new Error('useHealthChat must be used within a HealthChatProvider');
  return context;
}

export default HealthChatContext;