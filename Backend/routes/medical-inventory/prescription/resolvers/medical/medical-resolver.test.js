jest.mock('../wrapper/wrapper', () => ({ Query: { _getAvailableMedicine: jest.fn(), _getPatientPrescriptions: jest.fn() }, Mutation: { _issuePrescription: jest.fn() } }));
jest.mock('../../../../../services/authorization/permit', () => ({ permissions: { prescription_allow_view: 'history', inventory_allow_prescribe: 'prescribe', inventory_allow_dispense: 'dispense' }, isMedicalPermitted: jest.fn(), isMedicalPermittedPatientBased: jest.fn(), getAuthorizedInventoryLocations: jest.fn() }));
jest.mock('../../../../../utils/logger', () => ({ warn: jest.fn() }));
const wrapper = require('../wrapper/wrapper');
const permit = require('../../../../../services/authorization/permit');
const { Query, Mutation } = require('./medical-resolver');
let context;
beforeEach(() => {
  jest.resetAllMocks();
  context = { user: { id: 9 }, res: { status: jest.fn().mockReturnThis() } };
  permit.isMedicalPermitted.mockResolvedValue({ permitted: true });
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  permit.getAuthorizedInventoryLocations.mockResolvedValue(['Casal']);
});
const cases = [
  ['getAvailableMedicine', Query, { location: 'Main', offset: 1, limit: 5 }, wrapper.Query._getAvailableMedicine],
  ['getPatientPrescriptions', Query, { patientId: 3, offset: 1, limit: 5 }, wrapper.Query._getPatientPrescriptions],
  ['issuePrescription', Mutation, { input: { patientId: 3, items: [] } }, wrapper.Mutation._issuePrescription],
];
test.each(cases)('%s rejects unauthenticated and unauthorized requests', async (name, resolvers, args, operation) => {
  await expect(resolvers[name](null, args, { res: context.res })).rejects.toThrow('Unauthorized');
  expect(permit.isMedicalPermitted).not.toHaveBeenCalled();
  expect(permit.isMedicalPermittedPatientBased).not.toHaveBeenCalled();
  permit.isMedicalPermitted.mockResolvedValue({ permitted: false });
  permit.isMedicalPermittedPatientBased.mockResolvedValue(false);
  await expect(resolvers[name](null, args, context)).rejects.toThrow('Unauthorized');
  expect(context.res.status).toHaveBeenCalledWith(401);
  expect(operation).not.toHaveBeenCalled();
});
test.each(cases)('%s forwards authorized input and propagates dependency failures', async (name, resolvers, args, operation) => {
  operation.mockResolvedValueOnce({ id: 17 }).mockRejectedValueOnce(new Error('database unavailable'));
  await expect(resolvers[name](null, args, context)).resolves.toEqual({ id: 17 });
  const forwarded = name === 'issuePrescription' ? { ...args, issuedBy: 9, locations: ['Casal'] } : args;
  expect(operation).toHaveBeenCalledWith(null, forwarded, context);
  if (name === 'getAvailableMedicine') expect(permit.isMedicalPermitted).toHaveBeenCalledWith(9, 'prescribe');
  else expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(9, name === 'issuePrescription' ? 'prescribe' : 'history', 3, false);
  await expect(resolvers[name](null, args, context)).rejects.toThrow('database unavailable');
});
test.each([null, { batchId: '1', quantity: 1 }, { batchId: 1, quantity: 1.5 }, { batchId: 1, quantity: 0 }, { batchId: 1, quantity: -2 }])('rejects malformed prescription item %j', async item => {
  await expect(Mutation.issuePrescription(null, { input: { patientId: 3, items: [item] } }, context)).rejects.toThrow('valid batchId and positive quantity');
  expect(context.res.status).toHaveBeenCalledWith(400);
  expect(wrapper.Mutation._issuePrescription).not.toHaveBeenCalled();
});
test('dispensing requires prescription clinic scope as well as patient permission', async () => {
  const input = { patientId: 3, items: [{ batchId: 2, quantity: 1 }] };
  permit.getAuthorizedInventoryLocations.mockResolvedValue([]);
  await expect(Mutation.issuePrescription(null, { input }, context)).rejects.toThrow('Unauthorized');
  expect(permit.getAuthorizedInventoryLocations).toHaveBeenCalledWith(9, 'prescribe');
  expect(wrapper.Mutation._issuePrescription).not.toHaveBeenCalled();
});

test('filling an approved medicine request requires the separate dispense permission', async () => {
  const linkedRequest = { patientId: 3, requestId: 77, items: [{ batchId: 2, quantity: 1 }] };
  wrapper.Mutation._issuePrescription.mockResolvedValueOnce({ id: 19 });
  await expect(Mutation.issuePrescription(null, { input: linkedRequest }, context)).resolves.toEqual({ id: 19 });
  expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(9, 'dispense', 3, false);
  expect(permit.getAuthorizedInventoryLocations).toHaveBeenCalledWith(9, 'dispense');
});
