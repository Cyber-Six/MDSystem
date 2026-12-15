jest.mock('./jwtProtect', () => ({ jwtProtect: jest.fn(() => jest.fn()) }));
jest.mock('./ratelimiter', () => ({ ipRateLimiter: jest.fn(() => jest.fn()) }));
jest.mock('../redis', () => ({ getClient: jest.fn(), rateLimitIP: jest.fn() }));

const { jwtProtect } = require('./jwtProtect');
const { rateLimitIP, getClient } = require('../redis');

const response = () => ({ sendStatus: jest.fn(), status: jest.fn().mockReturnThis(), set: jest.fn().mockReturnThis(), json: jest.fn() });

test('requires portal authentication and rejects a staff path on the patient server before forwarding', async () => {
  const [, , forward] = require("./chatbotProxy").protectedChatbotProxy('patient');
  const res = response();
  await forward({ path: '/staff/messages', user: { id: 7 } }, res);
  expect(jwtProtect).toHaveBeenCalledWith('patient');
  expect(res.sendStatus).toHaveBeenCalledWith(403);
  expect(getClient).not.toHaveBeenCalled();
});

test('rejects a request above the authenticated account quota before acquiring a slot', async () => {
  rateLimitIP.mockResolvedValueOnce(true);
  const [, , forward] = require("./chatbotProxy").protectedChatbotProxy('medical');
  const res = response();
  await forward({ path: '/staff/messages', user: { id: 7 } }, res);
  expect(rateLimitIP).toHaveBeenCalledWith('7', 'chatbot-user', 20, 60);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(getClient).not.toHaveBeenCalled();
});
