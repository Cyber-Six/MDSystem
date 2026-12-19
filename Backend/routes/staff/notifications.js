const express = require('express');
const router = express.Router();
const { jwtProtect } = require('../../config/middleware/jwtProtect');
const logger = require('../../utils/logger');
const { notifyStaffs } = require('../../services/notifications/notifyStaffs');
const {
  notifyPatients, listPatientNotificationGroups, notifyPatientGroup, PATIENT_GROUPS, GROUP_BRANCHES,
} = require('../../services/notifications/notifyPatients');
const permit = require('../../services/authorization/permit');
const { verifyUserIdentities, getUserIdentitiesDetailed, getPatientBranches, setSystemAuditLog } = require('../../config/query');
const {
  acknowledgeNotification,
  getNotificationStatus,
  getSentNotifications,
  getReceivedNotifications
} = require('../../config/sockets/notification-acknowledgement');

async function getPatientNotificationScope(staffUserId, group = false) {
  const { permitted, branch } = await permit.isMedicalPermitted(
    staffUserId, group ? permit.permissions.notification_allow_groups : permit.permissions.notification_allow_send_to_patients,
  );
  return permitted && GROUP_BRANCHES.includes(branch) ? branch : null;
}

router.get('/notify-patient-groups', jwtProtect('medical'), async (req, res) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: 'INVALID_TOKEN' });
    const scope = await getPatientNotificationScope(req.user.id, true);
    if (!scope) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Permission required to send patient notifications.' });
    }
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(await listPatientNotificationGroups(scope));
  } catch (err) {
    logger.error(`[NOTIFY_PATIENT_GROUPS] Could not load groups: ${err.message}`);
    return res.status(500).json({ error: 'GROUPS_UNAVAILABLE', message: 'Could not load patient groups.' });
  }
});

router.post('/notify-patient-groups', jwtProtect('medical'), async (req, res) => {
  try {
    const staffUserId = req.user?.id;
    if (!staffUserId) return res.status(401).json({ error: 'INVALID_TOKEN' });
    const { message, profile, branch, expectedCount } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim() || message.length > 2000 ||
        !PATIENT_GROUPS.includes(profile) || !GROUP_BRANCHES.includes(branch) ||
        !Number.isSafeInteger(expectedCount) || expectedCount < 1) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Select a patient group and campus, review the recipient count, and enter a message.' });
    }

    const scope = await getPatientNotificationScope(staffUserId, true);
    if (!scope || (scope !== 'Both' && branch !== scope)) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'You do not have permission to send to this campus.' });
    }

    const result = await notifyPatientGroup(staffUserId, message, { profile, branch, expectedCount });
    if (result.audienceChanged) {
      return res.status(409).json({
        error: 'AUDIENCE_CHANGED',
        message: 'The recipient count changed. Review the updated group before sending.',
      });
    }
    await setSystemAuditLog({ eventType: 'NOTICE_CENTER', actorId: staffUserId, actorType: 'Staff', targetId: null, action: 'SEND_PATIENT_GROUP_NOTICE', details: JSON.stringify({ notificationId: result.notificationId || null, profile, branch, recipientCount: result.totalRecipients ?? null, deliverySummary: result.deliveryCounts ?? null }), changedBy: 'Medical' });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    logger.error(`[NOTIFY_PATIENT_GROUPS] Group delivery failed: ${err.message}`);
    return res.status(500).json({ error: 'GROUP_NOTIFICATION_FAILED', message: 'Could not send the group notification.' });
  }
});

/**
 * POST /notify-staffs
 * Admin-only endpoint to send notifications to all staff members
 *
 * FIXED: Added admin permission check
 *
 * Body:
 *   {
 *     "message": "string (required) - The notification message"
 *   }
 *
 * Response:
 *   {
 *     "success": true,
 *     "notificationId": "notif_admin_xxx",
 *     "totalRecipients": 10,
 *     "delivery": {
 *       "delivered": [
 *         { "userId": "123", "deliveryMethod": "socket", "status": "delivered" }
 *       ],
 *       "queued": [
 *         { "userId": "456", "deliveryMethod": "email", "status": "queued" }
 *       ]
 *     }
 *   }
 */
