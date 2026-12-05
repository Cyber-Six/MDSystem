import React from 'react';
import { Image } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import SecureAnnouncementImage from '../components/announcements/SecureAnnouncementImage';
import { axiosRequest } from '../core';

jest.mock('../core', () => ({ axiosRequest: { get: jest.fn() } }));
jest.mock('../context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }), colors: { neutral: {}, primary: {} } }));

test('shares a pending announcement image load and reuses it after the previews unmount', async () => {
  const get = jest.mocked(axiosRequest.get);
  const response = { data: Uint8Array.of(1, 2, 3), headers: { 'content-type': 'image/png' } };
  let finish: () => void = () => {};
  get.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(response); }));

  const previews = render(<>
    <SecureAnnouncementImage pubmat="shared-poster" />
    <SecureAnnouncementImage pubmat="shared-poster" />
  </>);
  expect(get).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  const images = screen.UNSAFE_getAllByType(Image);
  expect(images).toHaveLength(2);
  const source = images[0].props.source;
  expect(source).toBe(images[1].props.source);

  previews.unmount();
  render(<SecureAnnouncementImage pubmat="shared-poster" />);
  await waitFor(() => expect(screen.UNSAFE_getByType(Image).props.source).toBe(source));
  expect(get).toHaveBeenCalledTimes(1);
});
