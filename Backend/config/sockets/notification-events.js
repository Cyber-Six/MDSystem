const logger = require('../../utils/logger');
const { registerHandlers } = require('./socket-events');
const { isMedicalPermitted, getStaffBranch, getAuthorizedInventoryLocations, permissions: permKeys } = require('../../services/authorization/permit');

/**
 * Maps a MedicalPersonnel.designation value to the slotScheduler.location
 * values that belong to that branch. This bridges the branch/location naming gap:
 *   MedicalPersonnel.designation  →  slotScheduler.location
 *   'Manila'                      →  ['Arlegui', 'Casal']
 *   'QuezonCity'                  →  ['QuezonCity']
 *   'Both'                        →  ['Arlegui', 'Casal', 'QuezonCity']
 *
 * Note: For updateTicket, the EMR emitter uses branch names directly (Manila /
 * QuezonCity / Both) rather than location names, so we also track branch-level
 * rooms prefixed with 'role:' to match the emitToRole() convention.
 */
const BRANCH_TO_LOCATIONS = {
  Manila: ['Arlegui', 'Casal'],
  QuezonCity: ['QuezonCity'],
  Both: ['Arlegui', 'Casal', 'QuezonCity'],
};

const branchToSet = (branch) => {
  if (branch === 'Manila') return new Set(['Manila']);
  if (branch === 'QuezonCity') return new Set(['QuezonCity']);
  if (branch === 'Both') return new Set(['Manila', 'QuezonCity']);
  return new Set();
};

const setToBranch = (branchSet) => {
  const hasManila = branchSet.has('Manila');
  const hasQuezon = branchSet.has('QuezonCity');

  if (hasManila && hasQuezon) return 'Both';
  if (hasManila) return 'Manila';
  if (hasQuezon) return 'QuezonCity';
  return null;
};

const intersectBranches = (...branches) => {
  const [first, ...rest] = branches;
  let intersection = branchToSet(first);

  for (const branch of rest) {
    const branchSet = branchToSet(branch);
    intersection = new Set([...intersection].filter((item) => branchSet.has(item)));
  }

  return setToBranch(intersection);
};

/**
 * Notification Socket Events
 *
 * Client -> Server:
 *   notification:join-self   — Join the caller's user-specific room
 *                              (user:{userId}) for direct user-targeted events
 *   notification:join-branch — Join the caller's branch room so they receive
 *                              branch-scoped events (appointment:submitted,
 *                              medicine:request:new, updateTicket, etc.)
 *
 * Server -> Client (emitted from route resolvers — patient events):
 *   appointment:responded          — appointment approved / rejected
 *   appointment:attendance-recorded — attendance marked
 *   healthchat:new-message         — new message from staff
 *   healthchat:ticket-approved     — chat approved
 *   healthchat:ticket-rejected     — chat rejected
 *   healthchat:ticket-closed       — chat closed
 *   medicine:request:approved      — medicine request approved
 *   medicine:request:rejected      — medicine request rejected
 *   medicine:request:pending       — medicine request pending
 *   medicine:prescription:issued   — prescription issued
 *   updateTicket:statusChanged     — record update ticket status changed
 *
 * Server -> Client (staff events):
 *   healthchat:ticket-created      — new chat request from patient
 *   healthchat:ticket-status-changed — ticket status changed
 *   appointment:submitted          — new appointment (branch room)
 *   medicine:request:new           — new medicine request (branch room)
 *   updateTicket                   — patient submitted record update (branch room)
 */

