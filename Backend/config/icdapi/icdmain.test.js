jest.mock('./icddb.js', () => ({ getIcdToTitle: jest.fn(), getTitleToIcd: jest.fn(), createICDLookup: jest.fn(), updateICDLookup: jest.fn(), getICDLookupById: jest.fn() }));
jest.mock('./icdapi.js', () => ({ icdFetch: jest.fn(), titleToicdCode: jest.fn(), icdCodeToTitle: jest.fn() }));

const db = require('./icddb.js');
const api = require('./icdapi.js');
const { GetIcd, GetTitle } = require('./icdmain.js');

beforeEach(() => jest.resetAllMocks());

test('returns an empty list when a title or code has no match', async () => {
  db.getTitleToIcd.mockResolvedValue([]);
  db.getIcdToTitle.mockResolvedValue([]);
  api.titleToicdCode.mockResolvedValue([]);
  api.icdCodeToTitle.mockResolvedValue(null);
  await expect(GetIcd('unknown')).resolves.toEqual([]);
  await expect(GetTitle('unknown')).resolves.toEqual([]);
});

test('skips incomplete search results and propagates lookup failures', async () => {
  db.getTitleToIcd.mockResolvedValue([]);
  api.titleToicdCode.mockResolvedValue([{ title: 'Incomplete' }]);
  await expect(GetIcd('incomplete')).resolves.toEqual([]);
  api.titleToicdCode.mockRejectedValue(new Error('unavailable'));
  await expect(GetIcd('offline')).rejects.toThrow('unavailable');
});
