import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import ChatInput from '../components/health-chat/ChatInput';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
  colors: { neutral: {}, primary: {}, secondary: {} },
}));

test('patient can insert consecutive emoji without reopening the picker', () => {
  function Composer() {
    const [text, setText] = useState('Good day');
    return <ChatInput ticketStatus="Ongoing" inputValue={text} isLoading={false}
      isSocketConnected onChangeText={setText} onSend={() => {}} />;
  }
  const view = render(<Composer />);
  fireEvent(view.getByDisplayValue('Good day'), 'selectionChange', {
    nativeEvent: { selection: { start: 4, end: 4 } },
  });
  fireEvent.press(view.getByLabelText('Insert emoji'));
  fireEvent.press(view.getByText('❤️'));
  fireEvent.press(view.getByText('😊'));
  expect(view.getByDisplayValue('Good❤️😊 day')).toBeTruthy();
  fireEvent.press(view.getByLabelText('Insert emoji'));
  expect(view.queryByText('😊')).toBeNull();
});
