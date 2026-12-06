import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ContactSupportModal from './contact-support-modal';
import FeedbackModal from './feedback-modal';

jest.mock('@core/components/modals/modal', () => ({ isOpen, children }) => isOpen ? <div>{children}</div> : null, { virtual: true });

test.each([['support', ContactSupportModal, 'Submit Request'], ['feedback', FeedbackModal, 'Submit Feedback']])('%s makes unavailable submission clear and does not silently close', async (_, Component, buttonText) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const onClose = jest.fn();
  try {
    await act(async () => root.render(<Component isOpen onClose={onClose} />));
    expect(host.textContent).toContain('This form does not send messages.');
    const submit = [...host.querySelectorAll('button')].find(button => button.textContent.trim() === buttonText);
    expect(submit.disabled).toBe(true);
    act(() => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(onClose).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount()); host.remove(); delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