const notificationHandlers = {
  /**
   * Join the authenticated caller's user-specific room.
   * Room format: user:{userId}
   */
  'notification:join-self': async (socket, _data, ack) => {
    try {
      const room = `user:${socket.userId}`;
      socket.join(room);
      if (typeof ack === 'function') ack({ success: true, room });
    } catch (err) {
      logger.error(`[NOTIF-EVENTS] join-self error for user:${socket.userId}:`, err.message);
      if (typeof ack === 'function') ack({ error: 'INTERNAL_ERROR', message: err.message });
    }
  },

  /**
   * Join the caller's assigned branch room.
   * Looks up the user's branch identifier in the DB and calls socket.join().
   * Safe to call multiple times — socket.io deduplicates room membership.
   *
   * Rooms joined depend on the staff member's branch AND module permissions:
   *   notif:healthchat:{branch}     — health chat events (requires health_chat_allow_access)
   *   branch:{loc}:appointments     — appointment submissions (requires appointment_allow_view_records)
   *   branch:{loc}:inventory        — medicine/inventory requests (requires inventory_allow_view)
   *   {branch}::staff               — record update tickets (requires emr_allow_approval)
   */
  'notification:join-branch': async (socket, _data, ack) => {
    try {
      if (socket.userRole !== 'medical') {
        if (typeof ack === 'function') ack({ error: 'UNAUTHORIZED' });
        return;
      }

      // Use MedicalPersonnel.designation — the authoritative branch field for staff.
      // getUserBranch() queries UsersPersonal.branch (a patient-centric table that may
      // not be set for staff, causing them to default to 'Both' and receive all branches).
      const branch = await getStaffBranch(socket.userId, null);

      if (!branch) {
        logger.warn(`[NOTIF-EVENTS] No branch found for user:${socket.userId}`);
        if (typeof ack === 'function') ack({ error: 'NO_BRANCH', message: 'No branch assigned' });
        return;
      }

      const locations = BRANCH_TO_LOCATIONS[branch] || [];

      // Check module permissions in parallel (isMedicalPermitted already bypasses for admins)
      const [appointmentPerm, inventoryLocations, healthChatPerm, pendingPerm, adminPerm] = await Promise.all([
        isMedicalPermitted(socket.userId, permKeys.appointment_allow_view_records),
        getAuthorizedInventoryLocations(socket.userId, permKeys.inventory_allow_view),
        isMedicalPermitted(socket.userId, permKeys.health_chat_allow_access),
        isMedicalPermitted(socket.userId, permKeys.emr_allow_approval),
        isMedicalPermitted(socket.userId, permKeys.is_admin),
      ]);

      const joinedRooms = [];

      const appointmentScope = appointmentPerm.permitted && intersectBranches(branch, adminPerm.permitted ? 'Both' : appointmentPerm.branch);
      const recordScope = pendingPerm.permitted && intersectBranches(branch, adminPerm.permitted ? 'Both' : pendingPerm.branch);
      const appointmentLocations = BRANCH_TO_LOCATIONS[appointmentScope] || [];
      const recordLocations = BRANCH_TO_LOCATIONS[recordScope] || [];

      for (const loc of locations) {
        // Join appointment notification room only if staff has appointment permission for this branch
        // isMedicalPermitted already validates the branch scope within the permission
        if (appointmentLocations.includes(loc)) {
          socket.join(`branch:${loc}:appointments`);
          joinedRooms.push(`branch:${loc}:appointments`);
        }

        // Join inventory/medicine request room only if staff has inventory view permission
        if (inventoryLocations.includes(loc)) {
          await socket.join(`branch:${loc}:inventory`);
          joinedRooms.push(`branch:${loc}:inventory`);
        }

        // Join records room for pending/update-ticket events
        if (recordLocations.includes(loc)) {
          socket.join(`branch:${loc}:records`);
          joinedRooms.push(`branch:${loc}:records`);
        }
      }

      // Join branch-scoped health chat room.
      // Server-side health chat emitters route to eligible branches based on patient branch.
      if (healthChatPerm.permitted) {
        const healthChatScope = adminPerm.permitted
          ? 'Both'
          : intersectBranches(branch, healthChatPerm.branch);

        if (healthChatScope) {
          const healthChatRoom = `notif:healthchat:${healthChatScope}`;
          socket.join(healthChatRoom);
          joinedRooms.push(healthChatRoom);
        } else {
          logger.warn(
            `[NOTIF-EVENTS] user:${socket.userId} has health chat permission but no overlapping designation/permission branch scope`
          );
        }
      }

      // EMR mutations emit updateTicket to role:${patientBranch}::staff rooms.
      // Patient branch can be 'Manila', 'QuezonCity', or 'Both'. Staff must join
      // the rooms corresponding to their own branch scope plus 'Both' so that
      // patients assigned to 'Both' always reach an authorized staff member.
      if (recordScope && recordLocations.length) {
        // Build the set of branch-level rooms this staff member should monitor.
        const staffBranchRooms =
          recordScope === 'Both'
            ? ['Manila', 'QuezonCity', 'Both']
            : [recordScope, 'Both'];

        for (const b of staffBranchRooms) {
          socket.join(`role:${b}::staff`);
          joinedRooms.push(`role:${b}::staff`);
        }
      }

      for (const room of socket.rooms || []) {
        if (/^(branch:[^:]+:(appointments|inventory|records)|role:[^:]+::staff|notif:healthchat:[^:]+)$/.test(room)
          && !joinedRooms.includes(room)) await socket.leave(room);
      }

      logger.debug(`[NOTIF-EVENTS] user:${socket.userId} joined branch:${branch} → rooms: ${joinedRooms.join(', ')}`);
      if (typeof ack === 'function') ack({ success: true, branch, rooms: joinedRooms });
    } catch (err) {
      logger.error(`[NOTIF-EVENTS] join-branch error for user:${socket.userId}:`, err.message);
      if (typeof ack === 'function') ack({ error: 'INTERNAL_ERROR', message: err.message });
    }
  },

};

registerHandlers(notificationHandlers);
logger.info('[NOTIF-EVENTS] Notification socket event handlers registered');
