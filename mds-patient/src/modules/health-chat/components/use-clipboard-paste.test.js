import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useClipboardPaste } from './use-clipboard-paste';
import { uploadFile } from '../health-chat-service';

jest.mock('../health-chat-service', () => ({ uploadFile: jest.fn() }));

test('stages a pasted image and returns its metadata', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  uploadFile.mockResolvedValueOnce('synthetic-file-id');
  const onFileStaged = jest.fn();
  let handler;
  function Probe() {
    const { handlePaste } = useClipboardPaste({ onFileStaged });
    useEffect(() => { handler = handlePaste; });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => { root.render(<Probe />); });
    const file = new File(['image'], 'synthetic.png', { type: 'image/png' });
    const event = { preventDefault: jest.fn(), clipboardData: { items: [{ kind: 'file', getAsFile: () => file }] } };
    await act(async () => { handler(event); await Promise.resolve(); await Promise.resolve(); });
    expect(event.preventDefault).toHaveBeenCalled();
    expect(uploadFile).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/png' }));
    expect(onFileStaged).toHaveBeenCalledWith(expect.objectContaining({ fileId: 'synthetic-file-id', fileType: 'image/png' }));
  } finally {
    await act(async () => { root.unmount(); });
  }
});
