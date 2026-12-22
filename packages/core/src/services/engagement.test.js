import { engagementSession } from './engagement';

test('sends only task identity, version and response, then reads back the latest state', async () => {
  const api = { post: jest.fn(), get: jest.fn().mockResolvedValue({data:{tasks:[],visits:[]}}) };
  const render = jest.fn();
  const session = engagementSession(api,render);
  await session.respond({ id:5, version:3, privateField:true }, 'Declined');
  expect(api.post).toHaveBeenCalledWith('/engagement/respond',{ id:5,version:3,response:'Declined' });
  expect(api.get).toHaveBeenCalledWith('/engagement/mine');
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({notice:'Response saved.',busy:false}));
});

test('deduplicates submissions and clears stale data on conflict', async () => {
  const api = { post:jest.fn().mockRejectedValue({ response:{status:409} }) };
  const render = jest.fn();
  const session = engagementSession(api,render);
  const rate = () => session.rate({ id:9,source:'ticket' },5,'Communication');
  await Promise.all([rate(),rate()]);
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ visits:[], error:expect.stringContaining('Refresh') }));
});

test('ignores late responses after leaving the screen',async () => {
  const render = jest.fn();
  const session = engagementSession({get:async () => ({data:{tasks:[],visits:[]}})},render);
  const promise = session.refresh();
  session.stop();
  await promise;
  expect(render).toHaveBeenCalledTimes(1);
});

test('handles old servers returning a web fallback instead of a task list',async () => {
  const render = jest.fn();
  await engagementSession({get:async () => ({data:'<html>'})},render).refresh();
  expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ tasks:[], error:expect.any(String) }));
});
