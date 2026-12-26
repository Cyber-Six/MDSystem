import { ActionContext } from '../../../context/action-gate';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import AnnouncementManagement from './announcement-management';
import { fetchAllAnnouncementsAdmin, fetchAnnouncementById } from '../announcement-service';
import { axiosRequest } from '../../../packages-core-adapter';

jest.mock('../announcement-service', () => ({
  fetchAllAnnouncementsAdmin: jest.fn(),
  fetchAnnouncementById: jest.fn(),
  createAnnouncement: jest.fn(),
  updateAnnouncement: jest.fn(),
  deleteAnnouncement: jest.fn(),
  uploadPubmat: jest.fn(),
}));
jest.mock('../../../packages-core-adapter', () => ({ axiosRequest: { get: jest.fn() } }));
jest.mock('../../../context/permissions-context', () => ({
  usePermissions: () => ({ branch: 'Both', isAdmin: true }),
}));

// Expired and inactive: listed for staff, but not served by GET /announcement/:id.
const hidden = {
  id: 4,
  label: 'Old clinic advisory',
  description: 'Clinic hours changed.',
  pubmat: null,
  isActive: false,
  location: 'Manila',
  created_at: '2026-01-05T00:00:00.000Z',
  viewableUntil: '2026-01-06T00:00:00.000Z',
};

let root;
let container;
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  root = createRoot(container);
  fetchAllAnnouncementsAdmin.mockResolvedValue({ data: [hidden] });
  axiosRequest.get.mockImplementation(url => {
    if (url === '/media/upload-limit') return Promise.resolve({ data: { fileSizeMB: 5 } });
    return Promise.resolve({ data: new Blob([], { type: 'image/png' }) });
  });
});
afterEach(() => {
  act(() => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  jest.clearAllMocks();
});

const click = (selector) => act(async () => container.querySelector(selector).click());

test('moves a published announcement to Expired when its deadline arrives', async () => {
  jest.useFakeTimers();
  const deadline = Date.now() + 1000;
  fetchAllAnnouncementsAdmin.mockResolvedValue({
    data: [{ ...hidden, isActive: true, viewableUntil: new Date(deadline).toISOString() }],
  });
  try {
    await act(async () => root.render(<ActionContext.Provider value={() => true}><AnnouncementManagement /></ActionContext.Provider>));
    await click('button[aria-expanded]');
    const details = () => container.querySelector('#announcement-details-4').textContent;
    expect(details()).toContain('Published');
    act(() => jest.advanceTimersByTime(1000));
    expect(details()).toContain('Expired');
  } finally {
    jest.useRealTimers();
  }
});

test('expands and edits from the list data without fetching the announcement again', async () => {
  await act(async () => root.render(<ActionContext.Provider value={() => true}><AnnouncementManagement /></ActionContext.Provider>));

  await click('button[aria-expanded]');
  expect(container.querySelector('#announcement-details-4').textContent).toContain('Clinic hours changed.');

  await click('button[aria-label="Edit Old clinic advisory"]');
  expect(container.querySelector('#announcement-title').value).toBe('Old clinic advisory');
  expect(container.querySelector('#announcement-description').value).toBe('Clinic hours changed.');

  expect(fetchAnnouncementById).not.toHaveBeenCalled();
});

test('the list, editor and lightbox share one saved poster download', async () => {
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:synthetic-poster');
  fetchAllAnnouncementsAdmin.mockResolvedValue({ data: [{ ...hidden, pubmat: 'synthetic-poster' }] });

  try {
    await act(async () => root.render(<ActionContext.Provider value={() => true}><AnnouncementManagement /></ActionContext.Provider>));
    await click('button[aria-expanded]');
    await click('button[aria-label="Edit Old clinic advisory"]');
    const preview = 'img[alt="Current announcement image"]';
    expect(container.querySelector(preview).src).toBe('blob:synthetic-poster');
    await click(preview);
    expect(container.querySelector('img[alt="Enlarged preview"]').src).toBe('blob:synthetic-poster');
    expect(axiosRequest.get.mock.calls.filter(([url]) => url !== '/media/upload-limit')).toHaveLength(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  } finally {
    URL.createObjectURL = createObjectURL;
  }
});

test('staff with the list grant see announcements without edit and delete controls', async () => {
  const can = action => action === 'announcement_allow_view';
  await act(async () => root.render(
    <ActionContext.Provider value={can}><AnnouncementManagement /></ActionContext.Provider>
  ));
  await click('button[aria-expanded]');
  expect(container.querySelector('#announcement-details-4')).not.toBeNull();
  expect(container.querySelector('button[aria-label="Edit Old clinic advisory"]')).toBeNull();
  expect(container.querySelector('button[aria-label="Delete Old clinic advisory"]')).toBeNull();
});
