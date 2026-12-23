const db = require('../../config/db.js');
const logger = require('../../utils/logger.js');
const redis = require('../../config/redis.js');

/**
 * Analytics Query Module
 *
 * Add your query functions here. Each function should:
 * - Accept (branch, startDate, endDate) parameters
 * - Return { labels: string[], values: number[], total: number }
 *
 * Register queries in QUERY_HANDLERS below.
 */

// ============================================================
// CACHE CONFIGURATION
// ============================================================

const CACHE_TTL = 300; // 5 minutes
const CACHE_PREFIX = 'analytics:';

function getCacheKey(dataType, branch, startDate, endDate) {
  return `${CACHE_PREFIX}${REGISTRATION_TITLES[dataType] ? 'registrations:' : ''}${dataType}:${branch}:${startDate}:${endDate}`;
}

async function getCachedResult(key) {
  try {
    const cached = await redis.getKey(key);
    if (cached) {
      logger.debug(`Analytics cache HIT: ${key}`);
      return JSON.parse(cached);
    }
  } catch {
    // Cache miss or Redis unavailable — proceed without cache
  }
  return null;
}

async function setCachedResult(key, data) {
  try {
    await redis.setKey(key, JSON.stringify(data), CACHE_TTL);
  } catch {
    // Redis unavailable — silently skip caching
  }
}

// ============================================================
// PARAMETERIZED BRANCH FILTER HELPER
// ============================================================

/**
 * Builds a parameterized branch filter and returns the clause + params.
 * @param {string} branch - 'Both', 'Manila', or 'QuezonCity'
 * @param {string} alias - Table alias for UsersPersonal (default: 'up')
 * @param {number} paramIndex - Starting $N index for the branch param
 * @returns {{ clause: string, params: string[] }}
 */
function branchFilter(branch, alias = 'up', paramIndex = 3) {
  if (branch === 'Both') return { clause: '', params: [] };
  return { clause: `AND ${alias}."branch" = $${paramIndex}`, params: [branch] };
}

/**
 * Normalize sex input to supported analytics filter values.
 * Returns null when the value is not a supported filter option.
 */
function normalizeSexFilterValue(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'all') return null;
  if (normalized === 'male') return 'male';
  if (normalized === 'female') return 'female';
  if (normalized === 'unknown') return 'unknown';
  return null;
}

const AGE_GROUP_CANONICAL = Object.freeze([
  'Under 17',
  '17–20',
  '21–25',
  '26–30',
  '31–40',
  '41+',
  'Unknown',
]);

const AGE_GROUP_ALIASES = Object.freeze({
  under17: 'Under 17',
  'under-17': 'Under 17',
  'under 17': 'Under 17',
  '17-20': '17–20',
  '17–20': '17–20',
  '21-25': '21–25',
  '21–25': '21–25',
  '26-30': '26–30',
  '26–30': '26–30',
  '31-40': '31–40',
  '31–40': '31–40',
  '41+': '41+',
  '41plus': '41+',
  unknown: 'Unknown',
});

const STUDENT_TYPE_CANONICAL = Object.freeze([
  'Grade11', 'Grade12', 'Freshman', 'Sophomore', 'Junior', 'Senior',
  'Masteral', 'Doctorate', 'Transferee', 'Returnee',
]);

const STUDENT_TYPE_ALIASES = Object.freeze({
  ...Object.fromEntries(STUDENT_TYPE_CANONICAL.map(label => [label.toLowerCase(), label])),
  freshmen: 'Freshman',
  freshmennewstudent: 'Freshman',
  firstyear: 'Freshman',
  year1: 'Freshman',
  secondyear: 'Sophomore',
  year2: 'Sophomore',
  oldstudent: 'Junior',
  thirdyear: 'Junior',
  year3: 'Junior',
  fourthyear: 'Senior',
  year4: 'Senior',
});

function normalizeStudentTypeValue(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normalized) return null;
  return STUDENT_TYPE_ALIASES[normalized] || null;
}

function normalizeAgeGroupFilterValue(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'all') return null;
  return AGE_GROUP_ALIASES[normalized] || null;
}

function ageBracketCaseExpr(alias = 'up') {
  return `
    CASE
      WHEN ${alias}."date_of_birth" IS NULL OR ${alias}."date_of_birth" > CURRENT_DATE THEN 'Unknown'
      WHEN DATE_PART('year', AGE(${alias}."date_of_birth")) < 17 THEN 'Under 17'
      WHEN DATE_PART('year', AGE(${alias}."date_of_birth")) <= 20 THEN '17–20'
      WHEN DATE_PART('year', AGE(${alias}."date_of_birth")) <= 25 THEN '21–25'
      WHEN DATE_PART('year', AGE(${alias}."date_of_birth")) <= 30 THEN '26–30'
      WHEN DATE_PART('year', AGE(${alias}."date_of_birth")) <= 40 THEN '31–40'
      ELSE '41+'
    END
  `;
}

function ageGroupFilterClause(options = {}, patientIdExpr = 'p.id', startIdx = 3) {
  const cleanedAgeGroup = options.ageGroup ? String(options.ageGroup).trim() : '';
  const normalizedAgeGroup = normalizeAgeGroupFilterValue(cleanedAgeGroup);

  if (!normalizedAgeGroup) {
    return { clause: '', params: [], nextIndex: startIdx };
  }

  const clause = ` AND ${patientIdExpr} IN (
    SELECT p_age.id
    FROM "Patients" p_age
    INNER JOIN "UsersPersonal" up_age ON up_age.id = p_age.id
    WHERE ${ageBracketCaseExpr('up_age')} = $${startIdx}
  )`;

  return {
    clause,
    params: [normalizedAgeGroup],
    nextIndex: startIdx + 1,
  };
}

/**
 * Generate SQL WHERE clause fragment to filter patients by department, program, sex, or age group.
 * @param {object} options - { department?: string, sex?: string, ageGroup?: string }
 * @param {string} patientIdExpr - SQL expression for patient ID (e.g. 'p.id')
 * @param {number} startIdx - Starting $N param index (after existing params)
 * @returns {{ clause: string, params: any[], nextIndex: number }}
 */
const LATEST_APPROVED_PROFILE = `
  SELECT DISTINCT ON (pul."patientId") pul."patientId", pr.id, pr.profile_type
  FROM "patientUpdateLog" pul
  JOIN "profileRecord" pr ON pr.id = pul.id
  WHERE pul.status = 'Approved'
  ORDER BY pul."patientId", pul.created_at DESC, pul.id DESC
`;

function patientCohortClause(options, patientId, startIndex) {
  const { population, programId, departmentId, positionId } = options;
  const employeeSelection = departmentId || positionId;
  if (!population && !programId && !employeeSelection) return { clause: '', params: [] };

  const params = [];
  const bind = (value) => `$${startIndex + params.push(value) - 1}`;
  const types = [];
  if (population !== 'Employee' && (programId || !employeeSelection)) {
    const program = programId ? ` AND sp."programId" = ${bind(programId)}` : '';
    types.push(`(uc.identity = 'Student'${program})`);
  }
  if (population !== 'Student' && (employeeSelection || !programId)) {
    const department = departmentId ? ` AND ep."departmentId" = ${bind(departmentId)}` : '';
    const position = positionId ? ` AND ep."positionId" = ${bind(positionId)}` : '';
    types.push(`(uc.identity = 'Employee'${department}${position})`);
  }
  const profileJoins = programId || employeeSelection ? `
      LEFT JOIN LATERAL (
        SELECT pr.id, pr.profile_type
        FROM "patientUpdateLog" pul
        JOIN "profileRecord" pr ON pr.id = pul.id
        WHERE pul."patientId" = uc.id AND pul.status = 'Approved'
        ORDER BY pul.created_at DESC, pul.id DESC LIMIT 1
      ) profile ON TRUE
      LEFT JOIN student_profile sp ON sp."profileId" = profile.id AND profile.profile_type = 'Student'
      LEFT JOIN employee_profile ep ON ep."profileId" = profile.id AND profile.profile_type = 'Employee'` : '';
  return {
    clause: ` AND EXISTS (
      SELECT 1 FROM "UserCredentials" uc ${profileJoins}
      WHERE uc.id = ${patientId} AND up.branch IN ('Manila', 'QuezonCity')
        AND (${types.join(' OR ') || 'FALSE'})
    )`,
    params,
  };
}

function profileFilterClause(options = {}, patientIdExpr = 'p.id', startIdx = 3) {
  let clause = '';
  const params = [];

  // Normalize and trim input values to prevent empty strings from being passed
  const cleanedDept = options.department ? String(options.department).trim() : '';
  const cleanedSex = options.sex ? String(options.sex).trim() : '';

  const cohort = patientCohortClause(options, patientIdExpr, startIdx);
  clause += cohort.clause;
  params.push(...cohort.params);
  startIdx += cohort.params.length;

  if (cleanedDept) {
    // Filter by department OR program (since both are treated as department filter from frontend)
    clause += ` AND ${patientIdExpr} IN (
      SELECT latest_df."patientId" FROM (${LATEST_APPROVED_PROFILE}) latest_df
      LEFT JOIN "profileRecord" pr_df ON pr_df.id = latest_df.id AND pr_df.profile_type = 'Employee'
      LEFT JOIN "employee_profile" ep_df ON ep_df."profileId" = pr_df.id
      LEFT JOIN "profileRecord" pr_prog ON pr_prog.id = latest_df.id AND pr_prog.profile_type = 'Student'
      LEFT JOIN "student_profile" sp_prog ON sp_prog."profileId" = pr_prog.id
      LEFT JOIN "student_programs" spg ON spg.id = sp_prog."programId"
      LEFT JOIN employee_departments ed_df ON ed_df.id = ep_df."departmentId"
      WHERE COALESCE(ed_df.label, ep_df.department) = $${startIdx} OR spg.label = $${startIdx}
    )`;
    params.push(cleanedDept);
    startIdx++;
  }

  if (cleanedSex) {
    const normalizedSex = normalizeSexFilterValue(cleanedSex);
    if (normalizedSex) {
      clause += ` AND LOWER(COALESCE(NULLIF(TRIM(up.sex::text), ''), 'unknown')) = LOWER($${startIdx})`;
      params.push(normalizedSex);
      startIdx++;
    }
  }

  const ageFilter = ageGroupFilterClause(options, patientIdExpr, startIdx);
  clause += ageFilter.clause;
  params.push(...ageFilter.params);
  startIdx = ageFilter.nextIndex;

  return { clause, params, nextIndex: startIdx };
}

function employeeDepartmentScopedFilterClause(department, paramIndex, alias = 'ep') {
  const cleanedDepartment = typeof department === 'string' ? department.trim() : '';
  if (!cleanedDepartment) {
    return { clause: '', params: [], nextIndex: paramIndex };
  }

  return {
    clause: `AND ${alias}.department = $${paramIndex}`,
    params: [cleanedDepartment],
    nextIndex: paramIndex + 1,
  };
}

function studentProgramScopedFilterClause(program, paramIndex, alias = 'pp') {
  const cleanedProgram = typeof program === 'string' ? program.trim() : '';
  if (!cleanedProgram) {
    return { clause: '', params: [], nextIndex: paramIndex };
  }

  return {
    clause: `AND ${alias}.program = $${paramIndex}`,
    params: [cleanedProgram],
    nextIndex: paramIndex + 1,
  };
}

// ============================================================
// DATE GROUPING HELPER
// ============================================================

