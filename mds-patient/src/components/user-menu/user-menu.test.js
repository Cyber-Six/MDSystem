import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import UserMenu from './user-menu';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('@core/services/emr-service', () => ({ getPatientProfile: jest.fn(async () => ({ name: 'Synthetic patient', email: 'fixture@tip.edu.ph' })) }), { virtual: true });
jest.mock('@core/components/profile/profile-modal', () => () => null, { virtual: true });
jest.mock('@core/components/settings/change-password-modal', () => () => null, { virtual: true });
jest.mock('@core/components/settings/two-factor-auth-modal', () => () => null, { virtual: true });
jest.mock('@core/components/settings/login-activity-modal', () => () => null, { virtual: true });
jest.mock('@core/components/help-support/faqs-modal', () => () => null, { virtual: true });

test('About Us follows Help & Support and opens its own route', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<UserMenu themeMode="system" toggleTheme={jest.fn()} />));
    act(() => host.querySelector('[aria-label="User menu"]').click());
    const buttons = [...host.querySelectorAll('button')];
    const about = buttons.find(button => button.textContent.trim() === 'About Us');
    expect(about.previousElementSibling.textContent.trim()).toBe('Help & Support');
    act(() => about.click());
    expect(mockNavigate).toHaveBeenCalledWith('/about-us');
    expect(host.contains(about)).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    act(() => root.unmount()); host.remove(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('Help & Support opens a Gmail draft and feedback form in new tabs', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<UserMenu themeMode="system" toggleTheme={jest.fn()} />));
    act(() => host.querySelector('[aria-label="User menu"]').click());
    act(() => [...host.querySelectorAll('button')].find(button => button.textContent.trim() === 'Help & Support').click());
    const support = [...host.querySelectorAll('a')].find(link => link.textContent.trim() === 'Contact Support');
    const feedback = [...host.querySelectorAll('a')].find(link => link.textContent.trim() === 'Feedback');
    const composeUrl = new URL(support.href);
    expect(composeUrl.origin + composeUrl.pathname).toBe('https://mail.google.com/mail/');
    expect(composeUrl.searchParams.get('view')).toBe('cm');
    expect(composeUrl.searchParams.get('to')).toBe('mcjyabut@tip.edu.ph');
    expect(support.getAttribute('target')).toBe('_blank');
    expect(support.getAttribute('rel')).toBe('noopener noreferrer');
    expect(feedback.getAttribute('href')).toBe('https://forms.gle/V6Y2WCaxs8R5K73o8');
    expect(feedback.getAttribute('target')).toBe('_blank');
    expect(feedback.getAttribute('rel')).toBe('noopener noreferrer');
  } finally {
    act(() => root.unmount()); host.remove(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
