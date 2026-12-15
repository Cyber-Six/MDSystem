jest.mock('../redis', () => ({ rateLimitIP: jest.fn() }));
const express = require('express');
const request = require('supertest');
const { buildSchema, parse, validate } = require('graphql');
const { graphqlHTTP, boundedOperation } = require('./graphql-guard');
const { rateLimitIP } = require('../redis');

const schema = buildSchema('type Query { ping: String node: Query }');

test('counts aliases and expanded fragments and rejects excessive nesting', () => {
  expect(validate(schema, parse('{ ping node { ping } }'), [boundedOperation])).toEqual([]);
  const aliases = Array.from({ length: 126 }, (_, index) => 'alias' + index + ': ping').join(' ');
  expect(validate(schema, parse('{ left: node { ...wide } right: node { ...wide } } fragment wide on Query { ' + aliases + ' }'), [boundedOperation])).toHaveLength(1);
  const nested = '{ ' + 'node { '.repeat(15) + ' ping ' + '}'.repeat(16);
  expect(validate(schema, parse(nested), [boundedOperation])).toHaveLength(1);
});

test('charges the account and rejects an over-budget request before execution', async () => {
  const app = express();
  const rootValue = { ping: jest.fn(() => 'pong') };
  app.use(express.json());
  app.use('/graphql', (req, _res, next) => { req.user = { id: 7 }; next(); }, graphqlHTTP(() => ({ schema, rootValue })));
  rateLimitIP.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

  await request(app).post('/graphql').send({ query: '{ ping }' }).expect(429).expect('Retry-After', '60');
  expect(rootValue.ping).not.toHaveBeenCalled();
  expect(rateLimitIP).toHaveBeenCalledWith('7', 'graphql-account', 120, 60);
  const res = await request(app).post('/graphql').send({ query: '{ ping }' }).expect(200);
  expect(res.body.data).toEqual({ ping: 'pong' });
});