const VALID_GROUP_BY = ['hourly', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

/**
 * Returns SQL expression and alias for date grouping.
 * @param {string} groupBy - 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly'
 * @param {string} dateColumn - The date column to group by
 * @returns {{ expr: string, alias: string }}
 */
function dateGroupExpr(groupBy, dateColumn) {
  switch (groupBy) {
    case 'hourly':
      return { expr: `TO_CHAR(${dateColumn}, 'YYYY-MM-DD HH24:00')`, alias: 'period' };
    case 'daily':
      return { expr: `TO_CHAR(${dateColumn}, 'YYYY-MM-DD')`, alias: 'period' };
    case 'weekly':
      return { expr: `TO_CHAR(date_trunc('week', ${dateColumn}), 'IYYY-"W"IW')`, alias: 'period' };
    case 'quarterly':
      return { expr: `TO_CHAR(${dateColumn}, 'YYYY-"Q"Q')`, alias: 'period' };
    case 'yearly':
      return { expr: `TO_CHAR(${dateColumn}, 'YYYY')`, alias: 'period' };
    case 'monthly':
    default:
      return { expr: `TO_CHAR(${dateColumn}, 'YYYY-MM')`, alias: 'period' };
  }
}

/**
 * Builds a location filter for inventory/appointment entities where branch values
 * are Manila | QuezonCity | Both but source locations are Arlegui | Casal | QuezonCity.
 * @param {string} branch
 * @param {string} alias - table alias that owns a `location` column
 * @param {number} paramIndex
 * @returns {{ clause: string, params: any[] }}
 */
function inventoryLocationFilter(branch, alias = 'mb', paramIndex = 3) {
  if (branch === 'Both') return { clause: '', params: [] };
  if (branch === 'Manila') {
    return {
      clause: `AND ${alias}.location = ANY($${paramIndex}::"LocationDesignation"[])`,
      params: [['Arlegui', 'Casal']],
    };
  }
  return {
    clause: `AND ${alias}.location = $${paramIndex}::"LocationDesignation"`,
    params: ['QuezonCity'],
  };
}

function quantile(sortedValues, q) {
  if (!Array.isArray(sortedValues) || sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const position = (sortedValues.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  const next = sortedValues[base + 1];
  if (next !== undefined) {
    return sortedValues[base] + rest * (next - sortedValues[base]);
  }
  return sortedValues[base];
}

function lifestyleSummary(values) {
  if (!values.length) return { mean: 0, median: 0, mode: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  // Reuse the sorted median sample for the mode. On ties the smaller value wins.
  values.sort((a, b) => a - b);
  let mode = values[0];
  let longest = 0;
  let run = 0;
  for (let i = 0; i < values.length; i++) {
    run = values[i] === values[i - 1] ? run + 1 : 1;
    if (run > longest) {
      mode = values[i];
      longest = run;
    }
  }
  return { mean: roundNumber(mean), median: roundNumber(quantile(values, 0.5)), mode: roundNumber(mode) };
}

function roundNumber(value, precision = 2) {
  if (!Number.isFinite(Number(value))) return 0;
  return Number(Number(value).toFixed(precision));
}

function toFindingKey(label, fallbackIndex = 0) {
  const cleaned = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return `finding${fallbackIndex || ''}`;

  const parts = cleaned.split(' ');
  return parts
    .map((part, index) => {
      if (index === 0) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join('');
}

function titleFromDataType(dataType) {
  return String(dataType || '')
    .split('-')
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ') || 'No Data Available';
}

function buildBoxSummary(values = [], precision = 2) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = values.sort((a, b) => a - b);
  return {
    min: roundNumber(sorted[0], precision),
    q1: roundNumber(quantile(sorted, 0.25), precision),
    median: roundNumber(quantile(sorted, 0.5), precision),
    q3: roundNumber(quantile(sorted, 0.75), precision),
    max: roundNumber(sorted[sorted.length - 1], precision),
    count: sorted.length,
  };
}

// ============================================================
// QUERY FUNCTIONS - Add your custom queries here
// ============================================================

/**
 * Consultations by Type (Medical vs Dental)
 */
async function consultationsByType(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  
  const result = await db.query(`
    SELECT c.type, COUNT(*) as count
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY c.type ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.type);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Consultations by Mode (Onsite vs Virtual)
 */
async function consultationsByMode(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT c.mode, COUNT(*) as count
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY c.mode ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.mode);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Top 10 Diagnoses by ICD Code
 */
async function topDiagnoses(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT COALESCE(icd.title, cd."diagnosisName") as diagnosis, icd.code as icd_code, COUNT(*) as count
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    LEFT JOIN "ICDLookup" icd ON cd."icdId" = icd.id
    WHERE co."recordedAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY icd.title, cd."diagnosisName", icd.code ORDER BY count DESC LIMIT 10
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.icd_code ? `${r.diagnosis} (${r.icd_code})` : r.diagnosis);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Diagnoses by Type (Primary, Secondary, etc.)
 */
async function diagnosesByType(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT cd."diagnosisType", COUNT(*) as count
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE co."recordedAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY cd."diagnosisType" ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.diagnosisType);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * BMI Trends Over Time (supports daily/weekly/monthly/quarterly/yearly grouping)
 */
async function bmiTrends(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const groupBy = VALID_GROUP_BY.includes(options.groupBy) ? options.groupBy : 'monthly';
  const dg = dateGroupExpr(groupBy, 'vs.created_at');
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ${dg.expr} as ${dg.alias},
      ROUND(AVG(vs.weight_kg / POWER(vs.height_cm / 100, 2))::numeric, 2) as avg_bmi,
      COUNT(*) as sample_count
    FROM "VitalSigns" vs
    INNER JOIN "Patients" p ON vs."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE vs.created_at BETWEEN $1 AND $2 AND vs.height_cm > 0 AND vs.weight_kg > 0 ${bf.clause} ${pf.clause}
    GROUP BY ${dg.expr} ORDER BY ${dg.alias}
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.period);
  const values = result.rows.map(r => parseFloat(r.avg_bmi));
  const total = result.rows.reduce((sum, r) => sum + parseInt(r.sample_count), 0);
  return { labels, values, total, groupBy };
}

/**
 * Blood Pressure Trends Over Time (supports daily/weekly/monthly/quarterly/yearly grouping)
 * Parses BP format "systolic/diastolic" (e.g. "120/80") and returns both averages.
 */
async function bloodPressureTrends(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const groupBy = VALID_GROUP_BY.includes(options.groupBy) ? options.groupBy : 'monthly';
  const dg = dateGroupExpr(groupBy, 'vs.created_at');
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ${dg.expr} as ${dg.alias},
      ROUND(AVG(CAST(SPLIT_PART(vs.blood_pressure, '/', 1) AS INTEGER))::numeric, 1) as avg_systolic,
      ROUND(AVG(CAST(SPLIT_PART(vs.blood_pressure, '/', 2) AS INTEGER))::numeric, 1) as avg_diastolic,
      COUNT(*) as sample_count
    FROM "VitalSigns" vs
    INNER JOIN "Patients" p ON vs."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE vs.created_at BETWEEN $1 AND $2 AND vs.blood_pressure IS NOT NULL
    AND vs.blood_pressure ~ '^[0-9]+/[0-9]+$' ${bf.clause} ${pf.clause}
    GROUP BY ${dg.expr} ORDER BY ${dg.alias}
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.period);
  const values = result.rows.map(r => parseFloat(r.avg_systolic));
  const diastolicValues = result.rows.map(r => parseFloat(r.avg_diastolic));
  const total = result.rows.reduce((sum, r) => sum + parseInt(r.sample_count), 0);
  return { labels, values, diastolicValues, total, groupBy };
}

/**
 * Immunization Coverage Rate by Vaccine Type
 */
async function immunizationCoverage(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'pul."patientId"', baseParams.length + 1);
  const result = await db.query(`
    SELECT dtc.name as vaccine, COUNT(DISTINCT pul."patientId") as patient_count, SUM(ir."doseNumber") as total_doses
    FROM "ImmunizationRecord" ir
    INNER JOIN "Immunization" i ON ir."immunizationId" = i.id
    INNER JOIN "patientUpdateLog" pul ON i.id = pul.id
    LEFT JOIN catalog_alias alias_entry ON alias_entry.catalog = 'DomainTypeCatalog' AND alias_entry.source_id = ir."vaccineTypeId"
    INNER JOIN "DomainTypeCatalog" dtc ON COALESCE(alias_entry.target_id, ir."vaccineTypeId") = dtc.id
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    WHERE ir."immunizationDate" BETWEEN $1 AND $2 AND dtc.domain = 'Immunization' AND pul.status = 'Approved' ${bf.clause} ${pf.clause}
    GROUP BY dtc.name ORDER BY patient_count DESC LIMIT 10
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.vaccine);
  const values = result.rows.map(r => parseInt(r.patient_count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Top Dental Procedures
 */
async function dentalProcedures(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'pul."patientId"', baseParams.length + 1);
  const result = await db.query(`
    SELECT dtc.name as procedure, COUNT(*) as count
    FROM "DentalProcedureRecord" dpr
    INNER JOIN "DentalProcedure" dp ON dpr."dentalProcedureId" = dp.id
    INNER JOIN "patientUpdateLog" pul ON dp.id = pul.id
    LEFT JOIN catalog_alias alias_entry ON alias_entry.catalog = 'DomainTypeCatalog' AND alias_entry.source_id = dpr."procedureTypeId"
    INNER JOIN "DomainTypeCatalog" dtc ON COALESCE(alias_entry.target_id, dpr."procedureTypeId") = dtc.id
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    WHERE dpr."procedureDate" BETWEEN $1 AND $2 AND dtc.domain = 'DentalProcedure' ${bf.clause} ${pf.clause}
    GROUP BY dtc.name ORDER BY count DESC LIMIT 10
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.procedure);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Lifestyle Risk Factors Prevalence
 */
async function lifestyleRisks(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'pul."patientId"', baseParams.length + 1);
  const result = await db.query(`
    SELECT
      SUM(CASE WHEN l.smoker = true THEN 1 ELSE 0 END) as smokers,
      SUM(CASE WHEN l."alcoholConsumer" = true THEN 1 ELSE 0 END) as alcohol_consumers,
      SUM(CASE WHEN l."vapeUser" = true THEN 1 ELSE 0 END) as vape_users,
      COUNT(*) as total_records
    FROM "Lifestyle" l
    INNER JOIN "patientUpdateLog" pul ON l.id = pul.id
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    WHERE pul.created_at BETWEEN $1 AND $2 AND pul.status = 'Approved' ${bf.clause} ${pf.clause}
  `, [...baseParams, ...pf.params]);

  if (result.rows.length === 0) {
    return { labels: [], values: [], rawCounts: [], total: 0, unit: 'percentage' };
  }

  const row = result.rows[0];
  const labels = ['Smokers', 'Alcohol Consumers', 'Vape Users'];
  const rawCounts = [
    parseInt(row.smokers || 0),
    parseInt(row.alcohol_consumers || 0),
    parseInt(row.vape_users || 0)
  ];
  const total = parseInt(row.total_records || 0);
  const values = total > 0
    ? rawCounts.map((count) => roundNumber((count / total) * 100, 2))
    : rawCounts.map(() => 0);

  return {
    labels,
    values,
    rawCounts,
    total,
    unit: 'percentage',
  };
}

/**
 * Allergy Prevalence by Type
 */
async function allergyByType(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'pul."patientId"', baseParams.length + 1);
  const result = await db.query(`
    SELECT ac.type, COUNT(*) as count
    FROM "AllergyRecord" ar
    INNER JOIN "Allergy" a ON ar."allergyId" = a.id
    INNER JOIN "patientUpdateLog" pul ON a.id = pul.id
    INNER JOIN "AllergenCatalog" ac ON ar."allergenCatalogId" = ac.id
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    WHERE pul.created_at BETWEEN $1 AND $2 AND pul.status = 'Approved' ${bf.clause} ${pf.clause}
    GROUP BY ac.type ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.type);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Allergy by Severity
 */
async function allergyBySeverity(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'pul."patientId"', baseParams.length + 1);
  const result = await db.query(`
    SELECT ar.severity, COUNT(*) as count
    FROM "AllergyRecord" ar
    INNER JOIN "Allergy" a ON ar."allergyId" = a.id
    INNER JOIN "patientUpdateLog" pul ON a.id = pul.id
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    WHERE pul.created_at BETWEEN $1 AND $2 AND pul.status = 'Approved' ${bf.clause} ${pf.clause}
    GROUP BY ar.severity
    ORDER BY CASE ar.severity WHEN 'Severe' THEN 1 WHEN 'Moderate' THEN 2 WHEN 'Mild' THEN 3 WHEN 'Unknown' THEN 4 END
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.severity);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Appointment Usage per Category (Student/Employee)
 */
async function appointmentsByCategory(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT p.profile as category, COUNT(*) as count
    FROM "patientSlot" ps
    INNER JOIN "ScheduleDateEntity" sde ON sde.id = ps."slotEntityId"
    INNER JOIN "Patients" p ON ps."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE sde."scheduledDate" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY p.profile ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.category);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Appointment Status Distribution
 */
async function appointmentsByStatus(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ps.status, COUNT(*) as count
    FROM "patientSlot" ps
    INNER JOIN "ScheduleDateEntity" sde ON sde.id = ps."slotEntityId"
    INNER JOIN "Patients" p ON ps."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE sde."scheduledDate" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY ps.status ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.status);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Appointments by Session (Morning/Afternoon)
 */
async function appointmentsBySession(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ps.session, COUNT(*) as count
    FROM "patientSlot" ps
    INNER JOIN "ScheduleDateEntity" sde ON sde.id = ps."slotEntityId"
    INNER JOIN "Patients" p ON ps."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE sde."scheduledDate" BETWEEN $1 AND $2 AND ps.session IS NOT NULL ${bf.clause} ${pf.clause}
    GROUP BY ps.session ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.session);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total };
}

/**
 * Consultation Trends (supports daily/weekly/monthly/quarterly/yearly grouping)
 */
async function consultationCounts(branch, startDate, endDate, options, expression) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ${expression} as period, COUNT(*) as count
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY ${expression} ORDER BY period
  `, [...baseParams, ...pf.params]);

  return result.rows;
}

async function consultationsByWeekday(branch, startDate, endDate, options = {}) {
  const rows = await consultationCounts(branch, startDate, endDate, options,
    'EXTRACT(ISODOW FROM c."createdAt")::int');
  const counts = new Map(rows.map(row => [Number(row.period), Number(row.count)]));
  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  // Only include weekdays that occur in this window. A missing day in scope is zero.
  const start = new Date(startDate.slice(0, 10));
  const end = new Date(endDate.slice(0, 10));
  const days = Math.floor((end - start) / 86400000) + 1;
  const first = (start.getUTCDay() + 6) % 7;
  const labels = [];
  const values = [];
  weekdays.forEach((day, index) => {
    if ((index - first + 7) % 7 >= days) return;
    labels.push(day);
    values.push(counts.get(index + 1) || 0);
  });
  return { labels, values, total: values.reduce((a, b) => a + b, 0) };
}

async function consultationTrends(branch, startDate, endDate, options = {}) {
  const groupBy = VALID_GROUP_BY.includes(options.groupBy) ? options.groupBy : 'monthly';
  const dg = dateGroupExpr(groupBy, 'c."createdAt"');
  const rows = await consultationCounts(branch, startDate, endDate, options, dg.expr);
  const labels = rows.map(r => r.period);
  const values = rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, val) => sum + val, 0);
  return { labels, values, total, groupBy };
}

// ============================================================
// EMR / GENERAL / INVENTORY / ADVANCED APPOINTMENT QUERIES
// ============================================================

/**
 * Female reproductive health overview from OB-GYN records.
 */
async function femaleReproductiveHealth(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const result = await db.query(`
    SELECT
      COUNT(*)::int AS total_records,
      COUNT(*) FILTER (WHERE oh."hasDysmenorrhea" = true)::int AS dysmenorrhea_count,
      COUNT(*) FILTER (WHERE oh."hasDysmenorrhea" = false)::int AS no_dysmenorrhea_count,
      COUNT(*) FILTER (WHERE COALESCE(NULLIF(TRIM(oh.notes), ''), NULL) IS NOT NULL)::int AS with_notes_count,
      COUNT(*) FILTER (
        WHERE oh."lastMenstrualPeriod" IS NOT NULL
          AND oh."lastMenstrualPeriod" >= (CURRENT_DATE - INTERVAL '35 days')
          AND oh."lastMenstrualPeriod" <= CURRENT_DATE
      )::int AS recent_lmp_count
    FROM "ObGynHistory" oh
    INNER JOIN "patientUpdateLog" pul ON pul.id = oh.id
    INNER JOIN "Patients" p ON p.id = pul."patientId"
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE pul.created_at BETWEEN $1 AND $2
      AND pul.status = 'Approved'
      AND LOWER(COALESCE(up.sex::text, '')) = 'female'
      ${bf.clause} ${pf.clause}
  `, [...baseParams, ...pf.params]);

  const row = result.rows[0] || {};
  const labels = [
    'Has Dysmenorrhea',
    'No Dysmenorrhea',
    'With Clinical Notes',
    'Recent Menstrual Period (<=35d)',
  ];
  const values = [
    parseInt(row.dysmenorrhea_count || 0),
    parseInt(row.no_dysmenorrhea_count || 0),
    parseInt(row.with_notes_count || 0),
    parseInt(row.recent_lmp_count || 0),
  ];
  const total = parseInt(row.total_records || 0);
  return { labels, values, total };
}

/**
 * Lifestyle statistical summary (mean, median, mode) for core quantitative fields.
 * Returns grouped-bar-ready matrix data.
 */
async function lifestyleStatistics(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const result = await db.query(`
    SELECT
      l.smoker,
      l."numberOfCigarettesPerDay",
      l."yearsSmoked",
      l."vapeUser",
      l."yearsVaping"
    FROM "Lifestyle" l
    INNER JOIN "patientUpdateLog" pul ON l.id = pul.id
    INNER JOIN "Patients" p ON p.id = pul."patientId"
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE pul.created_at BETWEEN $1 AND $2
      AND pul.status = 'Approved'
      AND (l.smoker IS TRUE OR l."vapeUser" IS TRUE)
      ${bf.clause} ${pf.clause}
  `, [...baseParams, ...pf.params]);

  // Collect each numeric sample once instead of filtering and copying the entire result three times.
  const cigaretteValues = [];
  const yearsSmokedValues = [];
  const yearsVapingValues = [];
  function collect(list, value) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) list.push(n);
  }
  for (const row of result.rows) {
    if (row.smoker === true) {
      collect(cigaretteValues, row.numberOfCigarettesPerDay);
      collect(yearsSmokedValues, row.yearsSmoked);
    }
    if (row.vapeUser === true) collect(yearsVapingValues, row.yearsVaping);
  }

  const labels = ['Cigarettes per day', 'Years smoked', 'Years vaping'];
  const samples = [cigaretteValues, yearsSmokedValues, yearsVapingValues].map(lifestyleSummary);
  const series = [
    { name: 'Mean', values: samples.map(s => s.mean) },
    { name: 'Median', values: samples.map(s => s.median) },
    { name: 'Mode', values: samples.map(s => s.mode) },
  ];

  return {
    labels,
    values: series[0].values,
    series,
    total: null,
    unit: 'Mixed measures: cigarettes per day and years',
    chartVariant: 'data-table',
  };
}

/**
 * Oral finding prevalence percentages against selected patient population.
 */
async function oralFindingsPercentages(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const allParams = [...baseParams, ...pf.params];

  // A patient is positive if any visit recorded a positive status. Count distinct positives
  // before joining the catalog, avoiding the patient x finding cross product.
  const result = await db.query(`
    WITH visits AS (
      SELECT dr.id, p.id AS patient_id
      FROM "DentalRecord" dr
      INNER JOIN "Patients" p ON p.id = dr."patientId"
      INNER JOIN "UsersPersonal" up ON up.id = p.id
      WHERE dr.created_at BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    ), population AS (
      SELECT COUNT(DISTINCT patient_id)::int AS total_population FROM visits
    ), positives AS (
      SELECT ofr."oralFindingId" AS id, COUNT(DISTINCT v.patient_id)::int AS patients
      FROM visits v
      INNER JOIN "oralFindingRecord" ofr ON ofr."dentalRecordId" = v.id
      WHERE LOWER(TRIM(ofr.status::text)) IN ('true', 't', '1', 'yes', 'present', 'positive', 'active')
      GROUP BY ofr."oralFindingId"
    ), findings AS (
      SELECT catalog.name AS finding_name, COALESCE(SUM(pos.patients), 0)::int AS yes_count,
             COUNT(*)::int AS entries
      FROM "oralFindingCatalog" catalog
      LEFT JOIN positives pos ON pos.id = catalog.id
      WHERE COALESCE(catalog."isActive", true)
      GROUP BY catalog.name
      ORDER BY yes_count DESC, finding_name ASC
      LIMIT 10
    )
    SELECT p.total_population, f.finding_name, f.yes_count,
           p.total_population * f.entries AS assessed_count,
           p.total_population * f.entries - f.yes_count AS no_count
    FROM population p LEFT JOIN findings f ON p.total_population > 0
    ORDER BY f.yes_count DESC, f.finding_name ASC
  `, allParams);
  const totalPopulation = Number(result.rows[0]?.total_population || 0);

  const labels = [];
  const values = [];
  const rawCounts = [];
  const noValues = [];
  const oralFindings = {};
  const usedKeys = new Set();

  result.rows.forEach((row, index) => {
    if (row.assessed_count == null) return;
    const findingName = String(row.finding_name || '').trim() || `Finding ${index + 1}`;
    const yesCount = parseInt(row.yes_count || 0);
    const assessedCount = parseInt(row.assessed_count || 0);
    const noCount = parseInt(row.no_count || 0);
    const yesPercentage = assessedCount ? roundNumber((yesCount / assessedCount) * 100, 2) : 0;
    const noPercentage = assessedCount ? roundNumber((noCount / assessedCount) * 100, 2) : 0;

    labels.push(findingName);
    values.push(yesPercentage);
    rawCounts.push(yesCount);
    noValues.push(noPercentage);

    let findingKey = toFindingKey(findingName, index + 1);
    if (usedKeys.has(findingKey)) {
      findingKey = `${findingKey}${index + 1}`;
    }
    usedKeys.add(findingKey);

    oralFindings[findingKey] = {
      label: findingName,
      yes: yesPercentage,
      no: noPercentage,
      yesCount,
      noCount,
      assessedCount,
    };
  });

  return {
    labels,
    values,
    rawCounts,
    noValues,
    oralFindings,
    total: totalPopulation,
    unit: 'percentage',
    summary: 'Oral Findings Prevalence (Boolean-based percentages).',
  };
}

/**
 * Vital-sign distribution summaries for box-plot rendering.
 */
async function vitalSignsBoxPlot(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const result = await db.query(`
    SELECT
      vs.blood_pressure,
      vs.heart_rate,
      vs.temperature,
      vs.height_cm,
      vs.weight_kg
    FROM "VitalSigns" vs
    INNER JOIN "Patients" p ON vs."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE vs.created_at BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
  `, [...baseParams, ...pf.params]);

  const systolic = [];
  const diastolic = [];
  const heartRate = [];
  const temperature = [];
  const bmi = [];

  for (const row of result.rows) {
    const bp = String(row.blood_pressure || '').match(/^\s*(\d{2,3})\/(\d{2,3})\s*$/);
    if (bp) {
      systolic.push(Number(bp[1]));
      diastolic.push(Number(bp[2]));
    }

    if (Number.isFinite(Number(row.heart_rate)) && Number(row.heart_rate) > 0) {
      heartRate.push(Number(row.heart_rate));
    }

    if (Number.isFinite(Number(row.temperature)) && Number(row.temperature) > 0) {
      temperature.push(Number(row.temperature));
    }

    const height = Number(row.height_cm);
    const weight = Number(row.weight_kg);
    if (Number.isFinite(height) && Number.isFinite(weight) && height > 0 && weight > 0) {
      const value = weight / Math.pow(height / 100, 2);
      if (Number.isFinite(value)) bmi.push(value);
    }
  }

  const summaries = [
    { name: 'Systolic BP', summary: buildBoxSummary(systolic, 1) },
    { name: 'Diastolic BP', summary: buildBoxSummary(diastolic, 1) },
    { name: 'Heart Rate', summary: buildBoxSummary(heartRate, 1) },
    { name: 'Temperature (C)', summary: buildBoxSummary(temperature, 2) },
    { name: 'BMI', summary: buildBoxSummary(bmi, 2) },
  ].filter((row) => row.summary);

  const boxPlot = summaries.map((row) => ({ name: row.name, ...row.summary }));
  const labels = boxPlot.map((row) => row.name);
  const values = boxPlot.map((row) => row.median);

  return {
    labels,
    values,
    boxPlot,
    total: result.rows.length,
    chartVariant: 'box-plot',
  };
}

// Account creation defines the cohort. Profile attributes and credential status
// describe those accounts today, including changes made after registration.
function registrationScope(branch, startDate, endDate, options) {
  const bf = branchFilter(branch, 'up', 3);
  const params = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', params.length + 1);
  return {
    clause: `uc.created_at BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}`,
    params: [...params, ...pf.params],
  };
}

/**
 * Active vs Inactive credential status distribution for patients.
 */
async function patientCredentialStatus(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);

  const result = await db.query(`
    SELECT uc.credentials_status::text AS status, COUNT(DISTINCT p.id)::int AS count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE ${scope.clause}
    GROUP BY uc.credentials_status
  `, scope.params);

  const byStatus = new Map(result.rows.map((row) => [String(row.status || ''), parseInt(row.count)]));
  const active = byStatus.get('Active') || 0;
  const inactive = byStatus.get('Inactive') || 0;
  return {
    labels: ['Active', 'Inactive'],
    values: [active, inactive],
    total: active + inactive,
  };
}

/**
 * Total patient population split by branch (Manila vs Quezon City).
 */
async function patientPopulationByBranch(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);

  const result = await db.query(`
    SELECT
      CASE
        WHEN up.branch::text = 'QuezonCity' THEN 'Quezon City'
        WHEN up.branch::text = 'Manila' THEN 'Manila'
        ELSE up.branch::text
      END AS campus,
      COUNT(DISTINCT p.id)::int AS count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE up.branch::text IN ('Manila', 'QuezonCity') AND ${scope.clause}
    GROUP BY campus
  `, scope.params);

  const byCampus = new Map(result.rows.map((row) => [row.campus, parseInt(row.count)]));
  const labels = ['Manila', 'Quezon City'];
  const rawCounts = [byCampus.get('Manila') || 0, byCampus.get('Quezon City') || 0];
  const total = rawCounts.reduce((sum, value) => sum + value, 0);
  const values = total > 0
    ? rawCounts.map((count) => roundNumber((count / total) * 100, 2))
    : rawCounts.map(() => 0);

  return {
    labels,
    values,
    rawCounts,
    total,
    unit: 'percentage',
  };
}

/**
 * Top consumed medicine items by dispensed unit count.
 */
async function mostConsumedMedicine(branch, startDate, endDate, options = {}) {
  const lf = inventoryLocationFilter(branch, 'mb', 3);
  const baseParams = [startDate, endDate, ...lf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const result = await db.query(`
    SELECT mi.item_name AS item, COUNT(me.id)::int AS count
    FROM "MedicineTransactionLog" mtl
    INNER JOIN "MedicineEntity" me ON me."transactionId" = mtl.id
    INNER JOIN "MedicineBatch" mb ON mb.id = me."batchId"
    INNER JOIN "MedicalItems" mi ON mi.id = mb."medicalItemId"
    INNER JOIN "Patients" p ON p.id = mtl."patientId"
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE mtl.action = 'Issue'
      AND mtl."issuedAt" BETWEEN $1 AND $2
      ${lf.clause} ${pf.clause}
    GROUP BY mi.item_name
    ORDER BY count DESC, mi.item_name ASC
    LIMIT 10
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map((row) => row.item);
  const values = result.rows.map((row) => parseInt(row.count));
  const total = values.reduce((sum, value) => sum + value, 0);
  return { labels, values, total };
}

/**
 * Top consumed supply items by issued unit count.
 * Requires SupplyTransactionLog to preserve the selected-period issue history.
 */
async function mostConsumedSupply(branch, startDate, endDate, options = {}) {
  const supplyLogCheck = await db.query(`SELECT to_regclass('"SupplyTransactionLog"') AS table_ref`);
  const hasSupplyLog = Boolean(supplyLogCheck.rows[0]?.table_ref);
  if (!hasSupplyLog) throw new Error('SUPPLY_ISSUE_HISTORY_UNAVAILABLE');
  const lf = inventoryLocationFilter(branch, 'sb', 3);

  let result;
  if (hasSupplyLog) {
    result = await db.query(`
      SELECT mi.item_name AS item, COUNT(se.id)::int AS count
      FROM "SupplyTransactionLog" stl
      INNER JOIN "SupplyEntity" se ON se."transactionId" = stl.id
      INNER JOIN "SupplyBatch" sb ON sb.id = se."batchId"
      INNER JOIN "MedicalItems" mi ON mi.id = sb."supplyItemId"
      WHERE stl.action = 'Issue'
        AND stl."issuedAt" BETWEEN $1 AND $2
        ${lf.clause}
      GROUP BY mi.item_name
      ORDER BY count DESC, mi.item_name ASC
      LIMIT 10
    `, [startDate, endDate, ...lf.params]);
  }

  const labels = result.rows.map((row) => row.item);
  const values = result.rows.map((row) => parseInt(row.count));
  const total = values.reduce((sum, value) => sum + value, 0);
  return {
    labels,
    values,
    total,
    source: 'SupplyTransactionLog',
  };
}

/**
 * Periodic inventory consumption trend with separate medicine and supply counts.
 */
async function inventoryConsumptionTrends(branch, startDate, endDate, options = {}) {
  const groupBy = VALID_GROUP_BY.includes(options.groupBy) ? options.groupBy : 'monthly';
  const dgMedicine = dateGroupExpr(groupBy, 'mtl."issuedAt"');
  const lfMedicine = inventoryLocationFilter(branch, 'mb', 3);
  const baseMedicineParams = [startDate, endDate, ...lfMedicine.params];
  const pfMedicine = profileFilterClause(options, 'p.id', baseMedicineParams.length + 1);

  const medicineResult = await db.query(`
    SELECT ${dgMedicine.expr} AS ${dgMedicine.alias}, COUNT(me.id)::int AS count
    FROM "MedicineTransactionLog" mtl
    INNER JOIN "MedicineEntity" me ON me."transactionId" = mtl.id
    INNER JOIN "MedicineBatch" mb ON mb.id = me."batchId"
    INNER JOIN "Patients" p ON p.id = mtl."patientId"
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE mtl.action = 'Issue'
      AND mtl."issuedAt" BETWEEN $1 AND $2
      ${lfMedicine.clause} ${pfMedicine.clause}
    GROUP BY ${dgMedicine.expr}
    ORDER BY ${dgMedicine.alias}
  `, [...baseMedicineParams, ...pfMedicine.params]);

  const medicineByPeriod = new Map(
    medicineResult.rows.map((row) => [row.period, parseInt(row.count)])
  );

  const supplyLogCheck = await db.query(`SELECT to_regclass('"SupplyTransactionLog"') AS table_ref`);
  const hasSupplyLog = Boolean(supplyLogCheck.rows[0]?.table_ref);
  if (!hasSupplyLog) throw new Error('SUPPLY_ISSUE_HISTORY_UNAVAILABLE');
  const supplyByPeriod = new Map();

  if (hasSupplyLog) {
    const dgSupply = dateGroupExpr(groupBy, 'stl."issuedAt"');
    const lfSupply = inventoryLocationFilter(branch, 'sb', 3);
    const supplyResult = await db.query(`
      SELECT ${dgSupply.expr} AS ${dgSupply.alias}, COUNT(se.id)::int AS count
      FROM "SupplyTransactionLog" stl
      INNER JOIN "SupplyEntity" se ON se."transactionId" = stl.id
      INNER JOIN "SupplyBatch" sb ON sb.id = se."batchId"
      WHERE stl.action = 'Issue'
        AND stl."issuedAt" BETWEEN $1 AND $2
        ${lfSupply.clause}
      GROUP BY ${dgSupply.expr}
      ORDER BY ${dgSupply.alias}
    `, [startDate, endDate, ...lfSupply.params]);

    for (const row of supplyResult.rows) {
      supplyByPeriod.set(row.period, parseInt(row.count));
    }
  }

  const labels = Array.from(new Set([
    ...medicineByPeriod.keys(),
    ...supplyByPeriod.keys(),
  ])).sort((a, b) => a.localeCompare(b));

  const medicineSeriesValues = labels.map((period) => medicineByPeriod.get(period) || 0);
  const supplySeriesValues = labels.map((period) => supplyByPeriod.get(period) || 0);
  const series = [
    { name: 'Medicine', values: medicineSeriesValues },
    { name: 'Supply', values: supplySeriesValues },
  ];

  return {
    labels,
    values: medicineSeriesValues,
    series,
    // Medicine and supply entities are different item types; a combined total
    // would imply interchangeable units and is therefore intentionally omitted.
    total: null,
    unit: 'issued items by item type',
    groupBy,
    chartVariant: 'grouped-bar',
  };
}

/**
 * Inventory snapshot report summary.
 */
async function inventoryReportSummary(branch, startDate, endDate, options = {}) {
  const medicineLoc = inventoryLocationFilter(branch, 'mb', 1);
  const supplyLoc = inventoryLocationFilter(branch, 'sb', 1);

  const medicineStockResult = await db.query(`
    SELECT COUNT(me.id)::int AS count
    FROM "MedicineEntity" me
    INNER JOIN "MedicineBatch" mb ON mb.id = me."batchId"
    WHERE me."transactionId" IS NULL ${medicineLoc.clause}
  `, [...medicineLoc.params]);

  const supplyStockResult = await db.query(`
    SELECT COUNT(se.id)::int AS count
    FROM "SupplyEntity" se
    INNER JOIN "SupplyBatch" sb ON sb.id = se."batchId"
    WHERE se."transactionId" IS NULL ${supplyLoc.clause}
  `, [...supplyLoc.params]);

  const consumedMedicineResult = await db.query(`
    SELECT COUNT(me.id)::int AS count
    FROM "MedicineTransactionLog" mtl
    INNER JOIN "MedicineEntity" me ON me."transactionId" = mtl.id
    INNER JOIN "MedicineBatch" mb ON mb.id = me."batchId"
    WHERE mtl.action = 'Issue'
      AND mtl."issuedAt" BETWEEN $1 AND $2
      ${inventoryLocationFilter(branch, 'mb', 3).clause}
  `, [startDate, endDate, ...inventoryLocationFilter(branch, 'mb', 3).params]);

  const supplyLogCheck = await db.query(`SELECT to_regclass('"SupplyTransactionLog"') AS table_ref`);
  const hasSupplyLog = Boolean(supplyLogCheck.rows[0]?.table_ref);
  if (!hasSupplyLog) throw new Error('SUPPLY_ISSUE_HISTORY_UNAVAILABLE');
  let consumedSupply = 0;

  if (hasSupplyLog) {
    const supplyConsumptionResult = await db.query(`
      SELECT COUNT(se.id)::int AS count
      FROM "SupplyTransactionLog" stl
      INNER JOIN "SupplyEntity" se ON se."transactionId" = stl.id
      INNER JOIN "SupplyBatch" sb ON sb.id = se."batchId"
      WHERE stl.action = 'Issue'
        AND stl."issuedAt" BETWEEN $1 AND $2
        ${inventoryLocationFilter(branch, 'sb', 3).clause}
    `, [startDate, endDate, ...inventoryLocationFilter(branch, 'sb', 3).params]);
    consumedSupply = parseInt(supplyConsumptionResult.rows[0]?.count || 0);
  }

  const medicineStock = parseInt(medicineStockResult.rows[0]?.count || 0);
  const medicalSupplyStock = parseInt(supplyStockResult.rows[0]?.count || 0);
  const consumedMedicine = parseInt(consumedMedicineResult.rows[0]?.count || 0);

  const labels = ['Current stock snapshot', 'Units issued in selected period'];
  const medicineSeries = [medicineStock, consumedMedicine];
  const medicalSupplySeries = [medicalSupplyStock, consumedSupply];
  const values = labels.map((_, index) => (
    (medicineSeries[index] || 0) + (medicalSupplySeries[index] || 0)
  ));

  return {
    labels,
    values,
    series: [
      { name: 'Medicine', values: medicineSeries },
      { name: 'MedicalSupply', values: medicalSupplySeries },
    ],
    total: null,
    unit: 'units by item type',
    source: 'SupplyTransactionLog',
    chartVariant: 'data-table',
  };
}

/**
 * Accommodated appointments by period with scheduler-level series.
 * Designed for stacked-area visualization.
 */
async function appointmentsAccommodatedTrends(branch, startDate, endDate, options = {}) {
  const groupBy = VALID_GROUP_BY.includes(options.groupBy) ? options.groupBy : 'monthly';
  const dg = dateGroupExpr(groupBy, 'sde."scheduledDate"::timestamp');
  const lf = inventoryLocationFilter(branch, 'ss', 3);
  const baseParams = [startDate, endDate, ...lf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const result = await db.query(`
    SELECT
      ${dg.expr} AS ${dg.alias},
      COALESCE(ss.label, 'Unlabeled Scheduler') AS scheduler_label,
      COUNT(*)::int AS count
    FROM "patientSlot" ps
    INNER JOIN "ScheduleDateEntity" sde ON sde.id = ps."slotEntityId"
    INNER JOIN "slotScheduler" ss ON ss.id = sde."slotId"
    INNER JOIN "Patients" p ON p.id = ps."patientId"
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    WHERE sde."scheduledDate" BETWEEN $1 AND $2
      AND (ps.status IN ('InProgress', 'Completed') OR ps.arrived_at IS NOT NULL)
      ${lf.clause} ${pf.clause}
    GROUP BY ${dg.expr}, scheduler_label
    ORDER BY ${dg.alias}, scheduler_label
  `, [...baseParams, ...pf.params]);

  const periodSet = new Set();
  const schedulerTotals = new Map();
  const schedulerPeriodMap = new Map();

  for (const row of result.rows) {
    const period = row.period;
    const scheduler = row.scheduler_label;
    const count = parseInt(row.count);

    periodSet.add(period);
    schedulerTotals.set(scheduler, (schedulerTotals.get(scheduler) || 0) + count);

    if (!schedulerPeriodMap.has(scheduler)) {
      schedulerPeriodMap.set(scheduler, new Map());
    }
    const periodMap = schedulerPeriodMap.get(scheduler);
    periodMap.set(period, (periodMap.get(period) || 0) + count);
  }

  const labels = Array.from(periodSet).sort((a, b) => a.localeCompare(b));
  const topSchedulers = Array.from(schedulerTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);

  const topSet = new Set(topSchedulers);
  const hasOtherSchedulers = schedulerTotals.size > topSchedulers.length;

  const series = topSchedulers.map((scheduler) => {
    const periodMap = schedulerPeriodMap.get(scheduler) || new Map();
    return {
      name: scheduler,
      values: labels.map((period) => periodMap.get(period) || 0),
    };
  });

  if (hasOtherSchedulers) {
    const otherByPeriod = new Map();
    for (const [scheduler, periodMap] of schedulerPeriodMap.entries()) {
      if (topSet.has(scheduler)) continue;
      for (const [period, count] of periodMap.entries()) {
        otherByPeriod.set(period, (otherByPeriod.get(period) || 0) + count);
      }
    }
    series.push({
      name: 'Other Schedulers',
      values: labels.map((period) => otherByPeriod.get(period) || 0),
    });
  }

  const total = result.rows.reduce((sum, row) => sum + parseInt(row.count), 0);
  const values = series[0]?.values || [];
  return {
    labels,
    values,
    series,
    total,
    groupBy,
    chartVariant: 'stacked-area',
  };
}

// ============================================================
// DEMOGRAPHIC QUERY FUNCTIONS
// ============================================================

const POPULATION_BREAKDOWNS = {
  identity: { expression: 'uc.identity::text' },
  program: { expression: 'program.label', identity: 'Student' },
  department: { expression: 'department.label', identity: 'Employee' },
  position: { expression: 'position.label', identity: 'Employee' },
  employmentCategory: { expression: 'ep.role::text', identity: 'Employee' },
};

function populationBreakdown(dimension) {
  const { expression, identity } = POPULATION_BREAKDOWNS[dimension];
  return async (branch, startDate, endDate, options = {}) => {
    const scope = registrationScope(branch, startDate, endDate, options);
    const profileJoins = identity ? `
      LEFT JOIN latest_profile lp ON lp."patientId" = p.id
      LEFT JOIN student_profile sp ON sp."profileId" = lp.id AND lp.profile_type = 'Student'
      LEFT JOIN student_programs program ON program.id = sp."programId"
      LEFT JOIN employee_profile ep ON ep."profileId" = lp.id AND lp.profile_type = 'Employee'
      LEFT JOIN employee_departments department ON department.id = ep."departmentId"
      LEFT JOIN employee_positions position ON position.id = ep."positionId"` : '';
    const result = await db.query(`
      WITH latest_profile AS (${LATEST_APPROVED_PROFILE})
      SELECT COALESCE(${expression}, 'Unspecified') AS label, COUNT(DISTINCT p.id)::int AS count
      FROM "Patients" p
      JOIN "UsersPersonal" up ON up.id = p.id
      JOIN "UserCredentials" uc ON uc.id = p.id
      ${profileJoins}
      WHERE up.branch IN ('Manila', 'QuezonCity')
        AND uc.identity ${identity ? `= '${identity}'` : "IN ('Student', 'Employee')"}
        AND ${scope.clause}
      GROUP BY 1 ORDER BY count DESC, label
    `, scope.params);
    const values = result.rows.map(row => Number(row.count));
    return { labels: result.rows.map(row => row.label), values, total: values.reduce((sum, count) => sum + count, 0) };
  };
}

// Shared age-bracket CASE expression (institutional brackets used throughout)
const AGE_BRACKET_EXPR = `
  CASE
    WHEN up.date_of_birth IS NULL OR up.date_of_birth > CURRENT_DATE THEN 'Unknown'
    WHEN DATE_PART('year', AGE(up.date_of_birth)) < 17  THEN 'Under 17'
    WHEN DATE_PART('year', AGE(up.date_of_birth)) <= 20 THEN '17–20'
    WHEN DATE_PART('year', AGE(up.date_of_birth)) <= 25 THEN '21–25'
    WHEN DATE_PART('year', AGE(up.date_of_birth)) <= 30 THEN '26–30'
    WHEN DATE_PART('year', AGE(up.date_of_birth)) <= 40 THEN '31–40'
    ELSE '41+'
  END
`;

const AGE_BRACKET_ORDER = `
  CASE
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) < 17  THEN 1
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) <= 20 THEN 2
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) <= 25 THEN 3
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) <= 30 THEN 4
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) <= 40 THEN 5
    WHEN MIN(DATE_PART('year', AGE(up.date_of_birth))) IS NULL THEN 7
    ELSE 6
  END
