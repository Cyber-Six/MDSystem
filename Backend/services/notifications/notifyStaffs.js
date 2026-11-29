const logger = require('../../utils/logger');
const db = require('../../config/query.js');
const { notifyUsers } = require('../../config/sockets');
const { trackNotification } = require('../../config/sockets/notification-acknowledgement');
const { v4: uuidv4 } = require('uuid');

/**
 * Notify all staff members with a message from an admin
 *
 * FIXED: Validates that adminUserId exists in database
 *
 * @param {string} adminUserId - The admin user ID sending the notification
 * @param {string} message - The notification message (text freeform)
 * @returns {Promise<{
 *   notificationId: string,
 *   totalRecipients: number,
 *   delivery: {
 *     delivered: Array<{userId: string, deliveryMethod: 'socket', status: 'delivered'}>
 *     queued: Array<{userId: string, deliveryMethod: 'email', status: 'queued'}>
 *   }
 * }>}
 */
/**
 * @param {string} adminUserId
 * @param {string} message
 * @param {Array<string|number>|null} [recipientIds] - Optional. If provided, notify only these staff IDs.
 *   The IDs are validated against the Medical status — any ID not belonging to a Medical user is silently skipped.
 *   If null/empty, all staff are notified.
 */
async function notifyStaffs(adminUserId, message, recipientIds = null) {
  if (!message || typeof message !== 'string' || !message.trim()) {
    throw new Error('Message is required and must be a non-empty string');
  }

  const notificationId = `notif_admin_${uuidv4()}`;

  try {
    // Validate that the sender is an active staff member
    const adminQuery = `
      SELECT mp.id
      FROM "MedicalPersonnel" mp
      WHERE mp.id = $1 AND mp.is_active = true
    `;

    const adminResult = await db.query(adminQuery, [adminUserId]);
    if (!adminResult.rows[0]) {
      throw new Error(`Admin user not found or not an active staff member`);
    }

    // Determine which staff to notify
    let staffMembers;
    if (recipientIds && recipientIds.length > 0) {
      // Notify specific staff — validate each ID belongs to an active staff member
      const filteredQuery = `
        SELECT DISTINCT mp.id as "userId"
        FROM "MedicalPersonnel" mp
        WHERE mp.is_active = true
          AND mp.id::text = ANY($1)
      `;
      const filteredResult = await db.query(filteredQuery, [recipientIds.map(String)]);
      staffMembers = filteredResult.rows;
      logger.debug(`[NOTIFY_STAFFS] Filtered to ${staffMembers.length} valid staff from ${recipientIds.length} requested IDs`);
    } else {
      // Notify all active staff members
      const staffQuery = `
        SELECT DISTINCT mp.id as "userId"
        FROM "MedicalPersonnel" mp
        WHERE mp.is_active = true
      `;
      const result = await db.query(staffQuery);
      staffMembers = result.rows;
    }

    if (!staffMembers || staffMembers.length === 0) {
      logger.info('[NOTIFY_STAFFS] No staff members found');
      return {
        notificationId,
        totalRecipients: 0,
        delivery: { delivered: [], queued: [] }
      };
    }

    const staffIds = staffMembers.map(s => String(s.userId));

    // Use the socket notification system to notify all staff
    // If socket active, deliver immediately; else queue for next login
    const notificationData = {
      id: notificationId,
      type: 'admin_broadcast',
      message: message.trim(),
      timestamp: new Date().toISOString(),
      from: adminUserId
    };

    logger.info(`[NOTIFY_STAFFS] Sending notification ${notificationId} to ${staffIds.length} staff members from admin:${adminUserId}`);

    const deliveryResults = await notifyUsers(staffIds, 'admin:notification', notificationData);

    // Track delivery status for each recipient
    const deliveryDetails = {
      delivered: [],
      queued: []
    };

    for (const userId of deliveryResults.delivered) {
      await trackNotification(notificationId, userId, adminUserId, 'socket');
      deliveryDetails.delivered.push({
        userId,
        deliveryMethod: 'socket',
        deliveryMethods: deliveryResults.methodsByUser[userId],
        status: 'delivered'
      });
    }

    for (const userId of deliveryResults.queued) {
      const deliveryMethods = deliveryResults.methodsByUser[userId];
      await trackNotification(notificationId, userId, adminUserId, deliveryMethods[0]);
      deliveryDetails.queued.push({
        userId,
        deliveryMethod: deliveryMethods[0],
        deliveryMethods,
        status: 'queued'
      });
    }

    logger.debug(`[NOTIFY_STAFFS] ${notificationId} - Delivered: ${deliveryResults.delivered.length}, Queued: ${deliveryResults.queued.length}`);

    return {
      notificationId,
      totalRecipients: staffIds.length,
      delivery: { ...deliveryDetails, suppressed: deliveryResults.suppressed, unconfirmed: deliveryResults.unconfirmed }
    };
  } catch (err) {
    logger.error(`[NOTIFY_STAFFS] Error notifying staff: ${err.message}`);
    throw err;
  }
}

module.exports = { notifyStaffs };
