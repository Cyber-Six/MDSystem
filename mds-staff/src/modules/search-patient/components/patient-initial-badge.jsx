import AccountAvatar from '../../../components/profile/account-avatar';
import React from 'react';

const SIZE_CLASSES = {
  sm: 'h-5 w-5 text-[10px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-12 w-12 text-sm',
};

export default function PatientInitialBadge({ userId, size = 'md', className = '' }) {
  return (
    <span className={`inline-flex shrink-0 rounded-full ring-1 ring-black/5 dark:ring-white/10 ${SIZE_CLASSES[size]} ${className}`}>
      <AccountAvatar userId={userId} />
    </span>
  );
}
