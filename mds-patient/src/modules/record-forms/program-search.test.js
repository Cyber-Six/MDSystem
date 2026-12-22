import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { axiosRequest } from '../../packages-core-adapter';
import ProgramSearch from './program-search';

jest.mock('../../packages-core-adapter', () => ({
  axiosRequest: { get: jest.fn(async () => ({ data: { requests: [] } })), post: jest.fn() },
}));
jest.mock('../../services/emr-service', () => ({
  searchEmployeeCatalog: jest.fn(async () => []), searchStudentProgram: jest.fn(async () => []),
}));

test.each(['department', 'position', 'program'])('a missing %s can be requested even when request history is unavailable', async kind => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  axiosRequest.get.mockRejectedValueOnce(new Error('History unavailable'));
  const el = document.createElement('div');
  const root = createRoot(el);
  const onChange = jest.fn();
  try {
    await act(async () => root.render(<ProgramSearch kind={kind} label={kind} onChange={onChange} />));
    const input = el.querySelector('input');
    expect(input.placeholder).toBe(`Type to search for your ${kind}...`);
    expect(el.textContent).toContain(`If your ${kind} isn’t listed, please contact the clinic staff`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Synthetic');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => jest.advanceTimersByTimeAsync(301));
    expect(axiosRequest.get).toHaveBeenCalledWith('/documents/catalog-requests');
    expect(el.textContent).not.toContain('Request history unavailable');
    await act(async () => el.querySelector('button').click());
    expect(axiosRequest.post).toHaveBeenCalledWith('/documents/catalog-requests', { name: 'Synthetic', kind: kind + 's' });
    expect(onChange.mock.calls.every(([item]) => item === null)).toBe(true);
    expect(el.textContent).toContain('Request submitted');
  } finally {
    act(() => root.unmount());
    jest.useRealTimers();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
