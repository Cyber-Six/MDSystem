import React from 'react';

// Stroke tooth icon in the same style as the sidebar (lucide) icons
const ToothIcon = ({ className }) => (
  <svg className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 3C4.8 3 3 4.8 3 7.2c0 2.3.9 3.8 1.6 5.3.6 1.4.8 3.3 1.1 5.2.3 1.9.8 3.3 1.9 3.3 1.3 0 1.6-1.6 2-3.4.3-1.4.7-2.6 2.4-2.6s2.1 1.2 2.4 2.6c.4 1.8.7 3.4 2 3.4 1.1 0 1.6-1.4 1.9-3.3.3-1.9.5-3.8 1.1-5.2.7-1.5 1.6-3 1.6-5.3C21 4.8 19.2 3 17 3c-1.9 0-3 1-5 1S8.9 3 7 3z" />
  </svg>
);

export default ToothIcon;