`;

// ── A. SEX DISTRIBUTION ──────────────────────────────────────

/**
 * Patient population by sex
 */
async function patientsBySex(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);
  const result = await db.query(`
    SELECT up.sex, COUNT(DISTINCT p.id) as count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE ${scope.clause}
    GROUP BY up.sex ORDER BY count DESC
  `, scope.params);

  const labels = result.rows.map(r => r.sex || 'Unknown');
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, v) => sum + v, 0);
  return { labels, values, total };
}

/**
 * Consultation volume by patient sex
 */
async function consultationsBySex(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT up.sex, COUNT(*) as count
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${pf.clause}
    GROUP BY up.sex ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.sex || 'Unknown');
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, v) => sum + v, 0);
  return { labels, values, total };
}

/**
 * Top 10 diagnoses per sex — returns matrix data for grouped bar
 * Shape: labels (diagnoses), series: [{ sex, values }]
 */
async function topDiagnosesBySex(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams1 = [startDate, endDate, ...bf.params];
  const pf1 = profileFilterClause(options, 'p.id', baseParams1.length + 1);

  // First get top 10 diagnoses overall
  const topResult = await db.query(`
    SELECT COALESCE(icd.title, cd."diagnosisName") as diagnosis, COUNT(*) as total
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    LEFT JOIN "ICDLookup" icd ON cd."icdId" = icd.id
    WHERE co."recordedAt" BETWEEN $1 AND $2 ${bf.clause} ${pf1.clause}
    GROUP BY diagnosis ORDER BY total DESC LIMIT 10
  `, [...baseParams1, ...pf1.params]);

  const topLabels = topResult.rows.map(r => r.diagnosis);
  if (topLabels.length === 0) return { labels: [], values: [], series: [], total: 0, chartVariant: 'grouped-bar' };

  // Then get count per (diagnosis, sex) for those top 10
  const bf2 = branchFilter(branch, 'up', topLabels.length + 3);
  const placeholders = topLabels.map((_, i) => `$${i + 3}`).join(', ');
  const baseParams2 = [startDate, endDate, ...topLabels, ...bf2.params];
  const pf2 = profileFilterClause(options, 'p.id', baseParams2.length + 1);
  const matrixResult = await db.query(`
    SELECT COALESCE(icd.title, cd."diagnosisName") as diagnosis,
           up.sex, COUNT(*) as count
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    LEFT JOIN "ICDLookup" icd ON cd."icdId" = icd.id
    WHERE co."recordedAt" BETWEEN $1 AND $2
      AND COALESCE(icd.title, cd."diagnosisName") IN (${placeholders})
      ${bf2.clause} ${pf2.clause}
    GROUP BY diagnosis, up.sex
  `, [...baseParams2, ...pf2.params]);

  // Build series structure
  const sexSet = [...new Set(matrixResult.rows.map(r => r.sex || 'Unknown'))].sort();
  const matrixMap = {};
  matrixResult.rows.forEach(r => {
    const d = r.diagnosis;
    const s = r.sex || 'Unknown';
    if (!matrixMap[d]) matrixMap[d] = {};
    matrixMap[d][s] = parseInt(r.count);
  });

  const series = sexSet.map(sex => ({
    name: sex,
    values: topLabels.map(label => matrixMap[label]?.[sex] || 0),
  }));

  const total = matrixResult.rows.reduce((sum, r) => sum + parseInt(r.count), 0);
  return { labels: topLabels, values: series[0]?.values || [], series, total, chartVariant: 'grouped-bar' };
}

/**
 * Total student population grouped by student type.
 * Includes canonical buckets: Freshman, Sophomore, Junior, Senior, Returnee.
 */
async function studentsByType(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);

  const result = await db.query(`
    WITH latest_profile AS (${LATEST_APPROVED_PROFILE})
    SELECT sp.year::text AS student_year, COUNT(DISTINCT p.id)::int AS count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON up.id = p.id
    INNER JOIN latest_profile lp ON lp."patientId" = p.id AND lp.profile_type = 'Student'
    INNER JOIN student_profile sp ON sp."profileId" = lp.id
    WHERE sp.year IS NOT NULL AND ${scope.clause}
    GROUP BY sp.year
  `, scope.params);

  const countsByType = new Map(STUDENT_TYPE_CANONICAL.map((label) => [label, 0]));
  for (const row of result.rows) {
    const studentType = normalizeStudentTypeValue(row.student_year);
    if (!studentType) continue;
    countsByType.set(studentType, (countsByType.get(studentType) || 0) + parseInt(row.count));
  }

  const labels = [...STUDENT_TYPE_CANONICAL];
  const values = labels.map((label) => countsByType.get(label) || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  return { labels, values, total };
}

// ── B. AGE GROUP DISTRIBUTION ────────────────────────────────

/**
 * Patient population by institutional age bracket
 */
async function patientsByAgeGroup(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);
  const result = await db.query(`
    SELECT (${AGE_BRACKET_EXPR}) as age_group, COUNT(DISTINCT p.id) as count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE ${scope.clause}
    GROUP BY 1
    ORDER BY ${AGE_BRACKET_ORDER}
  `, scope.params);

  const labels = result.rows.map(r => r.age_group);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, v) => sum + v, 0);
  return { labels, values, total };
}

/**
 * Consultation volume by patient age group
 */
async function consultationsByAgeGroup(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ${AGE_BRACKET_EXPR} as age_group, COUNT(*) as count
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE c."createdAt" BETWEEN $1 AND $2
      ${bf.clause} ${pf.clause}
    GROUP BY 1
    ORDER BY ${AGE_BRACKET_ORDER}
  `, [...baseParams, ...pf.params]);

  const labels = result.rows.map(r => r.age_group);
  const values = result.rows.map(r => parseInt(r.count));
  const total = values.reduce((sum, v) => sum + v, 0);
  return { labels, values, total };
}

