const Wrapper = require('../wrapper/wrapper.js');
const permit = require('../../../../../services/authorization/permit.js');
const { throwGraphQLError } = require('../../../../../utils/graphql-helper.js');

// ─── PERMISSION CHECK HELPER ──────────────────────────────────────────────────

// Operations in this API span both campuses. A local grant cannot authorize a global query.
async function requireAction({ user, res }, args, key) {
  if (!user) return requireAdmin(user, res);
  if ((await permit.isMedicalPermitted(user.id, permit.permissions.is_admin)).permitted) return;
  const deny = () => throwGraphQLError(res).message('Access denied').status(403).throw();
  if (key === 'personnel_allow_edit') {
    const fields = Object.keys(args.input || {});
    if (fields.length !== 1 || !['title', 'isActive'].includes(fields[0])) return deny();
    if (fields[0] === 'isActive') key = 'personnel_allow_status';
  }
  if (!permit.permissions[key]) return deny();
  const grant = await permit.isMedicalPermitted(user.id, permit.permissions[key]);
  if (!grant.permitted || grant.branch !== 'Both') return deny();
  if (args.userId != null && !['users_allow_sessions', 'personnel_allow_view'].includes(key)) {
    if (String(args.userId) === String(user.id) || await permit.isMedicalAdmin(args.userId)) return deny();
    // User account controls must never change the access of another staff account.
    if (key.startsWith('users_') && (await permit.isMedicalPermitted(args.userId, permit.permissions.is_staff)).permitted) return deny();
  }
}

async function requireAdmin(user, res) {
  if (!user) {
    throwGraphQLError(res).message('Unauthorized').status(401).throw();
  }

  // Role management is strictly admin-only — only is_admin grants access
  const { permitted } = await permit.isMedicalPermitted(user.id, permit.permissions.is_admin);
  if (!permitted) {
    throwGraphQLError(res).message('Admin access required.').status(403).throw();
  }
}

// ─── QUERIES ──────────────────────────────────────────────────────────────────

const Query = {
  listStaffAccounts: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._listStaffAccounts(_, args, context);
  },

  getStaffAccount: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._getStaffAccount(_, args, context);
  },

  searchUsers: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._searchUsers(_, args, context);
  },

  listMedicalPersonnel: async (_, args, context) => {
    await requireAction(context, args, 'personnel_allow_view');
    return await Wrapper.Query._listMedicalPersonnel(_, args, context);
  },

  getMedicalPersonnel: async (_, args, context) => {
    await requireAction(context, args, 'personnel_allow_view');
    return await Wrapper.Query._getMedicalPersonnel(_, args, context);
  },

  getSystemAuditLog: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_audit');
    return await Wrapper.Query._getSystemAuditLog(_, args, context);
  },

  getStaffPermissions: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._getStaffPermissions(_, args, context);
  },

  getStaffModulePermissions: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._getStaffModulePermissions(_, args, context);
  },

  listStaffSessions: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._listStaffSessions(_, args, context);
  },

  countActiveRefreshTokens: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_counts');
    return await Wrapper.Query._countActiveRefreshTokens(_, args, context);
  },

  countActiveUsersInDays: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_counts');
    return await Wrapper.Query._countActiveUsersInDays(_, args, context);
  },

  countMaxActiveUsersInHours: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_counts');
    return await Wrapper.Query._countMaxActiveUsersInHours(_, args, context);
  },

  listUsers: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_view');
    return await Wrapper.Query._listUsers(_, args, context);
  },

  previewSemestralInactivation: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_preview');
    return await Wrapper.Query._previewSemestralInactivation(_, args, context);
  },

  searchPatientDeletionCandidates: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_delete');
    return await Wrapper.Query._searchPatientDeletionCandidates(_, args, context);
  },

  listUserSessions: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_sessions');
    return await Wrapper.Query._listUserSessions(_, args, context);
  },

  listUserLoginAttempts: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_sessions');
    return await Wrapper.Query._listUserLoginAttempts(_, args, context);
  },

  listAllSessions: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_sessions');
    return await Wrapper.Query._listAllSessions(_, args, context);
  },

  listPermissionTemplates: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._listPermissionTemplates(_, args, context);
  },

  roleTemplates: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._roleTemplates(_, args, context);
  },

  getPermissionTemplate: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Query._getPermissionTemplate(_, args, context);
  },
};

// ─── MUTATIONS ────────────────────────────────────────────────────────────────

const Mutation = {
  createMedicalPersonnel: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._createMedicalPersonnel(_, args, context);
  },

  updateMedicalPersonnel: async (_, args, context) => {
    await requireAction(context, args, 'personnel_allow_edit');
    return await Wrapper.Mutation._updateMedicalPersonnel(_, args, context);
  },

  deleteMedicalPersonnel: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._deleteMedicalPersonnel(_, args, context);
  },

  deleteMedicalStaff: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._deleteMedicalStaff(_, args, context);
  },

  setStaffPermissionsStandard: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._setStaffPermissionsStandard(_, args, context);
  },

  setStaffPermissionsExtended: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._setStaffPermissionsExtended(_, args, context);
  },

  setStaffModulePermissions: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._setStaffModulePermissions(_, args, context);
  },

  updateStaffAccount: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._updateStaffAccount(_, args, context);
  },

  rotateStaffAnchor: async (_, args, context) => {
    await requireAction(context, args, 'personnel_allow_sessions');
    return await Wrapper.Mutation._rotateStaffAnchor(_, args, context);
  },

  revokeUserSession: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_revoke');
    return await Wrapper.Mutation._revokeUserSession(_, args, context);
  },

  setUserSessionRevoked: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_revoke');
    return await Wrapper.Mutation._setUserSessionRevoked(_, args, context);
  },

  setAllUserSessionsRevoked: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_revoke_all');
    return await Wrapper.Mutation._setAllUserSessionsRevoked(_, args, context);
  },

  setUserAccountLocked: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_lock');
    return await Wrapper.Mutation._setUserAccountLocked(_, args, context);
  },

  setUserSuperior: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_superior');
    return await Wrapper.Mutation._setUserSuperior(_, args, context);
  },

  setUserSuperiorStatus: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_superior');
    return await Wrapper.Mutation._setUserSuperiorStatus(_, args, context);
  },

  applySemestralInactivation: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_inactivate');
    return await Wrapper.Mutation._applySemestralInactivation(_, args, context);
  },

  deletePatients: async (_, args, context) => {
    await requireAction(context, args, 'users_allow_delete');
    return await Wrapper.Mutation._deletePatients(_, args, context);
  },

  createPermissionTemplate: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._createPermissionTemplate(_, args, context);
  },

  updatePermissionTemplate: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._updatePermissionTemplate(_, args, context);
  },

  deletePermissionTemplate: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._deletePermissionTemplate(_, args, context);
  },

  applyTemplateToStaff: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._applyTemplateToStaff(_, args, context);
  },

  initiateAdminTransfer: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._initiateAdminTransfer(_, args, context);
  },

  confirmAdminTransfer: async (_, args, context) => {
    await requireAdmin(context.user, context.res);
    return await Wrapper.Mutation._confirmAdminTransfer(_, args, context);
  },
};

module.exports = { Query, Mutation };
