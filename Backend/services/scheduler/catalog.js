const { CronExpressionParser } = require('cron-parser');

const { rules } = require('./automations');
const catalog = {
  ...Object.fromEntries(Object.entries(rules).map(([job, rule]) => [job, 'Notify: ' + rule.title])),
  staging: 'Remove staged uploads older than 24 hours',
  'expired-documents': 'Remove expired staff PDFs after retention',
  documents: 'Reconcile and quarantine unreferenced documents',
  chat: 'Expire inactive health chats',
  'data-quality': 'Check data quality',
  'urgent-chat': 'Escalate urgent Health Chats awaiting acknowledgement',
  appointments: 'Expire past pending appointments and mark unattended scheduled visits as no-shows',
  inventory: 'Report expired and expiring medicine stock',
  storage: 'Check media disk space',
  email: 'Check email backlog and failures',
  notifications: 'Purge up to 1,000 expired notification history rows',
  'module-activity': 'Capture module activity',
};

function nextRun(pattern, currentDate = new Date()) {
  if (pattern === null) return null;
  if (typeof pattern !== 'string' || pattern.length > 80 ||
      !/^[-0-9*/,]+( [-0-9*/,]+){4}$/.test(pattern)) throw new Error('Invalid schedule');
  return CronExpressionParser.parse(pattern, { currentDate, tz: 'Asia/Manila' }).next().toDate();
}
module.exports = { catalog, nextRun };