router.get('/notify-staff-recipients', jwtProtect('medical'), async (req, res, next) => {
  try {
    const grant = await permit.isMedicalPermitted(req.user.id, permit.permissions.notification_allow_staff);
    if (!grant.permitted || grant.branch !== 'Both') return res.sendStatus(403);
    const { rows } = await require('../../config/db').query(
      `SELECT mp.id, mp.role, mp.designation AS branch, uc.email,
               concat_ws(' ', p.first_name, p.last_name) AS name
          FROM "MedicalPersonnel" mp
          JOIN "UsersPersonal" p ON p.id = mp.id
          JOIN "UserCredentials" uc ON uc.id = mp.id
         WHERE mp.is_active
         ORDER BY p.last_name, p.first_name, mp.id`
    );
    return res.json({ staff: rows });
  } catch (err) {
    return next(err);
  }
});

router.post('/notify-staffs', jwtProtect('medical'), async (req, res) => {
  try {
    const adminUserId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!adminUserId) {
      logger.warn('[NOTIFY_STAFFS_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    // FIXED: Add admin permission check
    const {permitted, branch} = await permit.isMedicalPermitted(adminUserId, permit.permissions.notification_allow_staff);
    if (!permitted || branch !== 'Both') {
      logger.warn(`[NOTIFY_STAFFS_ROUTE] Non-admin user ${adminUserId} attempted to broadcast to all staff`);
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Staff broadcast permission required to send staff notifications'
      });
    }

    const { message, recipientIds } = req.body;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Message is required'
      });
    }

    if (message.length > 2000) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Message must not exceed 2000 characters'
      });
    }

    // Validate recipientIds if provided
    if (recipientIds !== undefined) {
      if (!Array.isArray(recipientIds) || recipientIds.some(id => typeof id !== 'string' && typeof id !== 'number')) {
        return res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'recipientIds must be an array of IDs'
        });
      }

      // Verify all recipient IDs exist and are valid
      const identityCheck = await verifyUserIdentities(recipientIds);
      if (identityCheck.invalid.length > 0) {
        logger.warn(`[NOTIFY_STAFFS_ROUTE] Invalid recipient IDs: ${identityCheck.invalid.join(',')}`);
        return res.status(400).json({
          error: 'INVALID_RECIPIENTS',
          message: `Some recipient IDs are invalid: ${identityCheck.invalid.join(', ')}`,
          invalidCount: identityCheck.totalInvalid
        });
      }
    }

    const targetCount = recipientIds?.length;
    logger.info(`[NOTIFY_STAFFS_ROUTE] Admin ${adminUserId} sending notification to ${targetCount ? targetCount + ' specific staff' : 'all staff'}`);

    // FIXED: Add admin permission check

    const results = await notifyStaffs(adminUserId, message, recipientIds?.length ? recipientIds : null);

    return res.status(200).json({
      success: true,
      notificationId: results.notificationId,
      totalRecipients: results.totalRecipients,
      delivery: results.delivery
    });
  } catch (err) {
    logger.error(`[NOTIFY_STAFFS_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'NOTIFICATION_FAILED',
      message: 'Failed to send staff notifications'
    });
  }
});

/**
 * POST /notify-patients
 * Staff endpoint to send notifications to patients in their branch
 *
 * FIXED: Added null check for staffUserId
 *
 * Body:
 *   {
 *     "message": "string (required) - The notification message"
 *   }
 *
 * Response:
 *   {
 *     "success": true,
 *     "notificationId": "notif_staff_xxx",
 *     "totalRecipients": 5,
 *     "delivery": {
 *       "delivered": [...],
 *       "queued": [...]
 *     }
 *   }
 */
router.post('/notify-patients', jwtProtect('medical'), async (req, res) => {
  try {
    const staffUserId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!staffUserId) {
      logger.warn('[NOTIFY_PATIENTS_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    
    const { message, recipientIds } = req.body;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Message is required'
      });
    }

    if (message.length > 2000) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Message must not exceed 2000 characters'
      });
    }

    const scope = await getPatientNotificationScope(staffUserId);
    if (!scope) {
      return res.status(403).json({ error: 'FORBIDDEN', message: 'Permission required to send patient notifications.' });
    }

    // Validate recipientIds if provided
    if (recipientIds !== undefined) {
      if (!Array.isArray(recipientIds) || recipientIds.some(id => typeof id !== 'string' && typeof id !== 'number')) {
        return res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'recipientIds must be an array of IDs'
        });
      }

      // Verify all recipient IDs exist and get their details
      const identityCheck = await getUserIdentitiesDetailed(recipientIds);
      if (identityCheck.length === 0) {
        logger.warn(`[NOTIFY_PATIENTS_ROUTE] No valid recipient IDs found`);
        return res.status(400).json({
          error: 'INVALID_RECIPIENTS',
          message: 'No valid recipient IDs provided',
          invalidCount: recipientIds.length
        });
      }

      // Check if any invalid IDs were provided
      const foundIds = new Set(identityCheck.map(u => String(u.id)));
      const invalidIds = recipientIds.filter(id => !foundIds.has(String(id)));
      if (invalidIds.length > 0) {
        logger.warn(`[NOTIFY_PATIENTS_ROUTE] Skipping ${invalidIds.length} invalid recipient IDs`);
      }

      const patientBranches = await getPatientBranches(recipientIds);
      if (scope !== 'Both' && patientBranches.some(({ branch }) => branch !== 'Both' && branch !== scope)) {
        return res.status(403).json({
          error: 'FORBIDDEN',
          message: 'Some recipients are outside your patient notification scope.',
        });
      }
    }

    const results = await notifyPatients(staffUserId, message, recipientIds?.length ? recipientIds : null, scope);

    await setSystemAuditLog({ eventType: 'NOTICE_CENTER', actorId: staffUserId, actorType: 'Staff', targetId: null, action: 'SEND_PATIENT_NOTICE', details: JSON.stringify({ notificationId: results.notificationId || null, recipientMode: recipientIds?.length ? 'selected' : 'branch', recipientCount: results.totalRecipients ?? null, branch: scope, deliverySummary: results.delivery ?? null }), changedBy: 'Medical' });

    return res.status(200).json({
      success: true,
      notificationId: results.notificationId,
      totalRecipients: results.totalRecipients,
      delivery: results.delivery
    });
  } catch (err) {
    logger.error(`[NOTIFY_PATIENTS_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'NOTIFICATION_FAILED',
      message: 'Failed to send patient notifications'
    });
  }
});