/**
 * BMI distribution by age group (box-plot ready)
 */
async function bmiByAgeGroup(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);

  const resolveAgeYears = (dateOfBirth) => {
    const dob = new Date(dateOfBirth);
    if (Number.isNaN(dob.getTime())) return null;

    const now = new Date();
    let years = now.getUTCFullYear() - dob.getUTCFullYear();
    const monthDiff = now.getUTCMonth() - dob.getUTCMonth();

    if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
      years -= 1;
    }

    return years;
  };

  const resolveAgeBracket = (ageYears) => {
    if (!Number.isFinite(ageYears) || ageYears < 0) return null;
    if (ageYears < 17) return 'Under 17';
    if (ageYears <= 20) return '17–20';
    if (ageYears <= 25) return '21–25';
    if (ageYears <= 30) return '26–30';
    if (ageYears <= 40) return '31–40';
    return '41+';
  };

  const result = await db.query(`
    SELECT
      up."date_of_birth" AS date_of_birth,
      CASE
        WHEN TRIM(vs.height_cm::text) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN TRIM(vs.height_cm::text)::double precision
        ELSE NULL
      END AS height_cm,
      CASE
        WHEN TRIM(vs.weight_kg::text) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN TRIM(vs.weight_kg::text)::double precision
        ELSE NULL
      END AS weight_kg
    FROM "VitalSigns" vs
    INNER JOIN "Patients" p ON vs."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE vs.created_at BETWEEN $1 AND $2
      AND up."date_of_birth" IS NOT NULL
      ${bf.clause} ${pf.clause}
  `, [...baseParams, ...pf.params]);

  const groupedValues = AGE_GROUP_CANONICAL.reduce((acc, ageGroup) => {
    acc.set(ageGroup, []);
    return acc;
  }, new Map());

  for (const row of result.rows) {
    const ageYears = resolveAgeYears(row.date_of_birth);
    const ageGroup = resolveAgeBracket(ageYears);
    if (!ageGroup || !groupedValues.has(ageGroup)) continue;

    const height = Number(row.height_cm);
    const weight = Number(row.weight_kg);
    if (!Number.isFinite(height) || !Number.isFinite(weight) || height <= 0 || weight <= 0) continue;

    const bmiValue = weight / Math.pow(height / 100, 2);
    if (!Number.isFinite(bmiValue) || bmiValue <= 0) continue;

    groupedValues.get(ageGroup).push(bmiValue);
  }

  const boxPlot = [];
  for (const ageGroup of AGE_GROUP_CANONICAL) {
    const valuesForGroup = groupedValues.get(ageGroup);
    if (valuesForGroup.length === 0) continue;
    const summary = buildBoxSummary(valuesForGroup, 2);
    if (!summary) continue;
    boxPlot.push({ name: ageGroup, ...summary });
  }

  const labels = boxPlot.map((row) => row.name);
  const values = boxPlot.map((row) => row.median);
  const total = boxPlot.reduce((sum, row) => sum + Number(row.count || 0), 0);

  return {
    labels,
    values,
    boxPlot,
    total,
    chartVariant: 'box-plot',
  };
}

