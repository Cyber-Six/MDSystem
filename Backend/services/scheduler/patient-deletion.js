function quoteIdentifier(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(identifier || ''))) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

async function hasTableColumn(client, tableName, columnName) {
  const result = await client.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name = $2
     LIMIT 1`,
    [tableName, columnName]
  );

  return result.rows.length > 0;
}

async function deleteRowsByIdColumnIfExists(client, tableName, columnName, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;

  const exists = await hasTableColumn(client, tableName, columnName);
  if (!exists) return 0;

  const query = `DELETE FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(columnName)}::text = ANY($1::text[])`;
  const result = await client.query(query, [ids]);
  return Number(result.rowCount) || 0;
}

async function selectColumnValuesByFilter(client, {
  tableName,
  selectColumn = 'id',
  filterColumn = 'id',
  filterValues = [],
}) {
  if (!Array.isArray(filterValues) || filterValues.length === 0) return [];

  const [hasSelectColumn, hasFilterColumn] = await Promise.all([
    hasTableColumn(client, tableName, selectColumn),
    hasTableColumn(client, tableName, filterColumn),
  ]);

  if (!hasSelectColumn || !hasFilterColumn) return [];

  const query = `
    SELECT DISTINCT ${quoteIdentifier(selectColumn)}::text AS value
    FROM ${quoteIdentifier(tableName)}
    WHERE ${quoteIdentifier(filterColumn)}::text = ANY($1::text[])
  `;

  const result = await client.query(query, [filterValues]);
  return [...new Set(
    (result.rows || [])
      .map((row) => String(row.value || '').trim())
      .filter(Boolean)
  )];
}

async function deleteNonCascadeChildrenByRootIds(client, rootTableNames, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  if (!Array.isArray(rootTableNames) || rootTableNames.length === 0) return 0;

  const fkResult = await client.query(
    `SELECT
       tc.constraint_name,
       tc.table_name AS child_table,
       ccu.table_name AS parent_table,
       rc.delete_rule,
       array_agg(kcu.column_name ORDER BY kcu.ordinal_position) AS child_columns
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu
       ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
     JOIN information_schema.constraint_column_usage ccu
       ON tc.constraint_name = ccu.constraint_name
      AND tc.table_schema = ccu.table_schema
     JOIN information_schema.referential_constraints rc
       ON tc.constraint_name = rc.constraint_name
      AND tc.table_schema = rc.constraint_schema
     WHERE tc.constraint_type = 'FOREIGN KEY'
       AND tc.table_schema = 'public'
       AND ccu.table_schema = 'public'
       AND ccu.table_name = ANY($1::text[])
     GROUP BY tc.constraint_name, tc.table_name, ccu.table_name, rc.delete_rule`,
    [rootTableNames]
  );

  let totalDeleted = 0;
  const processedKeys = new Set();

  for (const row of fkResult.rows || []) {
    const deleteRule = String(row.delete_rule || '').toUpperCase();
    const childTable = String(row.child_table || '').trim();
    const childColumns = Array.isArray(row.child_columns) ? row.child_columns : [];

    if (!childTable || deleteRule === 'CASCADE') continue;
    if (rootTableNames.includes(childTable)) continue;
    if (childColumns.length !== 1) continue;

    const childColumn = String(childColumns[0] || '').trim();
    if (!childColumn) continue;

    const dedupeKey = `${childTable}.${childColumn}`;
    if (processedKeys.has(dedupeKey)) continue;
    processedKeys.add(dedupeKey);

    totalDeleted += await deleteRowsByIdColumnIfExists(client, childTable, childColumn, ids);
  }

  return totalDeleted;
}

async function deletePatientRecords(client, ids) {
  const patientUpdateLogIds = await selectColumnValuesByFilter(client, {
    tableName: 'patientUpdateLog',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const consultationIds = await selectColumnValuesByFilter(client, {
    tableName: 'Consultation',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const consultationOutcomeIds = await selectColumnValuesByFilter(client, {
    tableName: 'ConsultationOutcome',
    selectColumn: 'id',
    filterColumn: 'consultationId',
    filterValues: consultationIds,
  });

  const healthChatIds = await selectColumnValuesByFilter(client, {
    tableName: 'HealthChat',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const medicineRequestLogIds = await selectColumnValuesByFilter(client, {
    tableName: 'MedicineRequestLog',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const medicineTransactionLogIds = await selectColumnValuesByFilter(client, {
    tableName: 'MedicineTransactionLog',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const supplyTransactionLogIds = await selectColumnValuesByFilter(client, {
    tableName: 'SupplyTransactionLog',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const patientDocumentIds = await selectColumnValuesByFilter(client, {
    tableName: 'PatientDocuments',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const patientSlotIds = await selectColumnValuesByFilter(client, {
    tableName: 'patientSlot',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const dentalRecordIds = await selectColumnValuesByFilter(client, {
    tableName: 'DentalRecord',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const vitalSignsIds = await selectColumnValuesByFilter(client, {
    tableName: 'VitalSigns',
    selectColumn: 'id',
    filterColumn: 'patientId',
    filterValues: ids,
  });

  const patientUpdateNestedParents = [
    'profileRecord',
    'MedicalHistory',
    'Hospitalization',
    'Operation',
    'Immunization',
    'Allergy',
    'OralAppliance',
    'DentalProcedure',
    'VisualAcuity',
  ];

  for (const tableName of patientUpdateNestedParents) {
    await deleteNonCascadeChildrenByRootIds(client, [tableName], patientUpdateLogIds);
  }

  await deleteNonCascadeChildrenByRootIds(client, ['ConsultationOutcome'], consultationOutcomeIds);
  await deleteNonCascadeChildrenByRootIds(client, ['MedicineRequestLog'], medicineRequestLogIds);
  await deleteNonCascadeChildrenByRootIds(client, ['MedicineTransactionLog'], medicineTransactionLogIds);
  await deleteNonCascadeChildrenByRootIds(client, ['SupplyTransactionLog'], supplyTransactionLogIds);
  await deleteNonCascadeChildrenByRootIds(client, ['HealthChat'], healthChatIds);
  await deleteNonCascadeChildrenByRootIds(client, ['PatientDocuments'], patientDocumentIds);
  await deleteNonCascadeChildrenByRootIds(client, ['patientSlot'], patientSlotIds);
  await deleteNonCascadeChildrenByRootIds(client, ['DentalRecord'], dentalRecordIds);
  await deleteNonCascadeChildrenByRootIds(client, ['patientUpdateLog'], patientUpdateLogIds);

  const targetedIdDeletes = [
    { table: 'ConsultationOutcome', ids: consultationOutcomeIds },
    { table: 'Consultation', ids: consultationIds },
    { table: 'HealthChat', ids: healthChatIds },
    { table: 'MedicineRequestLog', ids: medicineRequestLogIds },
    { table: 'MedicineTransactionLog', ids: medicineTransactionLogIds },
    { table: 'SupplyTransactionLog', ids: supplyTransactionLogIds },
    { table: 'PatientDocuments', ids: patientDocumentIds },
    { table: 'patientSlot', ids: patientSlotIds },
    { table: 'patientUpdateLog', ids: patientUpdateLogIds },
    { table: 'VitalSigns', ids: vitalSignsIds },
    { table: 'DentalRecord', ids: dentalRecordIds },
  ];

  for (const target of targetedIdDeletes) {
    await deleteRowsByIdColumnIfExists(client, target.table, 'id', target.ids);
  }

  const preCleanupTargets = [
    { table: 'UsersPreferences', column: 'id' },
    { table: 'UsersPersonalLog', column: 'user_id' },
    { table: 'UserLoginAttempt', column: 'user_id' },
    { table: 'patientRawDocument', column: 'patientId' },
    { table: 'schedulerWhitelist', column: 'patientId' },
  ];

  for (const target of preCleanupTargets) {
    await deleteRowsByIdColumnIfExists(
      client,
      target.table,
      target.column,
      ids
    );
  }

  await deleteNonCascadeChildrenByRootIds(
    client,
    ['UserCredentials', 'UsersPersonal', 'Patients'],
    ids
  );

  await client.query('DELETE FROM "Patients" WHERE id::text = ANY($1::text[])', [ids]);
  await client.query('DELETE FROM "UsersPersonal" WHERE id::text = ANY($1::text[])', [ids]);
  const result = await client.query('DELETE FROM "UserCredentials" WHERE id::text = ANY($1::text[])', [ids]);
  if (result.rowCount !== ids.length) throw new Error('Patient deletion count mismatch');
}

module.exports = { deletePatientRecords };
