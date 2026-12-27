const { project,allowed } = require('./security-events');
const base = { event_id:require('node:crypto').randomUUID(),occurred:new Date(),source:'audit',actor:17 };
const settings = {site:'test',minimum:'warning',categories:['access']};
test('only closed labels and optional pseudonyms cross the boundary', () => {
  const row = {...base,event_type:'PATIENT_RECORD_ACCESS',action:'private',details:'private',
    request_ref:[base.event_id],login_ref:'private'};
  const result = project(row,settings);
  expect(result.action).toBe('record_activity');
  expect(JSON.stringify(result)).not.toContain('private');
  expect(result.actorReference).toBeUndefined();
  expect(result.requestId).toBeUndefined();
  const keyed = {...settings,actorKey:'x'.repeat(32)};
  expect(project(row,keyed).actorReference).not.toEqual(project(row,{...keyed,site:'other'}).actorReference);
  expect(project({...row,missing:true},settings)).toBeNull();
});
test('filters categories and severity independently', () => {
  const event = project({...base,event_type:'ADMIN_TRANSFER_FAILED'},settings);
  expect(event).toMatchObject({severity:'high',outcome:'failure'});
  expect(allowed(event,settings)).toBe(true);
  expect(allowed({...event,severity:'info'},settings)).toBe(false);
  expect(allowed({...event,category:'records'},settings)).toBe(false);
});

test.each(['HEALTHCHAT_PRIORITY_RAISE', 'HEALTHCHAT_PRIORITY_ACKNOWLEDGE', 'HEALTHCHAT_PRIORITY_CLEAR',
  'SUSPEND_CHAT_REQUESTS', 'RESTORE_CHAT_REQUESTS'])('exports %s with no clinical content', action => {
  const event = project({ ...base, event_type: 'HEALTHCHAT_MANAGEMENT', action, details: 'private' }, settings);
  expect(event).toMatchObject({ category: 'chat', action: action.toLowerCase() });
  expect(JSON.stringify(event)).not.toContain('private');
});