/**
 * Top diagnoses by age group — matrix data (heatmap-ready)
 * Shape: labels (age groups), series: [{ name: diagnosisName, values: [count per age group] }]
 */
async function diagnosesByAgeGroup(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT ${AGE_BRACKET_EXPR} as age_group,
           COALESCE(icd.title, cd."diagnosisName") as diagnosis,
           COUNT(*) as count
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    LEFT JOIN "ICDLookup" icd ON cd."icdId" = icd.id
    WHERE co."recordedAt" BETWEEN $1 AND $2
      ${bf.clause} ${pf.clause}
    GROUP BY 1, 2
    ORDER BY ${AGE_BRACKET_ORDER}, count DESC
  `, [...baseParams, ...pf.params]);

  const ageGroups = ['Under 17', '17–20', '21–25', '26–30', '31–40', '41+', 'Unknown'].filter(ag =>
    result.rows.some(r => r.age_group === ag)
  );

  // Get top 8 diagnoses by total count across age groups for readability
  const totalByDiagnosis = {};
  result.rows.forEach(r => {
    totalByDiagnosis[r.diagnosis] = (totalByDiagnosis[r.diagnosis] || 0) + parseInt(r.count);
  });
  const topDiagnoses = Object.entries(totalByDiagnosis)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name]) => name);

  const matrixMap = {};
  result.rows.forEach(r => {
    if (!topDiagnoses.includes(r.diagnosis)) return;
    if (!matrixMap[r.diagnosis]) matrixMap[r.diagnosis] = {};
    matrixMap[r.diagnosis][r.age_group] = parseInt(r.count);
  });

  const series = topDiagnoses.map(name => ({
    name,
    values: ageGroups.map(ag => matrixMap[name]?.[ag] || 0),
  }));

  const total = result.rows.reduce((sum, r) => sum + parseInt(r.count), 0);
  return { labels: ageGroups, values: series[0]?.values || [], series, total, chartVariant: 'heatmap' };
}

// ── C. DEPARTMENT / PROGRAM ──────────────────────────────────

// PDF campus comparisons use one grouped scan. Keep the dashboard's ranked result and cache separate.
const PDF_BREAKDOWNS = new Set(['consultations-by-program', 'consultations-by-department', 'lifestyle-risks-by-department']);
function campusCounts(branch, options) {
  if (!options.pdfDetail || branch !== 'Both') return '';
  return `, COUNT(*) FILTER (WHERE up.branch = 'Manila') AS manila,
           COUNT(*) FILTER (WHERE up.branch = 'QuezonCity') AS quezon`;
}

function consultationBreakdown(rows, dimension, branch, options) {
  const labels = rows.map(row => row[dimension]);
  const values = rows.map(row => Number(row.count));
  const result = { labels, values, total: values.reduce((sum, value) => sum + value, 0) };
  if (options.pdfDetail && branch === 'Both') {
    const manila = rows.map(row => Number(row.manila));
    const quezon = rows.map(row => Number(row.quezon));
    result.series = [{ name: 'Manila', values: manila }, { name: 'Quezon City', values: quezon }];
    const other = values.map((count, i) => count - manila[i] - quezon[i]);
    if (other.some(count => count > 0)) result.series.push({ name: 'Unassigned', values: other });
  }
  return result;
}

/**
 * Employee consultation volume per department
 */
async function consultationsByDepartment(branch, startDate, endDate, options = {}) {
  const params = [startDate, endDate];
  let paramIndex = 3;

  const scopedDeptFilter = employeeDepartmentScopedFilterClause(options.department, paramIndex, 'pd');
  params.push(...scopedDeptFilter.params);
  paramIndex = scopedDeptFilter.nextIndex;

  const bf = branchFilter(branch, 'up', paramIndex);
  params.push(...bf.params);
  paramIndex += bf.params.length;

  // Trim and validate sex input
  const cleanedSex = options.sex ? String(options.sex).trim() : '';
  const normalizedSex = normalizeSexFilterValue(cleanedSex);
  const sexFilter = normalizedSex ? `AND LOWER(COALESCE(NULLIF(TRIM(up.sex::text), ''), 'unknown')) = LOWER($${paramIndex})` : '';
  if (normalizedSex) {
    params.push(normalizedSex);
    paramIndex++;
  }

  const af = ageGroupFilterClause(options, 'p.id', paramIndex);
  const ageFilter = af.clause;
  params.push(...af.params);
  paramIndex = af.nextIndex;

  const cohort = patientCohortClause(options, 'p.id', paramIndex);
  params.push(...cohort.params);

  const result = await db.query(`
    WITH latest_approved_profile AS (
      ${LATEST_APPROVED_PROFILE}
    ), patient_dept AS (
      SELECT latest."patientId", COALESCE(ed.label, ep.department) AS department
      FROM latest_approved_profile latest
      INNER JOIN "profileRecord" pr ON pr.id = latest.id AND pr.profile_type = 'Employee'
      INNER JOIN "employee_profile" ep ON ep."profileId" = pr.id
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      WHERE COALESCE(ed.label, ep.department) IS NOT NULL
    )
    SELECT pd.department, COUNT(*) as count${campusCounts(branch, options)}
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    INNER JOIN patient_dept pd ON pd."patientId" = p.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${sexFilter} ${ageFilter} ${scopedDeptFilter.clause} ${cohort.clause}
    GROUP BY pd.department ORDER BY count DESC, pd.department ${options.pdfDetail ? '' : 'LIMIT 15'}
  `, params);

  return consultationBreakdown(result.rows, 'department', branch, options);
}

/**
 * Student consultation volume per program
 */
async function consultationsByProgram(branch, startDate, endDate, options = {}) {
  const params = [startDate, endDate];
  let paramIndex = 3;

  const scopedProgramFilter = studentProgramScopedFilterClause(options.department, paramIndex, 'pp');
  params.push(...scopedProgramFilter.params);
  paramIndex = scopedProgramFilter.nextIndex;

  const bf = branchFilter(branch, 'up', paramIndex);
  params.push(...bf.params);
  paramIndex += bf.params.length;

  // Trim and validate sex input
  const cleanedSex = options.sex ? String(options.sex).trim() : '';
  const normalizedSex = normalizeSexFilterValue(cleanedSex);
  const sexFilter = normalizedSex ? `AND LOWER(COALESCE(NULLIF(TRIM(up.sex::text), ''), 'unknown')) = LOWER($${paramIndex})` : '';
  if (normalizedSex) {
    params.push(normalizedSex);
    paramIndex++;
  }

  const af = ageGroupFilterClause(options, 'p.id', paramIndex);
  const ageFilter = af.clause;
  params.push(...af.params);
  paramIndex = af.nextIndex;

  const cohort = patientCohortClause(options, 'p.id', paramIndex);
  params.push(...cohort.params);

  const result = await db.query(`
    WITH latest_approved_profile AS (
      ${LATEST_APPROVED_PROFILE}
    ), patient_prog AS (
      SELECT latest."patientId", spg.label as program
      FROM latest_approved_profile latest
      INNER JOIN "profileRecord" pr ON pr.id = latest.id AND pr.profile_type = 'Student'
      INNER JOIN "student_profile" sp ON sp."profileId" = pr.id
      INNER JOIN "student_programs" spg ON spg.id = sp."programId"
      WHERE spg.label IS NOT NULL
    )
    SELECT pp.program, COUNT(*) as count${campusCounts(branch, options)}
    FROM "Consultation" c
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    INNER JOIN patient_prog pp ON pp."patientId" = p.id
    WHERE c."createdAt" BETWEEN $1 AND $2 ${bf.clause} ${sexFilter} ${ageFilter} ${scopedProgramFilter.clause} ${cohort.clause}
    GROUP BY pp.program ORDER BY count DESC, pp.program ${options.pdfDetail ? '' : 'LIMIT 15'}
  `, params);

  return consultationBreakdown(result.rows, 'program', branch, options);
}

/**
 * Lifestyle risk factors per department (employees)
 * Returns series data: [{ name: 'Smokers', values: [count per dept] }, ...]
 */
async function lifestyleRisksByDepartment(branch, startDate, endDate, options = {}) {
  const params = [startDate, endDate];
  let paramIndex = 3;

  const scopedDeptFilter = employeeDepartmentScopedFilterClause(options.department, paramIndex, 'pd');
  params.push(...scopedDeptFilter.params);
  paramIndex = scopedDeptFilter.nextIndex;

  const bf = branchFilter(branch, 'up', paramIndex);
  params.push(...bf.params);
  paramIndex += bf.params.length;

  // Trim and validate sex input
  const cleanedSex = options.sex ? String(options.sex).trim() : '';
  const normalizedSex = normalizeSexFilterValue(cleanedSex);
  const sexFilter = normalizedSex ? `AND LOWER(COALESCE(NULLIF(TRIM(up.sex::text), ''), 'unknown')) = LOWER($${paramIndex})` : '';
  if (normalizedSex) {
    params.push(normalizedSex);
    paramIndex++;
  }

  const af = ageGroupFilterClause(options, 'pul."patientId"', paramIndex);
  const ageFilter = af.clause;
  params.push(...af.params);
  paramIndex = af.nextIndex;

  const cohort = patientCohortClause(options, 'pul."patientId"', paramIndex);
  params.push(...cohort.params);

  const result = await db.query(`
    WITH latest_approved_profile AS (
      ${LATEST_APPROVED_PROFILE}
    ), patient_dept AS (
      SELECT latest."patientId", COALESCE(ed.label, ep.department) AS department
      FROM latest_approved_profile latest
      INNER JOIN "profileRecord" pr ON pr.id = latest.id AND pr.profile_type = 'Employee'
      INNER JOIN "employee_profile" ep ON ep."profileId" = pr.id
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      WHERE COALESCE(ed.label, ep.department) IS NOT NULL
    )
    SELECT pd.department,
      SUM(CASE WHEN l.smoker = true THEN 1 ELSE 0 END) as smokers,
      SUM(CASE WHEN l."alcoholConsumer" = true THEN 1 ELSE 0 END) as alcohol,
      SUM(CASE WHEN l."vapeUser" = true THEN 1 ELSE 0 END) as vape,
      COUNT(*) as total_records
    FROM "Lifestyle" l
    INNER JOIN "patientUpdateLog" pul ON l.id = pul.id AND pul.status = 'Approved'
    INNER JOIN "UsersPersonal" up ON pul."patientId" = up.id
    INNER JOIN patient_dept pd ON pd."patientId" = pul."patientId"
    WHERE pul.created_at BETWEEN $1 AND $2 ${bf.clause} ${sexFilter} ${ageFilter} ${scopedDeptFilter.clause} ${cohort.clause}
    GROUP BY pd.department ORDER BY total_records DESC, pd.department ${options.pdfDetail ? '' : 'LIMIT 15'}
  `, params);

  const labels = result.rows.map(r => r.department);
  const series = [
    { name: 'Smokers',   values: result.rows.map(r => parseInt(r.smokers)) },
    { name: 'Alcohol',   values: result.rows.map(r => parseInt(r.alcohol)) },
    { name: 'Vape Users', values: result.rows.map(r => parseInt(r.vape)) },
  ];
  const total = result.rows.reduce((sum, r) => sum + parseInt(r.total_records), 0);
  return { labels, values: series[0].values, series, total, chartVariant: 'grouped-bar' };
}

// ── D. CROSS-DIMENSIONAL ─────────────────────────────────────

/**
 * Patient count matrix: sex × age group (heatmap)
 * Shape: labels (age groups), series: [{ name: sex, values: [count per age group] }]
 */
async function sexAgeGroupMatrix(branch, startDate, endDate, options = {}) {
  const scope = registrationScope(branch, startDate, endDate, options);
  const result = await db.query(`
    SELECT COALESCE(NULLIF(TRIM(up.sex::text), ''), 'Unknown') AS sex,
           (${AGE_BRACKET_EXPR}) as age_group,
           COUNT(DISTINCT p.id) as count
    FROM "Patients" p
    INNER JOIN "UserCredentials" uc ON uc.id = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    WHERE ${scope.clause}
    GROUP BY 1, 2
    ORDER BY 1, ${AGE_BRACKET_ORDER}
  `, scope.params);

  const ageGroups = ['Under 17', '17–20', '21–25', '26–30', '31–40', '41+', 'Unknown'].filter(ag =>
    result.rows.some(r => r.age_group === ag)
  );
  const sexes = [...new Set(result.rows.map(r => r.sex || 'Unknown'))].sort();

  const matrixMap = {};
  result.rows.forEach(r => {
    const s = r.sex || 'Unknown';
    if (!matrixMap[s]) matrixMap[s] = {};
    matrixMap[s][r.age_group] = parseInt(r.count);
  });

  const series = sexes.map(sex => ({
    name: sex,
    values: ageGroups.map(ag => matrixMap[sex]?.[ag] || 0),
  }));

  const total = result.rows.reduce((sum, r) => sum + parseInt(r.count), 0);
  return { labels: ageGroups, values: series[0]?.values || [], series, total, chartVariant: 'heatmap' };
}

/**
 * Top diagnoses cross-tabulated by sex and age group
 * Shape: labels (diagnoses), series: [{name: 'Male 17–20', values}, ...]
 */
async function diagnosesBySexAndAge(branch, startDate, endDate, options = {}) {
  const bf = branchFilter(branch);
  const baseParams = [startDate, endDate, ...bf.params];
  const pf = profileFilterClause(options, 'p.id', baseParams.length + 1);
  const result = await db.query(`
    SELECT COALESCE(icd.title, cd."diagnosisName") as diagnosis,
           COALESCE(NULLIF(TRIM(up.sex::text), ''), 'Unknown') AS sex,
           ${AGE_BRACKET_EXPR} as age_group,
           COUNT(*) as count
    FROM "ConsultationDiagnosis" cd
    INNER JOIN "ConsultationOutcome" co ON cd."outcomeId" = co.id
    INNER JOIN "Consultation" c ON co."consultationId" = c.id
    INNER JOIN "Patients" p ON c."patientId" = p.id
    INNER JOIN "UsersPersonal" up ON p.id = up.id
    LEFT JOIN "ICDLookup" icd ON cd."icdId" = icd.id
    WHERE co."recordedAt" BETWEEN $1 AND $2
      ${bf.clause} ${pf.clause}
    GROUP BY 1, 2, 3
    ORDER BY count DESC
  `, [...baseParams, ...pf.params]);

  // Get top 6 diagnoses
  const totalByDiag = {};
  result.rows.forEach(r => {
    totalByDiag[r.diagnosis] = (totalByDiag[r.diagnosis] || 0) + parseInt(r.count);
  });
  const topDiagnoses = Object.entries(totalByDiag)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);

  // Build series: one per unique sex+ageGroup combination
  const combinations = [...new Set(
    result.rows.map(r => `${r.sex} ${r.age_group}`)
  )].sort();

  const matrixMap = {};
  result.rows.forEach(r => {
    if (!topDiagnoses.includes(r.diagnosis)) return;
    const key = `${r.sex} ${r.age_group}`;
    if (!matrixMap[key]) matrixMap[key] = {};
    matrixMap[key][r.diagnosis] = parseInt(r.count);
  });

  const series = combinations.map(combo => ({
    name: combo,
    values: topDiagnoses.map(d => matrixMap[combo]?.[d] || 0),
  })).filter(s => s.values.some(v => v > 0));

  const total = result.rows.reduce((sum, r) => sum + parseInt(r.count), 0);
  return { labels: topDiagnoses, values: series[0]?.values || [], series, total, chartVariant: 'heatmap' };
}

// ============================================================
// QUERY REGISTRY - Register your queries here
// ============================================================

/**
 * Map of dataType -> { handler, description }
 * Add entries here to expose new query types
 */
const QUERY_HANDLERS = {
  'consultations-by-type': {
    handler: consultationsByType,
    description: 'Consultations by service type (Medical vs Dental)',
  },
  'consultations-by-mode': {
    handler: consultationsByMode,
    description: 'Consultations by mode of delivery (Onsite vs Virtual)',
  },
  'consultations-by-weekday': {
    handler: consultationsByWeekday,
    description: 'Total consultations by weekday of creation',
  },
  'consultation-trends': {
    handler: consultationTrends,
    description: 'Consultation trends over time',
  },
  'top-diagnoses': {
    handler: topDiagnoses,
    description: 'Most frequent diagnoses recorded with ICD codes',
  },
  'diagnoses-by-type': {
    handler: diagnosesByType,
    description: 'Diagnoses grouped by type (Primary, Secondary, etc.)',
  },
  'bmi-trends': {
    handler: bmiTrends,
    description: 'Average BMI trends over time (monthly)',
  },
  'blood-pressure-trends': {
    handler: bloodPressureTrends,
    description: 'Average blood pressure trends over time (monthly)',
  },
  'immunization-coverage': {
    handler: immunizationCoverage,
    description: 'Immunization coverage by vaccine type',
  },
  'dental-procedures': {
    handler: dentalProcedures,
    description: 'Top 10 most common dental procedures',
  },
  'lifestyle-risks': {
    handler: lifestyleRisks,
    description: 'Lifestyle risk factors prevalence percentage (smoking, alcohol, vaping)',
  },
  'allergy-by-type': {
    handler: allergyByType,
    description: 'Allergies grouped by type (Food, Drug, Environmental, etc.)',
  },
  'allergy-by-severity': {
    handler: allergyBySeverity,
    description: 'Allergies grouped by severity (Mild, Moderate, Severe)',
  },
  'appointments-by-category': {
    handler: appointmentsByCategory,
    description: 'Appointments grouped by patient category (Student/Employee)',
  },
  'appointments-by-status': {
    handler: appointmentsByStatus,
    description: 'Appointments grouped by status (Pending, Scheduled, Completed, etc.)',
  },
  'appointments-by-session': {
    handler: appointmentsBySession,
    description: 'Appointments grouped by session (Morning/Afternoon)',
  },

  // ── EMR / GENERAL / INVENTORY / ADVANCED APPOINTMENTS ───

  'female-reproductive-health': {
    handler: femaleReproductiveHealth,
    description: 'Female reproductive health summary from OB-GYN records',
  },
  'lifestyle-statistics': {
    handler: lifestyleStatistics,
    description: 'Lifestyle statistics (mean, median, mode) for smoking/vaping metrics',
  },
  'oral-findings-percentages': {
    handler: oralFindingsPercentages,
    description: 'Oral findings prevalence using boolean yes/no percentages across the filtered patient population',
  },
  'vital-signs-box-plot': {
    handler: vitalSignsBoxPlot,
    description: 'Vital-sign distribution summaries for box-plot visualization',
  },
  'patient-credential-status': {
    handler: patientCredentialStatus,
    description: 'Patient credential status distribution (Active vs Inactive)',
  },
  'patient-population-by-branch': {
    handler: patientPopulationByBranch,
    description: 'Patient population percentage split by Manila vs Quezon City',
  },
  'most-consumed-medicine': {
    handler: mostConsumedMedicine,
    description: 'Top consumed medicine items by dispensed unit count',
  },
  'most-consumed-supply': {
    handler: mostConsumedSupply,
    description: 'Top consumed supply items by issued unit count',
  },
  'inventory-consumption-trends': {
    handler: inventoryConsumptionTrends,
    description: 'Medicine and supply consumption trends over time',
  },
  'inventory-report-summary': {
    handler: inventoryReportSummary,
    description: 'Current branch stock and units issued in the selected period',
  },
  'appointments-accommodated-trends': {
    handler: appointmentsAccommodatedTrends,
    description: 'Accommodated appointments by period with scheduler-level breakdown',
  },

  // ── DEMOGRAPHICS ──────────────────────────────────────────

  'patients-by-population': { handler: populationBreakdown('identity'), description: 'Patients by Population' },
  'patients-by-program': { handler: populationBreakdown('program'), description: 'Students by Program' },
  'patients-by-department': { handler: populationBreakdown('department'), description: 'Employees by Department' },
  'patients-by-position': { handler: populationBreakdown('position'), description: 'Employees by Position' },
  'patients-by-employment-category': { handler: populationBreakdown('employmentCategory'), description: 'Employees by Employment Category' },
  'patients-by-sex': {
    handler: patientsBySex,
    description: 'Patient population distribution by sex',
  },
  'students-by-type': {
    handler: studentsByType,
    description: 'Total student population grouped by student type (Freshman, Sophomore, Junior, Senior, Returnee)',
  },
  'consultations-by-sex': {
    handler: consultationsBySex,
    description: 'Consultation volume broken down by patient sex',
  },
  'top-diagnoses-by-sex': {
    handler: topDiagnosesBySex,
    description: 'Top 10 diagnoses grouped by patient sex (grouped bar)',
  },
  'patients-by-age-group': {
    handler: patientsByAgeGroup,
    description: 'Patient population by institutional age brackets (17–20, 21–25, 26–30, 31–40, 41+)',
  },
  'consultations-by-age-group': {
    handler: consultationsByAgeGroup,
    description: 'Consultation demand by age group',
  },
  'bmi-by-age-group': {
    handler: bmiByAgeGroup,
    description: 'BMI distribution by age group (box plot)',
  },
  'diagnoses-by-age-group': {
    handler: diagnosesByAgeGroup,
    description: 'Top diagnoses per age group (heatmap-ready matrix data)',
  },
  'consultations-by-department': {
    handler: consultationsByDepartment,
    description: 'Employee consultation volume per department',
  },
  'consultations-by-program': {
    handler: consultationsByProgram,
    description: 'Student consultation volume per college/program',
  },
  'lifestyle-risks-by-department': {
    handler: lifestyleRisksByDepartment,
    description: 'Lifestyle risk factors (smoking, alcohol, vaping) per department',
  },
  'sex-age-group-matrix': {
    handler: sexAgeGroupMatrix,
    description: 'Patient count by sex × age group matrix (heatmap)',
  },
  'diagnoses-sex-age': {
    handler: diagnosesBySexAndAge,
    description: 'Top diagnoses cross-tabulated by sex and age group',
  },
};

const REGISTRATION_TITLES = Object.freeze({
  'patient-credential-status': 'Registrations by Current Credential Status',
  'patient-population-by-branch': 'Registrations by Current Branch',
  'patients-by-population': 'Registrations by Patient Type',
  'patients-by-sex': 'Registrations by Sex',
  'patients-by-age-group': 'Registrations by Current Age Group',
  'patients-by-program': 'Student Registrations by Program',
  'patients-by-department': 'Employee Registrations by Department',
  'patients-by-position': 'Employee Registrations by Position',
  'patients-by-employment-category': 'Registrations by Employment Category',
  'students-by-type': 'Registrations by Student Type',
  'sex-age-group-matrix': 'Registrations by Sex and Current Age Group',
});

const CHART_CONTEXT_OVERRIDES = Object.freeze({
  'immunization-coverage': { title: 'Patients by Vaccine (Top 10)' },
  'inventory-report-summary': { title: 'Stock and Units Issued' },
  'consultations-by-type': {
    key: 'serviceType',
    title: 'Consultations by Service Type (Medical vs Dental)',
    datasetContext: 'serviceType',
  },
  'consultations-by-mode': {
    key: 'deliveryMode',
    title: 'Consultations by Mode of Delivery (Onsite vs Virtual)',
    datasetContext: 'deliveryMode',
  },
  'consultations-by-weekday': {
    key: 'consultationWeekday',
    title: 'Consultations by Weekday',
    datasetContext: 'weekday',
  },
  'consultation-trends': {
    key: 'consultationTrends',
    title: 'Consultation Trends Over Time',
    datasetContext: 'consultationTimeline',
  },
  'top-diagnoses': {
    key: 'diagnosisFrequency',
    title: 'Most Frequent Diagnoses Recorded',
    datasetContext: 'diagnosisFrequency',
  },
  'oral-findings-percentages': {
    key: 'oralFindings',
    title: 'Oral Findings Prevalence',
    datasetContext: 'booleanOralHealthPrevalence',
  },
  'consultations-by-department': {
    key: 'employeeDepartmentConsultations',
    title: 'Consultations by Department (Employee)',
    datasetContext: 'employeeDepartmentConsultations',
  },
  'consultations-by-program': {
    key: 'studentProgramConsultations',
    title: 'Consultations by Program (Student)',
    datasetContext: 'studentProgramConsultations',
  },
  'students-by-type': {
    key: 'studentTypePopulation',
    title: 'Total Students by Student Type',
    datasetContext: 'studentTypePopulation',
  },
});

function buildChartContext(dataType, options = {}, result = {}) {
  const override = CHART_CONTEXT_OVERRIDES[dataType] || {};
  const defaultTitle = titleFromDataType(dataType);

  return {
    key: override.key || dataType,
    title: REGISTRATION_TITLES[dataType] || override.title || defaultTitle,
    datasetContext: override.datasetContext || override.key || dataType,
    description: QUERY_HANDLERS[dataType]?.description || '',
    filterParameters: {
      groupBy: options.groupBy || null,
      department: options.department || null,
      sex: options.sex || null,
      ageGroup: options.ageGroup || null,
    },
    total: result?.total == null
      ? null
      : Number.isFinite(Number(result.total)) ? Number(result.total) : null,
  };
}

// ============================================================
// MODULE EXPORTS
// ============================================================

/**
 * Get list of available query types
 */
function getAvailableQueries() {
  return Object.entries(QUERY_HANDLERS).map(([name, config]) => ({
    name,
    description: config.description,
  }));
}

/**
 * Execute a query by dataType (with Redis caching)
 * @param {string} dataType
 * @param {string} branch
 * @param {string} startDate
 * @param {string} endDate
 * @param {object} [options] - Extra options (e.g. { groupBy: 'weekly' })
 */
/**
 * Query handlers filter with `column BETWEEN $1 AND $2`. A date-only end bound
 * ('2026-11-27') is read as midnight for timestamp columns, which silently drops
 * every record created on the last day of the range (and makes a single-day range
 * always return zero). Extend date-only end bounds to the end of that day; DATE
 * columns ignore the time part, so this is safe for both column types.
 */
function toInclusiveEndBound(endDate) {
  const text = String(endDate ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text} 23:59:59.999` : endDate;
}

