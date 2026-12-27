import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import CreateTicketForm from '../components/health-chat/CreateTicketForm';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
  colors: { neutral: {}, primary: {}, secondary: {} },
}));

test('new requests start regular and the patient must switch on urgency', () => {
  const submit = jest.fn();
  function Request() {
    const [urgent, setUrgent] = useState(false);
    return <CreateTicketForm purpose="Synthetic concern" onPurposeChange={jest.fn()}
      urgent={urgent} onUrgentChange={setUrgent} urgencyNotice="Priority review only"
      restrictionMessage={null} blocked={false} isLoading={false} error={null}
      onSubmit={() => submit(urgent)} onCancel={jest.fn()} />;
  }
  const view = render(<Request />);
  expect(view.getByText(/Send Request/)).toBeTruthy();
  expect(view.getByText('Priority review only')).toBeTruthy();
  fireEvent(view.getByLabelText('Mark as urgent'), 'valueChange', true);
  expect(submit).not.toHaveBeenCalled();
  fireEvent.press(view.getByText(/Send Urgent Request/));
  expect(submit).toHaveBeenCalledWith(true);
});
