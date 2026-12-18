const logger = require("../../../utils/logger.js");

const { query } = require("../../../config/query.js");

// Generic delete helper
async function deleteRecord(tableName, field, id, client) {
  try {
    const execute = client ? client.query.bind(client) : query;
    const result = await execute(
      `DELETE FROM "${tableName}"
       WHERE "${field}" = $1
       RETURNING *;`,
      [id]
    );
    if (result.rows.length === 0) {
      return { success: false, reason: 'NOT_FOUND', detail: `No record with id ${id}` };
    }

    return { success: true, record: result.rows[0] };
  } catch (err) {
    logger.error(`DB DELETE ERROR in ${tableName}:`, err);
    throw err;
  }
}

async function VisualAcuityRecord(id) {
  return deleteRecord("VisualAcuityRecord", "id", id);
}


async function MedicalCondition(id, client) {
  return deleteRecord("MedicalCondition", "medicalHistoryId", id, client);
}

async function MedicationRecord(id, client) {
  return deleteRecord("MedicationRecord", "medicationId",id, client);
}

async function HospitalizationRecord(id, client) {
  return deleteRecord("HospitalizationRecord", "hospitalizationId", id, client);
}

async function OperationRecord(id, client) {
  return deleteRecord("OperationRecord", "operationId", id, client);
}

async function ImmunizationRecord(id, client) {
  return deleteRecord("ImmunizationRecord", "immunizationId", id, client);
}

async function DentalProcedureRecord(id, client) {
  return deleteRecord("DentalProcedureRecord", "dentalProcedureId", id, client);
}

async function AllergyRecord(id, client) {
  return deleteRecord("AllergyRecord", "allergyId", id, client);
}

async function OralApplianceRecord(id) {
  return deleteRecord("OralApplianceRecord", "applianceId", id);
}

module.exports = {
  VisualAcuityRecord, MedicalCondition, HospitalizationRecord,
  OperationRecord, ImmunizationRecord, DentalProcedureRecord,
  MedicationRecord, AllergyRecord, OralApplianceRecord
};