const inFlight = new Map();

async function executeQuery(dataType, branch, startDate, endDate, options = {}) {
  const config = QUERY_HANDLERS[dataType];
  if (!config) {
    throw new Error(`Unknown query type: ${dataType}`);
  }

  // Include groupBy and department in cache key when present
  const groupSuffix = options.groupBy ? `:g=${encodeURIComponent(options.groupBy)}` : '';
  const deptSuffix = options.department ? `:d=${encodeURIComponent(options.department)}` : '';
  const sexSuffix = options.sex ? `:sx=${encodeURIComponent(options.sex)}` : '';
  const ageGroupSuffix = options.ageGroup ? `:ag=${encodeURIComponent(options.ageGroup)}` : '';
  const cohortKey = JSON.stringify([options.population, options.programId, options.departmentId, options.positionId]);
  const variant = options.pdfDetail && PDF_BREAKDOWNS.has(dataType) ? ':pdf-detail' : '';
  const cacheKey = getCacheKey(dataType, branch, startDate, endDate) + variant + groupSuffix + deptSuffix + sexSuffix + ageGroupSuffix + `:cohort=${cohortKey}`;
  // Coalesce identical dashboard and export requests only within the same filter and branch scope.
  if (inFlight.has(cacheKey)) return inFlight.get(cacheKey);
  const pending = loadMetric(config, cacheKey, dataType, branch, startDate, endDate, options);
  inFlight.set(cacheKey, pending);
  try {
    return await pending;
  } finally {
    inFlight.delete(cacheKey);
  }
}

