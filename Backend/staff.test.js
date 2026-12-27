const { serverContract } = require('./test-support/server-contract.cjs');
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }), { virtual: true });
jest.mock('uuid', () => ({ v4: jest.fn(() => 'test-uuid') }));
serverContract('staff.js', {
  portal: 'staff', defaultPort: 3001, portVariable: 'MEDICAL_PORT',
  requiredRoutes: ['/operations', '/auth/login', '/auth/password', '/auth/email', '/auth/refresh', '/auth/logout', '/auth/oauth', '/info/consent', '/staff', '/dashboard/rest', '/media', '/announcement', '/analytics', '/documents', '/settings/totp', '/settings/password', '/settings', '/econsultation/chat'],
  initializers: ['initMedicalEMRGraphQL', 'initStaffEMRGraphQL', 'initMedicalProfileGraphQL', 'initMedicalAppointmentGraphQL', 'initMedicalConsultationGraphQL', 'initMedicalInventoryGraphQL', 'initMedicalMedicineRequestGraphQL', 'initPrescriptionGraphQL', 'initMedicalHealthChatGraphQL', 'initRoleManagementGraphQL', 'initDashboardGraphQL'],
});
