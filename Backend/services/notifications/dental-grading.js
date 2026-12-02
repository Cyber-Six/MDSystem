const db = require("../../config/query.js");
const logger = require("../../utils/logger.js");
const { randomUUID } = require("crypto");

const DENTAL_LEGEND_TO_RECOMMENDATION = {
  DUE_FILLING_DECAYED: "Tooth filling",
  DUE_EXTRACTION: "Tooth extraction",
  ROOT_FRAGMENT: "Root fragment treatment",
  MISSING: "Missing tooth management",
  FILLED: "Existing filling",
  GOLD_CROWN: "Gold crown",
  JACKET_CROWN: "Jacket crown",
  ABUTMENT: "Abutment",
  PONTIC: "Pontic",
  FIXED_BRIDGE: "Fixed bridge",
  REMOVABLE_DENTURE: "Removable denture",
  FULL_DENTURE: "Full denture",
};

const MAX_RECOMMENDATIONS_IN_MESSAGE = 8;

function toRecommendationLabel(legend) {
  if (DENTAL_LEGEND_TO_RECOMMENDATION[legend]) return DENTAL_LEGEND_TO_RECOMMENDATION[legend];
  return String(legend)
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
    .join(" ");
}

function buildRecommendationDetails(toothPlacements = []) {
  return toothPlacements
    .filter((tooth) => tooth?.legend && tooth.legend !== "PRESENT" && tooth.toothIndex != null)
    .map((tooth) => `${toRecommendationLabel(tooth.legend)} - Tooth ${tooth.toothIndex}`);
}

function summarizeRecommendations(recommendationDetails) {
  if (recommendationDetails.length === 0) return "No tooth-specific procedure recommendations were marked.";
  const preview = recommendationDetails.slice(0, MAX_RECOMMENDATIONS_IN_MESSAGE).join("; ");
  const remainingCount = recommendationDetails.length - MAX_RECOMMENDATIONS_IN_MESSAGE;
  if (remainingCount <= 0) return preview;
  return `${preview}; and ${remainingCount} more recommendation${remainingCount === 1 ? "" : "s"}.`;
}

async function getStaffDisplayName(staffUserId) {
  const { rows } = await db.query(`SELECT first_name, last_name FROM "UsersPersonal" WHERE id = $1;`, [staffUserId]);
  const profile = rows[0];
  if (!profile) return "Dentist";
  return `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "Dentist";
}

async function notifyDentalGradingCompletion({ patientId, staffUserId, dentalRecordId, toothPlacements }) {
  if (!patientId || !staffUserId) return;
  try {
    const { notifyUser } = require("../../config/sockets");
    const recommendationDetails = buildRecommendationDetails(toothPlacements);
    const recommendationSummary = summarizeRecommendations(recommendationDetails);
    const title = "Dental Grading Completed";
    const message = `Your dentist has completed your dental grading. Recommendation details: ${recommendationSummary}`;
    const fromName = await getStaffDisplayName(staffUserId);
    const notificationId = `notif_dental_grade_${randomUUID()}`;
    const notificationData = {
      id: notificationId,
      type: "dental_grading_completed",
      message: JSON.stringify({ title, body: message }),
      timestamp: new Date().toISOString(),
      from: String(staffUserId),
      fromName,
      patientId: String(patientId),
      recordId: dentalRecordId ? String(dentalRecordId) : null,
      recommendations: recommendationDetails,
    };
    const deliveryState = await notifyUser(
      String(patientId),
      "staff:notification",
      notificationData,
      { title, message },
      { moduleKey: "emr" }
    );
    logger.info(`[DENTAL_NOTIFY] Sent dental grading completion notification ${notificationId} to patient ${patientId} (record ${dentalRecordId}) via ${deliveryState}`);
  } catch (error) {
    logger.error(`[DENTAL_NOTIFY] Failed to send dental grading completion notification for patient ${patientId}: ${error.message}`);
  }
}

module.exports = { notifyDentalGradingCompletion };
