const { AsyncLocalStorage } = require('node:async_hooks');
const { randomUUID, createHmac } = require('node:crypto');
const context = new AsyncLocalStorage();
const currentContext = () => context.getStore() || {};

function authenticatedSession({ role, sid }) {
  const scope = context.getStore();
  const key = process.env.LOG_CORRELATION_KEY;
  if (scope && key?.length >= 32 && typeof sid === 'string' && sid) {
    scope.loginRef = createHmac('sha256', key).update(role + ':' + sid).digest('hex').slice(0, 32);
  }
}

function scheduleContext(runId, fn) {
  return context.run({ service: 'scheduler', requestId: randomUUID(), runId }, fn);
}

function requestContext(service) {
  return (_req, res, next) => {
    const scope = { service, requestId: randomUUID() };
    res.setHeader('X-Request-Id', scope.requestId);
    if (process.env.LOG_HTTP === 'true') {
      const start = performance.now();
      res.once('close', () => context.run(scope, () => {
        require('./logger').info('http.finished', {
          status: res.writableFinished ? res.statusCode : 'aborted',
          durationMs: Math.round(performance.now() - start),
        });
      }));
    }
    return context.run(scope, next);
  };
}

function emailContext(job, fn) {
  const scope = { service: 'email-worker' };
  if (/^\d{1,20}$/.test(job?.id)) scope.jobId = String(job.id);
  const id = job?.data?.requestId;
  if (typeof id === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) scope.requestId = id;
  return context.run(scope, fn);
}

module.exports = { currentContext, requestContext, emailContext, authenticatedSession, scheduleContext };