/**
 * POST /notify-acknowledge
 * Receiver acknowledges receipt of a notification
 *
 * FIXED: Validates that userId is the actual recipient
 *
 * Body:
 *   {
 *     "notificationId": "string (required)"
 *   }
 *
 * Response:
 *   {
 *     "success": true,
 *     "message": "Notification acknowledged"
 *   }
 */
router.post('/notify-acknowledge', jwtProtect('all'), async (req, res) => {
  try {
    const userId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!userId) {
      logger.warn('[ACKNOWLEDGE_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    const { notificationId } = req.body;

    if (!notificationId) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'notificationId is required'
      });
    }

    logger.debug(`[ACKNOWLEDGE_ROUTE] User ${userId} acknowledging notif:${notificationId}`);

    // FIXED: Pass userId to acknowledgeNotification for security verification
    const acknowledged = await acknowledgeNotification(notificationId, userId);

    if (!acknowledged) {
      return res.status(404).json({
        error: 'NOT_FOUND',
        message: 'Notification not found or already expired'
      });
    }

    await setSystemAuditLog({
      eventType: 'NOTICE_ACKNOWLEDGEMENT',
      actorId: userId,
      actorType: String(req.user?.role || '').toLowerCase() === 'medical' ? 'Staff' : 'Patient',
      targetId: userId,
      action: 'ACKNOWLEDGE_NOTIFICATION',
      details: JSON.stringify({ notificationId }),
      changedBy: String(req.user?.role || '').toLowerCase() === 'medical' ? 'Medical' : 'Patient',
    });

    return res.status(200).json({
      success: true,
      message: 'Notification acknowledged'
    });
  } catch (err) {
    logger.error(`[ACKNOWLEDGE_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'ACKNOWLEDGE_FAILED',
      message: 'Failed to acknowledge notification'
    });
  }
});

/**
 * GET /notify-status/:notificationId
 * Get the transmission and acknowledgement status of a notification
 *
 * FIXED: Updated to pass userId to getNotificationStatus
 *
 * Response:
 *   {
 *     "success": true,
 *     "status": {
 *       "notificationId": "notif_admin_xxx",
 *       "userId": "456",
 *       "senderId": "123",
 *       "deliveredVia": "socket" or "email",
 *       "timestamp": 1234567890,
 *       "acknowledged": true/false,
 *       "acknowledgedAt": 1234567900 or null,
 *       "deliveryDuration": "1 minute" (if acknowledged)
 *     }
 *   }
 */
router.get('/notify-status/:notificationId', jwtProtect('all'), async (req, res) => {
  try {
    const userId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!userId) {
      logger.warn('[STATUS_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    const { notificationId } = req.params;

    if (!notificationId) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'notificationId is required'
      });
    }

    logger.debug(`[STATUS_ROUTE] Fetching status for notif:${notificationId}`);

    // FIXED: Pass userId to getNotificationStatus
    const status = await getNotificationStatus(notificationId, userId);

    if (!status) {
      return res.status(404).json({
        error: 'NOT_FOUND',
        message: 'Notification not found'
      });
    }

    // Add human-readable delivery duration if acknowledged
    const response = { ...status };
    if (status.acknowledged && status.acknowledgedAt) {
      const durationMs = status.acknowledgedAt - status.timestamp;
      response.deliveryDuration = formatDuration(durationMs);
    }

    return res.status(200).json({
      success: true,
      status: response
    });
  } catch (err) {
    logger.error(`[STATUS_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'STATUS_FETCH_FAILED',
      message: 'Failed to fetch notification status'
    });
  }
});

