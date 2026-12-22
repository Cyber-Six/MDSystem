const { config,deliver } = require('./security-exporter');
const env = {SOC_SITE:'test',SOC_TOKEN:'x'.repeat(32),SOC_ENDPOINT:'https://example.invalid/feed'};
test.each([
  ['SOC_ENDPOINT','http://example.invalid'],['SOC_ENDPOINT','https://example.invalid/?secret=test'],
  ['SOC_TOKEN','short'],['SOC_ACTOR_KEY',env.SOC_TOKEN],['SOC_BATCH_SIZE','501'],
  ['SOC_INTERVAL_SECONDS','0'],['SOC_CATEGORIES','raw'],['SOC_MIN_SEVERITY','test'],
])('rejects invalid %s', (key,value) => expect(()=>config({...env,[key]:value})).toThrow());
test('posts a batch without following redirects and requires acceptance',async () => {
  const send = jest.fn().mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:false});
  const settings = config(env);
  await deliver([{}],settings,send);
  expect(send.mock.calls[0][1]).toMatchObject({method:'POST',redirect:'error',
    headers:{authorization:'Bearer '+env.SOC_TOKEN},body:'{"events":[{}]}'});
  await expect(deliver([],settings,send)).rejects.toThrow('Delivery rejected');
});