async function loadMetric(config, cacheKey, dataType, branch, startDate, endDate, options) {
  const cached = await getCachedResult(cacheKey);
  if (cached) return cached;

  logger.debug(`Executing query: ${dataType}`, { branch, startDate, endDate, options });
  // Scheduled appointments, immunizations and procedures have calendar dates only.
  const wholeDay = options.groupBy === 'hourly' && (dataType.startsWith('appointments-')
    || ['immunization-coverage', 'dental-procedures'].includes(dataType));
  const effectiveOptions = wholeDay ? { ...options, groupBy: 'daily' } : options;
  const result = wholeDay
    ? await config.handler(branch, startDate.slice(0, 10), toInclusiveEndBound(endDate.slice(0, 10)), effectiveOptions)
    : await config.handler(branch, startDate, toInclusiveEndBound(endDate), options);
  const context = result?.chartContext || buildChartContext(dataType, effectiveOptions, result);
  const enrichedResult = {
    ...(result || {}),
    ...(wholeDay && { groupBy: 'daily' }),
    chartContext: wholeDay ? { ...context, title: context.title + ' (full day)' } : context,
  };

  // Store in cache
  await setCachedResult(cacheKey, enrichedResult);

  return enrichedResult;
}

/**
 * Execute multiple queries in parallel (batch endpoint optimization)
 * @param {string[]} dataTypes
 * @param {string} branch
 * @param {string} startDate
 * @param {string} endDate
 * @param {object} [options] - Extra options (e.g. { groupBy: 'weekly' })
 */