/**
 * GET /notify-sent
 * Get all notifications sent by the current user (for transmission tracking)
 *
 * FIXED: Added null check for userId
 *
 * Response:
 *   {
 *     "success": true,
 *     "notifications": [
 *       {
 *         "notificationId": "notif_admin_xxx",
 *         "userId": "456",
 *         "deliveredVia": "socket",
 *         "timestamp": 1234567890,
 *         "acknowledged": true,
 *         "acknowledgedAt": 1234567900
 *       }
 *     ]
 *   }
 */
router.get('/notify-sent', jwtProtect('medical'), async (req, res) => {
  try {
    const userId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!userId) {
      logger.warn('[SENT_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    logger.debug(`[SENT_ROUTE] Fetching sent notifications for user:${userId}`);

    const senderId = req.query?.senderId || userId;
    if (String(senderId) !== String(userId)) {
      const grant = await permit.isMedicalPermitted(userId, permit.permissions.notification_allow_history);
      if (!grant.permitted || grant.branch !== 'Both') return res.sendStatus(403);
    }
    const notifications = await getSentNotifications(senderId);

    return res.status(200).json({
      success: true,
      count: notifications.length,
      notifications: notifications.map(notif => ({
        notificationId: notif.notificationId,
        recipientId: notif.userId,
        deliveredVia: notif.deliveredVia,
        timestamp: notif.timestamp,
        acknowledged: notif.acknowledged,
        acknowledgedAt: notif.acknowledgedAt,
        deliveryDuration: notif.acknowledged && notif.acknowledgedAt
          ? formatDuration(notif.acknowledgedAt - notif.timestamp)
          : null
      }))
    });
  } catch (err) {
    logger.error(`[SENT_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'FETCH_FAILED',
      message: 'Failed to fetch sent notifications'
    });
  }
});

/**
 * GET /notify-received
 * Get all notifications received by the current user
 *
 * FIXED: Added null check for userId
 *
 * Response:
 *   {
 *     "success": true,
 *     "notifications": [
 *       {
 *         "notificationId": "notif_admin_xxx",
 *         "senderId": "123",
 *         "deliveredVia": "socket",
 *         "timestamp": 1234567890,
 *         "acknowledged": true,
 *         "acknowledgedAt": 1234567900
 *       }
 *     ]
 *   }
 */
router.get('/notify-received', jwtProtect('all'), async (req, res) => {
  try {
    const userId = req.user?.id;

    // FIXED: Add null check for user ID
    if (!userId) {
      logger.warn('[RECEIVED_ROUTE] Missing user ID in token');
      return res.status(401).json({
        error: 'INVALID_TOKEN',
        message: 'User ID missing from authentication token'
      });
    }

    logger.debug(`[RECEIVED_ROUTE] Fetching received notifications for user:${userId}`);

    const notifications = await getReceivedNotifications(userId);

    return res.status(200).json({
      success: true,
      count: notifications.length,
      notifications: notifications.map(notif => ({
        notificationId: notif.notificationId,
        senderId: notif.senderId,
        deliveredVia: notif.deliveredVia,
        timestamp: notif.timestamp,
        acknowledged: notif.acknowledged,
        acknowledgedAt: notif.acknowledgedAt
      }))
    });
  } catch (err) {
    logger.error(`[RECEIVED_ROUTE] Error: ${err.message}`);
    return res.status(500).json({
      error: 'FETCH_FAILED',
      message: 'Failed to fetch received notifications'
    });
  }
});

/**
 * Helper: Format milliseconds into human-readable duration
 */
function formatDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) return `${days} day${days > 1 ? 's' : ''}`;
  if (hours > 0) return `${hours} hour${hours > 1 ? 's' : ''}`;
  if (minutes > 0) return `${minutes} minute${minutes > 1 ? 's' : ''}`;
  return `${seconds} second${seconds > 1 ? 's' : ''}`;
}

module.exports = router;
