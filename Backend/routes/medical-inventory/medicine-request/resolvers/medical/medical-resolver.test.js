jest.mock('../wrapper/wrapper.js', () => ({ Query: { _getAvailableMedicine: jest.fn(), _getMedicineRequestById: jest.fn(), _getMedicineRequests: jest.fn(), _getAllMedicineRequests: jest.fn() }, Mutation: { _setStatusMedicineRequest: jest.fn() } }));
jest.mock('../../../../../services/authorization/permit.js', () => ({ permissions: { medicine_request_allow_view: 'VIEW', medicine_request_allow_cancel: 'CANCEL', medicine_request_allow_revise: 'REVISE', medicine_request_allow_approve: 'APPROVE_REQUESTS' }, getAuthorizedInventoryLocations: jest.fn(), isMedicalPermittedPatientBased: jest.fn() }));
jest.mock('../../../../../utils/logger.js', () => ({ warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../../../config/sockets', () => ({ isConnectedAnywhere: jest.fn(), emitToUserWithAck: jest.fn(), notifyUser: jest.fn() }));
jest.mock('../../../../../services/email/emailservice.js', () => ({ enqueueNotificationEmail: jest.fn() }));
jest.mock('../../../../../config/query.js', () => ({ findEmailByUserId: jest.fn(), setSystemAuditLog: jest.fn().mockResolvedValue(1) }));
jest.mock('../wrapper/helper.js', () => ({ getPatientIdByRequestId: jest.fn() }));

const Wrapper = require('../wrapper/wrapper.js');
const permit = require('../../../../../services/authorization/permit.js');
const logger = require('../../../../../utils/logger.js');
const sockets = require('../../../../../config/sockets');
const helper = require('../wrapper/helper.js');
const { Query, Mutation } = require('./medical-resolver.js');
const ctx = (user = { id: 5 }) => ({ user, res: { status: jest.fn().mockReturnThis() } });
let consoleSpies;
beforeAll(() => { consoleSpies = ['log', 'error'].map(level => jest.spyOn(console, level).mockImplementation(() => {})); });
afterAll(() => consoleSpies.forEach(spy => spy.mockRestore()));
beforeEach(() => { jest.clearAllMocks(); permit.getAuthorizedInventoryLocations.mockResolvedValue(['Arlegui', 'Casal']); permit.isMedicalPermittedPatientBased.mockResolvedValue(true); helper.getPatientIdByRequestId.mockResolvedValue(8); });

test('all staff queries require an authenticated user', async () => {
  const context = ctx(null);
  for (const [name, args] of [['getAvailableMedicine', {}], ['getMedicineRequestById', { requestId: 1 }], ['getMedicineRequests', { patientId: 8 }], ['getAllMedicineRequests', {}]]) {
    await expect(Query[name](null, args, context)).rejects.toThrow('Unauthorized');
  }
  await expect(Mutation.setStatusMedicineRequest(null, { requestId: 1, status: 'Approved' }, context)).rejects.toThrow('Unauthorized');
});

test('available medicine enforces staff branch and permission before delegating', async () => {
  const context = ctx();
  await expect(Query.getAvailableMedicine(null, { location: 'QuezonCity' }, context)).rejects.toThrow('Unauthorized');
  expect(Wrapper.Query._getAvailableMedicine).not.toHaveBeenCalled();
  permit.getAuthorizedInventoryLocations.mockResolvedValueOnce([]);
  await expect(Query.getAvailableMedicine(null, {}, context)).rejects.toThrow('Unauthorized');
  expect(permit.getAuthorizedInventoryLocations).toHaveBeenCalledWith(5, 'VIEW');
  Wrapper.Query._getAvailableMedicine.mockResolvedValueOnce([{ id: 1 }]);
  expect(await Query.getAvailableMedicine(null, { location: 'Casal' }, context)).toEqual([{ id: 1 }]);
  permit.getAuthorizedInventoryLocations.mockResolvedValueOnce(['QuezonCity']); Wrapper.Query._getAvailableMedicine.mockResolvedValueOnce([]);
  expect(await Query.getAvailableMedicine(null, { location: 'QuezonCity' }, context)).toEqual([]);
  permit.getAuthorizedInventoryLocations.mockResolvedValueOnce(['Arlegui', 'Casal', 'QuezonCity']); Wrapper.Query._getAvailableMedicine.mockResolvedValueOnce([]);
  expect(await Query.getAvailableMedicine(null, { location: 'QuezonCity' }, context)).toEqual([]);
});

test('request reads check patient scope and branch permissions', async () => {
  const context = ctx();
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await expect(Query.getMedicineRequestById(null, { requestId: 4 }, context)).rejects.toThrow('Unauthorized');
  expect(helper.getPatientIdByRequestId).toHaveBeenCalledWith(4, ['Arlegui', 'Casal']);
  Wrapper.Query._getMedicineRequestById.mockResolvedValueOnce({ id: 4 });
  expect(await Query.getMedicineRequestById(null, { requestId: 4 }, context)).toEqual({ id: 4 });
  expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(5, 'VIEW', 8);
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await expect(Query.getMedicineRequests(null, { patientId: 9 }, context)).rejects.toThrow('Unauthorized');
  Wrapper.Query._getMedicineRequests.mockResolvedValueOnce([{ id: 6 }]);
  expect(await Query.getMedicineRequests(null, { patientId: 8 }, context)).toEqual([{ id: 6 }]);
  await expect(Query.getAllMedicineRequests(null, { location: 'QuezonCity' }, context)).rejects.toThrow('Unauthorized');
  permit.getAuthorizedInventoryLocations.mockResolvedValueOnce([]);
  await expect(Query.getAllMedicineRequests(null, {}, context)).rejects.toThrow('Unauthorized');
  Wrapper.Query._getAllMedicineRequests.mockResolvedValueOnce([{ id: 7 }]);
  expect(await Query.getAllMedicineRequests(null, { location: 'Arlegui' }, context)).toEqual([{ id: 7 }]);
  expect(permit.getAuthorizedInventoryLocations).toHaveBeenCalledWith(5, 'VIEW');
});

test('staff queue and stock reads pass the authorized clinics even without a location filter', async () => {
  const context = ctx();
  for (const query of ['getAllMedicineRequests', 'getAvailableMedicine']) {
    for (const [location, scopes] of [[undefined, ['Arlegui', 'Casal']], ['Casal', ['Casal']]]) {
      await Query[query](null, { location, offset: 2 }, context);
      expect(Wrapper.Query[`_${query}`].mock.lastCall[1]).toEqual({
        location, offset: 2, allowedLocations: scopes,
      });
    }
  }
});

test('patient history is clinic scoped and a request outside the scope cannot be read or updated', async () => {
  const context = ctx();
  await Query.getMedicineRequests(null, { patientId: 8 }, context);
  expect(Wrapper.Query._getMedicineRequests.mock.lastCall[1]).toEqual({
    patientId: 8, allowedLocations: ['Arlegui', 'Casal'],
  });
  helper.getPatientIdByRequestId.mockResolvedValue(null);
  await expect(Query.getMedicineRequestById(null, { requestId: 4 }, context)).resolves.toBeNull();
  await expect(Mutation.setStatusMedicineRequest(null, { requestId: 4, status: 'Approved' }, context)).rejects.toThrow('not found');
  expect(Wrapper.Query._getMedicineRequestById).not.toHaveBeenCalled();
  expect(Wrapper.Mutation._setStatusMedicineRequest).not.toHaveBeenCalled();
});

test('status changes validate patient permission and supported transitions', async () => {
  const context = ctx(); const args = { requestId: 11, status: 'Approved', notes: 'ready' };
  permit.isMedicalPermittedPatientBased.mockResolvedValueOnce(false);
  await expect(Mutation.setStatusMedicineRequest(null, args, context)).rejects.toThrow('Unauthorized');
  await expect(Mutation.setStatusMedicineRequest(null, { ...args, status: 'Pending' }, context)).rejects.toThrow('Invalid status');
  expect(Wrapper.Mutation._setStatusMedicineRequest).not.toHaveBeenCalled();
});

test.each([
  ['Approved', 'Medicine Request Approved', 'approved'],
  ['Rejected', 'Medicine Request Rejected', 'rejected'],
  ['Cancelled', 'Medicine Request Cancelled', 'cancelled']
])('%s status delegates and sends a preference-aware patient notification', async (status, title, description) => {
  const context = ctx(); const result = { id: 11, patientId: 8, status };
  Wrapper.Mutation._setStatusMedicineRequest.mockResolvedValueOnce(result);
  sockets.notifyUser.mockResolvedValueOnce('socket');
  expect(await Mutation.setStatusMedicineRequest(null, { requestId: 11, status, notes: 'staff note' }, context)).toBe(result);
  expect(Wrapper.Mutation._setStatusMedicineRequest.mock.calls[0][1]).toEqual({ requestId: 11, patientId: 8, allowedLocations: ['Arlegui', 'Casal'], status, approvedBy: 5, notes: 'staff note' });
  expect(sockets.notifyUser).toHaveBeenCalledWith(8, `medicine:request:${status.toLowerCase()}`, { requestId: 11, status, notes: 'staff note' }, expect.objectContaining({ title, notes: 'staff note', message: expect.stringContaining(description) }));
  expect(permit.getAuthorizedInventoryLocations).toHaveBeenCalledWith(5, status === 'Cancelled' ? 'CANCEL' : 'APPROVE_REQUESTS');
  expect(permit.isMedicalPermittedPatientBased).toHaveBeenCalledWith(5, status === 'Cancelled' ? 'CANCEL' : 'APPROVE_REQUESTS', 8);
});

test('notification failures do not roll back a completed status change', async () => {
  const context = ctx(); const result = { id: 11, patientId: 8 };
  Wrapper.Mutation._setStatusMedicineRequest.mockResolvedValueOnce(result);
  sockets.notifyUser.mockRejectedValueOnce(Error('socket unavailable'));
  expect(await Mutation.setStatusMedicineRequest(null, { requestId: 11, status: 'Approved' }, context)).toBe(result);
  expect(sockets.notifyUser.mock.calls[0][3].notes).toBeNull();
  expect(logger.error).toHaveBeenCalledWith('Failed to send medicine request notification:', expect.any(Error));
});
