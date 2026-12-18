const logger = require("../../../utils/logger.js");

const { query } = require("../../../config/query.js");
const { encodeOralApplianceNotes } = require("../custom-choice-storage.js");

// ✅ Generic query wrapper
// Generic helper
async function queryAnchor(tableName, id, notes, client) {
  let queryText, values;

  if (notes !== undefined) {
    queryText = `
      INSERT INTO "${tableName}" ("id", "notes")
      VALUES ($1, $2)
      ON CONFLICT (id) DO UPDATE
        SET "notes" = EXCLUDED."notes"
      RETURNING *;
    `;
    values = [id, notes];
  } else {
    queryText = `
      INSERT INTO "${tableName}" ("id")
      VALUES ($1)
      ON CONFLICT (id) DO NOTHING
      RETURNING "id";
    `;
    values = [id];
  }

  const result = await (client ? client.query(queryText, values) : query(queryText, values));
  return result.rows[0];
}

async function VisualAcuity(id, notes) {
  return queryAnchor("VisualAcuity", id);
}

async function MaintenanceMedication(id, notes, client) {
  return queryAnchor("MaintenanceMedication", id, notes, client);
}

async function MedicalHistory(id, _notes, client) {
  return queryAnchor("MedicalHistory", id, undefined, client);
}

async function Hospitalization(id, _notes, client) {
  return queryAnchor("Hospitalization", id, undefined, client);
}

async function Operation(id, _notes, client) {
  return queryAnchor("Operation", id, undefined, client);
}

async function Immunization(id, _notes, client) {
  return queryAnchor("Immunization", id, undefined, client);
}

async function DentalProcedure(id, _notes, client) {
  return queryAnchor("DentalProcedure", id, undefined, client);
}

async function Allergy(id, _notes, client) {
  return queryAnchor("Allergy", id, undefined, client);
}

async function OralAppliance(id, notes, customFields = {}) {
  const storedNotes = encodeOralApplianceNotes(notes, customFields);
  return queryAnchor("OralAppliance", id, storedNotes);
}

async function DentalRecord(id, notes) {
  return queryAnchor("DentalRecord", id, notes);
}

module.exports = {
  VisualAcuity, MedicalHistory, Hospitalization,
  Operation, Immunization, DentalProcedure,
  MaintenanceMedication, Allergy,
  OralAppliance, DentalRecord

};
