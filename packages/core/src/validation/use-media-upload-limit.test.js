import { createUseMediaUploadLimit, formatMediaUploadLimit, useMediaUploadLimit } from './use-media-upload-limit';

test('loads a valid limit and ignores updates after unmount', async () => {
  let cleanup;
  const setLimit = jest.fn();
  const hooks = {
    useState: () => [null, setLimit],
    useEffect: effect => { cleanup = effect(); },
  };
  const request = { get: jest.fn().mockResolvedValue({ data: { fileSizeMB: 7 } }) };
  const useLimit = createUseMediaUploadLimit(hooks);
  expect(useLimit(request)).toBeNull();
  await Promise.resolve();
  expect(setLimit).toHaveBeenCalledWith(7);
  cleanup();
  const pending = {};
  request.get.mockReturnValue(new Promise(resolve => { pending.resolve = resolve; }));
  useLimit(request);
  cleanup();
  pending.resolve({ data: { fileSizeMB: 9 } });
  await Promise.resolve();
  expect(setLimit).toHaveBeenCalledTimes(1);
});

test.each([{}, { fileSizeMB: 0 }, { fileSizeMB: 1.5 }])('ignores invalid response %j', async data => {
  const setLimit = jest.fn();
  createUseMediaUploadLimit({
    useState: () => [null, setLimit],
    useEffect: effect => effect(),
  })({ get: () => Promise.resolve({ data }) });
  await Promise.resolve();
  expect(setLimit).not.toHaveBeenCalled();
});

test('handles a failed request and formats the displayed limit', async () => {
  const setLimit = jest.fn();
  createUseMediaUploadLimit({
    useState: () => [null, setLimit],
    useEffect: effect => effect(),
  })({ get: () => Promise.reject(new Error('offline')) });
  await Promise.resolve();
  await Promise.resolve();
  expect(setLimit).not.toHaveBeenCalled();
  expect(formatMediaUploadLimit(null)).toBe('');
  expect(formatMediaUploadLimit(7)).toContain('Max 7 MB per file');
  expect(useMediaUploadLimit).toEqual(expect.any(Function));
});
