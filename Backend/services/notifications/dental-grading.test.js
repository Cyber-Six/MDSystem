jest.mock('../../config/query.js', () => ({ query: jest.fn() }));
jest.mock('../../utils/logger.js', () => ({ info: jest.fn(), error: jest.fn() }));
jest.mock('../../config/sockets', () => ({ notifyUser: jest.fn().mockResolvedValue('socket') }));

const db = require('../../config/query.js');
const { notifyUser } = require('../../config/sockets');
const { notifyDentalGradingCompletion } = require('./dental-grading.js');

test('sends a recommendation summary after dental grading', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ first_name: 'Test', last_name: 'Dentist' }] });
  await notifyDentalGradingCompletion({
    patientId: 8,
    staffUserId: 5,
    dentalRecordId: 21,
    toothPlacements: [{ toothIndex: 16, legend: 'DUE_EXTRACTION' }, { toothIndex: 17, legend: 'PRESENT' }],
  });

  expect(notifyUser).toHaveBeenCalledWith(
    '8', 'staff:notification', expect.objectContaining({
      type: 'dental_grading_completed',
      recordId: '21',
      recommendations: ['Tooth extraction - Tooth 16'],
    }),
    expect.objectContaining({ title: 'Dental Grading Completed' }),
    { moduleKey: 'emr' },
  );
});