async function executeBatchQueries(dataTypes, branch, startDate, endDate, options = {}) {
  const results = {};
  const promises = dataTypes.map(async (dataType) => {
    try {
      const data = await executeQuery(dataType, branch, startDate, endDate, options);
      results[dataType] = { success: true, data };
    } catch (err) {
      const publicError = err.message === 'SUPPLY_ISSUE_HISTORY_UNAVAILABLE'
        ? err.message
        : 'QUERY_FAILED';
      results[dataType] = { success: false, error: publicError };
    }
  });
  await Promise.all(promises);
  return results;
}

/**
 * Check if query type exists
 */
function hasQuery(dataType) {
  return dataType in QUERY_HANDLERS;
}

/**
 * Get distinct departments and sex values for filter dropdowns
 */
async function getCohortFilterOptions(branch) {
  const result = await db.query(`
    WITH latest_profile AS (${LATEST_APPROVED_PROFILE})
    SELECT DISTINCT sp."programId", program.label AS program,
      ep."departmentId", ed.label AS department, ep."positionId", eps.label AS position
    FROM latest_profile lp
    JOIN "UsersPersonal" up ON up.id = lp."patientId"
    JOIN "UserCredentials" uc ON uc.id = lp."patientId" AND uc.identity = lp.profile_type
    LEFT JOIN student_profile sp ON sp."profileId" = lp.id AND lp.profile_type = 'Student'
    LEFT JOIN student_programs program ON program.id = sp."programId"
    LEFT JOIN employee_profile ep ON ep."profileId" = lp.id AND lp.profile_type = 'Employee'
    LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
    LEFT JOIN employee_positions eps ON eps.id = ep."positionId"
    WHERE up.branch IN ('Manila', 'QuezonCity') AND ($1 = 'Both' OR up.branch::text = $1)
  `, [branch]);
  function options(field) {
    return [...new Map(result.rows.filter(row => row[field])
      .map(row => [row[`${field}Id`], { id: row[`${field}Id`], label: row[field] }])).values()]
      .sort((a, b) => a.label.localeCompare(b.label) || a.id - b.id);
  }
  return { programs: options('program'), departments: options('department'), positions: options('position'),
    sexes: ['Male', 'Female', 'Unknown'], ageGroups: AGE_GROUP_CANONICAL };
}

async function getFilterOptions(branch = 'Both') {
  const cacheKey = `${CACHE_PREFIX}filter-options:v5:${branch}`;
  const cached = await getCachedResult(cacheKey);
  if (cached) return cached;

  const { departments, programs } = await fetchRecordedDepartmentsAndPrograms(branch);

  // Academic programs list for analytics department
  const academicPrograms = [
    'BS Architecture',
    'BS Chemical Engineering',
    'BS Civil Engineering',
    'BS Computer Engineering',
    'BS Electrical Engineering',
    'BS Electronics Engineering',
    'BS Industrial Engineering',
    'BS Mechanical Engineering',
    'BS Environmental and Sanitary Engineering',
    'BS Computer Science',
    'BS Data Science and Analytics',
    'BS Entertainment and Multimedia Computing',
    'BS Information Technology',
    'BS Information Systems',
    'BS Accountancy',
    'BS Accounting Information Systems',
    'BSBA Financial Management',
    'BSBA Human Resource Management',
    'BSBA Logistics and Supply Chain Management',
    'BSBA Marketing Management',
    'Bachelor of Arts in English Language',
    'Bachelor of Arts in Political Science',
    'Bachelor of Secondary Education Major in English',
    'Bachelor of Secondary Education Major in Mathematics',
    'Bachelor of Secondary Education Major in Sciences',
    'Bachelor of Special Needs Education',
    'Teaching Certificate Program'
  ];

  // Merge departments + programs from DB with required academic programs.
  const departmentProgramOptions = Array.from(
    new Set(
      [...departments, ...programs, ...academicPrograms]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const sexFilterOptions = ['Male', 'Female', 'Unknown'];
  const ageGroupOptions = [...AGE_GROUP_CANONICAL];

  const data = {
    departments: departmentProgramOptions,
    sexes: sexFilterOptions,
    ageGroups: ageGroupOptions,
  };
  await setCachedResult(cacheKey, data);
  return data;
}

/**
 * Departments/programs that actually appear on approved patient profiles for a branch.
 * Unlike getFilterOptions(), this does not pad the list with the canonical academic
 * programs, so callers that iterate per department (matrix export) skip empty ones.
 */
async function getRecordedDepartmentOptions(branch = 'Both') {
  const cacheKey = `${CACHE_PREFIX}recorded-departments:v1:${branch}`;
  const cached = await getCachedResult(cacheKey);
  if (cached) return cached;

  const { departments, programs } = await fetchRecordedDepartmentsAndPrograms(branch);
  const data = Array.from(
    new Set(
      [...departments, ...programs]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  await setCachedResult(cacheKey, data);
  return data;
}

async function fetchRecordedDepartmentsAndPrograms(branch = 'Both') {
  const [deptResult, programResult] = await Promise.all([
    // Fetch all departments
    db.query(`
      SELECT DISTINCT COALESCE(ed.label, ep.department) AS department
      FROM "employee_profile" ep
      INNER JOIN "profileRecord" pr ON ep."profileId" = pr.id AND pr.profile_type = 'Employee'
      INNER JOIN (${LATEST_APPROVED_PROFILE}) pul ON pul.id = pr.id
      INNER JOIN "UsersPersonal" up ON up.id = pul."patientId"
      LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
      WHERE NULLIF(COALESCE(ed.label, ep.department), '') IS NOT NULL
        AND ($1 = 'Both' OR up.branch::text = $1)
      ORDER BY department
    `, [branch]),
    // Fetch all programs
    db.query(`
      SELECT DISTINCT spg.label AS program
      FROM "student_profile" sp
      INNER JOIN "profileRecord" pr ON sp."profileId" = pr.id AND pr.profile_type = 'Student'
      INNER JOIN (${LATEST_APPROVED_PROFILE}) pul ON pul.id = pr.id
      INNER JOIN "UsersPersonal" up ON up.id = pul."patientId"
      INNER JOIN "student_programs" spg ON spg.id = sp."programId"
      WHERE spg.label IS NOT NULL AND spg.label <> ''
        AND ($1 = 'Both' OR up.branch::text = $1)
      ORDER BY spg.label
    `, [branch]),
  ]);

  return {
    departments: deptResult.rows.map((r) => r.department),
    programs: programResult.rows.map((r) => r.program),
  };
}

// Use the same dates and branch assignments that the report queries use.
async function getDateBounds(branch) {
  const medicine = inventoryLocationFilter(branch, 'mb', 2);
  const supply = inventoryLocationFilter(branch, 'sb', medicine.params.length + 2);
  const { rows: [tables] } = await db.query(`SELECT to_regclass('"SupplyTransactionLog"') AS supply_log`);
  const { rows: [bounds] } = await db.query(`
    WITH dated_records AS (
      SELECT p.id AS patient_id, uc.created_at::date AS day
        FROM "Patients" p JOIN "UserCredentials" uc ON uc.id = p.id
      UNION ALL SELECT "patientId", "createdAt"::date FROM "Consultation"
      UNION ALL SELECT c."patientId", co."recordedAt"::date FROM "ConsultationOutcome" co
        JOIN "Consultation" c ON c.id = co."consultationId"
      UNION ALL SELECT "patientId", created_at::date FROM "VitalSigns"
      UNION ALL SELECT "patientId", created_at::date FROM "DentalRecord"
      UNION ALL SELECT "patientId", created_at::date FROM "patientUpdateLog"
      UNION ALL SELECT pul."patientId", ir."immunizationDate"::date FROM "ImmunizationRecord" ir
        JOIN "patientUpdateLog" pul ON pul.id = ir."immunizationId" WHERE pul.status = 'Approved'
      UNION ALL SELECT pul."patientId", dpr."procedureDate"::date FROM "DentalProcedureRecord" dpr
        JOIN "patientUpdateLog" pul ON pul.id = dpr."dentalProcedureId" WHERE pul.status = 'Approved'
      UNION ALL SELECT ps."patientId", sde."scheduledDate"::date FROM "patientSlot" ps
        JOIN "ScheduleDateEntity" sde ON sde.id = ps."slotEntityId"
    ), visible_dates AS (
      SELECT dr.day FROM dated_records dr JOIN "UsersPersonal" up ON up.id = dr.patient_id
        WHERE $1 = 'Both' OR up.branch::text = $1
      UNION ALL
      SELECT mtl."issuedAt"::date FROM "MedicineTransactionLog" mtl
        JOIN "MedicineEntity" me ON me."transactionId" = mtl.id
        JOIN "MedicineBatch" mb ON mb.id = me."batchId"
        WHERE mtl.action = 'Issue' ${medicine.clause}
      ${tables.supply_log ? `UNION ALL
      SELECT stl."issuedAt"::date FROM "SupplyTransactionLog" stl
        JOIN "SupplyEntity" se ON se."transactionId" = stl.id
        JOIN "SupplyBatch" sb ON sb.id = se."batchId"
        WHERE stl.action = 'Issue' ${supply.clause}` : ''}
    )
    SELECT TO_CHAR(MIN(day), 'YYYY-MM-DD') AS "startDate", TO_CHAR(MAX(day), 'YYYY-MM-DD') AS "endDate"
    FROM visible_dates WHERE isfinite(day)
  `, [branch, ...medicine.params, ...(tables.supply_log ? supply.params : [])]);
  return bounds.startDate ? bounds : null;
}

module.exports = {
  // Registry access
  QUERY_HANDLERS,
  VALID_GROUP_BY,

  // List available types
  getAvailableQueries,

  // Execute
  executeQuery,
  executeBatchQueries,

  // Utilities
  hasQuery,
  getFilterOptions,
  getCohortFilterOptions,
  getDateBounds,
  getRecordedDepartmentOptions,
  toInclusiveEndBound,
};
