const express = require('express');
const logger = require('../../utils/logger.js');
const archiver = require('archiver');
const { jwtProtect } = require('../../config/middleware/jwtProtect.js');
const analytics = require('../../services/analytics/analytics-query.js');
const analyticsExport = require('../../services/analytics/analytics-export.js');
const analyticsMatrixExport = require('../../services/analytics/analytics-matrix-export.js');
const { getStaffBranch, getStaffModulePermissions, getStaffPermissions, isMedicalAdmin } = require('../../services/authorization/permit.js');
const { setSystemAuditLog } = require('../../config/query.js');

const router = express.Router();

async function auditAnalyticsDenial(req, reason, requiredPermission) {
  try {
    await setSystemAuditLog({
      eventType: 'ANALYTICS_ACCESS_DENIED',
      actorId: req.user?.id,
      actorType: 'Staff',
      targetId: null,
      action: 'DENY_ANALYTICS_ACCESS',
      details: JSON.stringify({ reason, requiredPermission, route: req.path }),
      changedBy: 'Medical',
    });
  } catch (err) {
    logger.warn('Failed to audit denied analytics access', { error: err.message });
  }
}

async function requireAnalyticsAccess(req, res, next, requiredPermission = 'analytics_allow_view') {
  try {
    const staffId = req.user.id;
    if (!(await isMedicalAdmin(staffId))) {
      const { modules } = await getStaffModulePermissions(staffId);
      if (!modules.some(({ moduleId, enabled }) => moduleId === 'analytics' && enabled)) {
        await auditAnalyticsDenial(req, 'module_access_denied', requiredPermission);
        return res.status(403).json({ error: 'ANALYTICS_ACCESS_DENIED' });
      }
      const { permissions } = await getStaffPermissions(staffId);
      const viewGrant = permissions.find(({ key }) => key === 'analytics_allow_view');
      const requestedGrant = permissions.find(({ key }) => key === requiredPermission);
      const accessGrant = requiredPermission === 'analytics_allow_view' ? viewGrant : requestedGrant;
      if (!viewGrant?.enabled || !accessGrant?.enabled) {
        await auditAnalyticsDenial(req, 'permission_denied', requiredPermission);
        return res.status(403).json({ error: requiredPermission === 'analytics_allow_view' ? 'ANALYTICS_ACCESS_DENIED' : 'ANALYTICS_EXPORT_ACCESS_DENIED' });
      }
      const viewScope = intersectBranchScope(await getStaffBranch(staffId), viewGrant.branch);
      req.analyticsBranch = viewScope && intersectBranchScope(viewScope, accessGrant.branch);
      if (!req.analyticsBranch) {
        await auditAnalyticsDenial(req, 'branch_scope_denied', requiredPermission);
        return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

function intersectBranchScope(...scopes) {
  let allowed = new Set(['Manila', 'QuezonCity']);
  for (const scope of scopes.filter(Boolean)) {
    const branches = scope === 'Both' ? ['Manila', 'QuezonCity'] : [scope];
    allowed = new Set(branches.filter((branch) => allowed.has(branch)));
  }
  return allowed.size === 2 ? 'Both' : allowed.values().next().value || null;
}

async function loadReportPhysician(staffId) {
  const physicianResult = await require('../../config/db.js').query(
    `SELECT up.first_name, up.last_name, mp.title
     FROM "UsersPersonal" up
     LEFT JOIN "MedicalPersonnel" mp ON up.id = mp.id
     WHERE up.id = $1`,
    [staffId]
  );
  const physician = physicianResult.rows[0] || {};
  return {
    id: staffId,
    firstName: physician.first_name,
    lastName: physician.last_name,
    title: physician.title || '',
  };
}

async function canAccessBranch(staffId, branch, staffBranch) {
  if (staffBranch === undefined) staffBranch = await getStaffBranch(staffId);
  return staffBranch === 'Both' || staffBranch === branch;
}

function isStrictDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isWithinAnalyticsRange(startDate, endDate, groupBy) {
  if (groupBy === 'hourly') {
    if (isStrictDate(startDate)) return startDate === endDate;
    return typeof startDate === 'string' && typeof endDate === 'string'
      && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):00:00$/.test(startDate)
      && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):59:59\.999$/.test(endDate)
      && isStrictDate(startDate.slice(0, 10)) && startDate.slice(0, 10) === endDate.slice(0, 10)
      && startDate <= endDate;
  }
  return isStrictDate(startDate) && isStrictDate(endDate) && startDate <= endDate;
}

// Backward-compatible aliases for analytics dataType keys.
const DATA_TYPE_ALIASES = Object.freeze({
  'appointments-accomodated-trends': 'appointments-accommodated-trends',
  'appointments-accommodated-trend': 'appointments-accommodated-trends',
  'accommodated-trends': 'appointments-accommodated-trends',
  'accommodated-trend': 'appointments-accommodated-trends',
  'accommodated-appointments-trends': 'appointments-accommodated-trends',
  'vital-signs-boxplot': 'vital-signs-box-plot',
  'vital-sign-box-plot': 'vital-signs-box-plot',
  'oral-finding-percentages': 'oral-findings-percentages',
  'oral-findings-percentage': 'oral-findings-percentages',
  'lifestyle-statistic': 'lifestyle-statistics',
  'patient-credentials-status': 'patient-credential-status',
  'patient-population-manila-vs-qc': 'patient-population-by-branch',
  'inventory-consumption-trend': 'inventory-consumption-trends',
  'most-consumed-medicines': 'most-consumed-medicine',
  'most-consumed-supplies': 'most-consumed-supply',
  // Category labels used as query keys by older clients / cached bundles.
  emr: 'female-reproductive-health',
  lifestyle: 'lifestyle-statistics',
  general: 'patient-credential-status',
  inventory: 'inventory-report-summary',
});

function normalizeDataTypeKey(value) {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return DATA_TYPE_ALIASES[normalized] || normalized;
}

function buildDataTypeMappings(values = []) {
  if (!Array.isArray(values)) return [];
  return values
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .map((requested) => ({ requested, normalized: normalizeDataTypeKey(requested) }))
    .filter((entry) => entry.normalized);
}

function normalizeFilterInput(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === null) return undefined;
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned.toLowerCase() === 'all') return undefined;
  return cleaned;
}

function pickFilterValue(sources, keys) {
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      const normalized = normalizeFilterInput(source[key]);
      if (normalized) return normalized;
    }
  }
  return undefined;
}

function resolveAnalyticsFilters(primary, secondary = {}) {
  const nestedPrimary = primary && typeof primary.filters === 'object' ? primary.filters : {};
  const nestedSecondary = secondary && typeof secondary.filters === 'object' ? secondary.filters : {};
  const sources = [primary, nestedPrimary, secondary, nestedSecondary];

  const population = pickFilterValue(sources, ['population']);
  const programId = pickFilterValue(sources, ['programId']);
  const departmentId = pickFilterValue(sources, ['departmentId']);
  const positionId = pickFilterValue(sources, ['positionId']);
  if ((population && !['All', 'Student', 'Employee'].includes(population))
    || [programId, departmentId, positionId].some(id => id && (!/^[1-9]\d*$/.test(id) || Number(id) > 2147483647))
    || (population === 'Student' && (departmentId || positionId))
    || (population === 'Employee' && programId)) {
    throw Object.assign(new Error('Invalid population filters'), { code: 'INVALID_POPULATION_FILTERS' });
  }

  return {
    ...(population && { population }),
    ...(programId && { programId }),
    ...(departmentId && { departmentId }),
    ...(positionId && { positionId }),
    groupBy: pickFilterValue(sources, ['groupBy', 'group_by', 'group']),
    department: pickFilterValue(sources, ['department', 'departmentFilter', 'dept', 'program']),
    sex: pickFilterValue(sources, ['sex', 'gender']),
    ageGroup: pickFilterValue(sources, ['ageGroup', 'age_group', 'age']),
  };
}

/**
 * GET /analytics/queries
 * List available query types
 */
router.get('/queries', jwtProtect('medical'), requireAnalyticsAccess, async (req, res) => {
  try {
    const queries = analytics.getAvailableQueries();
    res.json({ success: true, queries });
  } catch (err) {
    logger.error('Error fetching query types', { error: err.message });
    res.status(500).json({ error: 'FETCH_FAILED' });
  }
});

/**
 * GET /analytics/filter-options
 * Returns distinct departments and sex values for filter dropdowns
 */
router.get('/filter-options', jwtProtect('medical'), requireAnalyticsAccess, async (req, res) => {
  try {
    const staffBranch = req.analyticsBranch || await getStaffBranch(req.user.id);
    const { branch } = req.query || {};
    if (branch !== undefined) {
      if (!['Both', 'Manila', 'QuezonCity'].includes(branch)) {
        return res.status(400).json({ error: 'INVALID_BRANCH' });
      }
      if (!(await canAccessBranch(req.user.id, branch, staffBranch))) {
        return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
      }
      return res.json(await analytics.getCohortFilterOptions(branch));
    }
    const data = await analytics.getFilterOptions(staffBranch);
    res.json({ success: true, ...data });
  } catch (err) {
    logger.error('Error fetching filter options', { error: err.message });
    res.status(500).json({ error: 'FETCH_FAILED' });
  }
});

// Return the recorded date span for the selected, authorized branch.
router.get('/date-bounds', jwtProtect('medical'), requireAnalyticsAccess, async (req, res) => {
  try {
    const { branch } = req.query;
    if (!['Both', 'Manila', 'QuezonCity'].includes(branch)) {
      return res.status(400).json({ error: 'INVALID_BRANCH' });
    }
    if (!(await canAccessBranch(req.user.id, branch, req.analyticsBranch))) {
      return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
    }
    return res.json({ range: await analytics.getDateBounds(branch) });
  } catch (err) {
    logger.error('Error fetching analytics date bounds', { error: err.message });
    return res.status(500).json({ error: 'FETCH_FAILED' });
  }
});

/**
 * GET /analytics/query/:dataType
 * Query params: branch ('Manila' | 'QuezonCity' | 'Both'), startDate and endDate.
 */
router.get('/query/:dataType', jwtProtect('medical'), requireAnalyticsAccess, async (req, res) => {
  try {
    const { dataType } = req.params;
    const { branch, startDate, endDate } = req.query;
    const filters = resolveAnalyticsFilters(req.query);
    const { groupBy, sex, department, ageGroup } = filters;
    const requestedDataType = String(dataType || '').trim();
    const normalizedDataType = normalizeDataTypeKey(requestedDataType);

    // Validate required params
    if (!branch) {
      return res.status(400).json({ error: 'BRANCH_REQUIRED' });
    }
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'DATE_RANGE_REQUIRED' });
    }

    // Validate branch
    const validBranches = ['Manila', 'QuezonCity', 'Both'];
    if (!validBranches.includes(branch)) {
      return res.status(400).json({ error: 'INVALID_BRANCH' });
    }

    // Validate dates
    if (!isWithinAnalyticsRange(startDate, endDate, groupBy)) {
      return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
    }

    // Check query type exists
    if (!normalizedDataType || !analytics.hasQuery(normalizedDataType)) {
      return res.status(404).json({
        error: 'QUERY_NOT_FOUND',
      dataType: requestedDataType || dataType,
      });
    }

    // Check user branch access
    if (!(await canAccessBranch(req.user.id, branch, req.analyticsBranch))) {
      return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
    }

    logger.info('Analytics query requested', {
      dataType: requestedDataType,
      canonicalDataType: normalizedDataType,
      branch,
      startDate,
      endDate,
      department: department || null,
      sex: sex || null,
      ageGroup: ageGroup || null,
      userId: req.user.id,
    });

    const data = await analytics.executeQuery(normalizedDataType, branch, startDate, endDate, filters);
    await setSystemAuditLog({ eventType: 'ANALYTICS_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'QUERY_ANALYTICS', details: JSON.stringify({ dataType: normalizedDataType, branch, startDate, endDate, ...filters }), changedBy: 'Medical' });

    const response = {
      success: true,
      dataType: requestedDataType,
      branch,
      dateRange: { startDate, endDate },
      data,
    };
    if (requestedDataType !== normalizedDataType) {
      response.canonicalDataType = normalizedDataType;
    }

    res.json(response);
  } catch (err) {
    if (err.code === 'INVALID_POPULATION_FILTERS') return res.status(400).json({ error: err.code });
    logger.error('Analytics query failed', { error: err.message });
    res.status(500).json({ error: 'QUERY_FAILED' });
  }
});

/**
 * POST /analytics/batch
 * Execute multiple analytics queries in a single request
 * Reduces HTTP overhead when loading the analytics dashboard.
 *
 * Body: { dataTypes: string[], branch, startDate, endDate }
 */
router.post('/batch', jwtProtect('medical'), requireAnalyticsAccess, async (req, res) => {
  try {
    const { dataTypes, branch, startDate, endDate } = req.body;
    const filters = resolveAnalyticsFilters(req.body, req.query);
    const { groupBy, department, sex, ageGroup } = filters;
    const dataTypeMappings = buildDataTypeMappings(dataTypes);

    if (!Array.isArray(dataTypes) || dataTypes.length === 0 || dataTypeMappings.length === 0) {
      return res.status(400).json({ error: 'DATA_TYPES_REQUIRED' });
    }
    if (dataTypeMappings.length > 30) {
      return res.status(400).json({ error: 'TOO_MANY_QUERIES', message: 'Maximum 30 queries per batch' });
    }
    if (!branch || !startDate || !endDate) {
      return res.status(400).json({ error: 'MISSING_PARAMS' });
    }

    const validBranches = ['Manila', 'QuezonCity', 'Both'];
    if (!validBranches.includes(branch)) {
      return res.status(400).json({ error: 'INVALID_BRANCH' });
    }

    if (!isWithinAnalyticsRange(startDate, endDate, groupBy)) {
      return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
    }

    // Validate all query types exist
    const invalidTypes = dataTypeMappings
      .filter((entry) => !analytics.hasQuery(entry.normalized))
      .map((entry) => entry.requested);
    if (invalidTypes.length > 0) {
      return res.status(400).json({ error: 'INVALID_QUERY_TYPES', invalidTypes });
    }

    const normalizedDataTypes = Array.from(new Set(dataTypeMappings.map((entry) => entry.normalized)));

    // Check user branch access
    if (!(await canAccessBranch(req.user.id, branch, req.analyticsBranch))) {
      return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
    }

    logger.info('Analytics batch query requested', {
      count: dataTypeMappings.length,
      normalizedCount: normalizedDataTypes.length,
      branch,
      startDate,
      endDate,
      department: department || null,
      sex: sex || null,
      ageGroup: ageGroup || null,
      userId: req.user.id,
    });

    const normalizedResults = await analytics.executeBatchQueries(
      normalizedDataTypes,
      branch,
      startDate,
      endDate,
      filters
    );
    await setSystemAuditLog({ eventType: 'ANALYTICS_ACCESS', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'BATCH_QUERY_ANALYTICS', details: JSON.stringify({ dataTypes: normalizedDataTypes, branch, startDate, endDate, ...filters, failedCount: Object.values(normalizedResults).filter((result) => !result.success).length }), changedBy: 'Medical' });

    const results = {};
    for (const entry of dataTypeMappings) {
      results[entry.requested] = normalizedResults[entry.normalized] || { success: false, error: 'QUERY_NOT_FOUND' };
    }

    res.json({
      success: true,
      branch,
      dateRange: { startDate, endDate },
      results,
    });
  } catch (err) {
    if (err.code === 'INVALID_POPULATION_FILTERS') return res.status(400).json({ error: err.code });
    logger.error('Analytics batch query failed', { error: err.message });
    res.status(500).json({ error: 'BATCH_QUERY_FAILED' });
  }
});

// ============================================================
// EXPORT ENDPOINTS (CSV / Excel / PDF)
// ============================================================

/**
 * Shared validation middleware for export requests
 */
function validateExportParams(req, res) {
  const { groupBy } = resolveAnalyticsFilters(req.body, req.query);
  const { format, branch, startDate, endDate } = req.body;

  if (!format || !['csv', 'excel', 'pdf'].includes(format)) {
    res.status(400).json({ error: 'INVALID_FORMAT', message: 'format must be csv, excel, or pdf' });
    return null;
  }
  if (!branch) {
    res.status(400).json({ error: 'BRANCH_REQUIRED' });
    return null;
  }
  const validBranches = ['Manila', 'QuezonCity', 'Both'];
  if (!validBranches.includes(branch)) {
    res.status(400).json({ error: 'INVALID_BRANCH' });
    return null;
  }
  if (!startDate || !endDate) {
    res.status(400).json({ error: 'DATE_RANGE_REQUIRED' });
    return null;
  }
  if (!isWithinAnalyticsRange(startDate, endDate, groupBy)) {
    res.status(400).json({ error: 'INVALID_DATE_RANGE' });
    return null;
  }

  return { format, branch, startDate, endDate };
}

/**
 * GET /analytics/export/presets
 * Get available export presets
 */
router.get('/export/presets', jwtProtect('medical'), (req, res, next) => requireAnalyticsAccess(req, res, next, 'analytics_allow_export'), (req, res) => {
  res.json({ success: true, presets: analyticsExport.EXPORT_PRESETS });
});

/**
 * GET /analytics/export/types
 * Get available export data types with metadata
 */
router.get('/export/types', jwtProtect('medical'), (req, res, next) => requireAnalyticsAccess(req, res, next, 'analytics_allow_export'), (req, res) => {
  res.json({ success: true, types: analyticsExport.EXPORT_META });
});

/**
 * POST /analytics/export
 * Export analytics data to the requested format.
 *
 * Body:
 *   - format: 'csv' | 'excel' | 'pdf'
 *   - branch: 'Manila' | 'QuezonCity' | 'Both'
 *   - startDate: YYYY-MM-DD
 *   - endDate: YYYY-MM-DD
 *   - dataTypes?: string[]     (specific queries to include)
 *   - preset?: string          (preset name, overrides dataTypes)
 */
router.post('/export', jwtProtect('medical'), (req, res, next) => requireAnalyticsAccess(req, res, next, 'analytics_allow_export'), async (req, res) => {
  try {
    const params = validateExportParams(req, res);
    if (!params) return;

    const { format, branch, startDate, endDate } = params;
    const { dataTypes: rawDataTypes, preset } = req.body;
    const filters = resolveAnalyticsFilters(req.body, req.query);
    const { groupBy, sex, department, ageGroup } = filters;
    const normalizedRawDataTypes = Array.isArray(rawDataTypes)
      ? rawDataTypes
        .map((value) => normalizeDataTypeKey(String(value ?? '').trim()))
        .filter(Boolean)
      : rawDataTypes;

    // Resolve which queries to include
    const dataTypes = analyticsExport.resolveDataTypes(normalizedRawDataTypes, preset);
    if (dataTypes.length === 0) {
      return res.status(400).json({ error: 'NO_VALID_DATA_TYPES' });
    }
    // Check user branch access
    if (!(await canAccessBranch(req.user.id, branch, req.analyticsBranch))) {
      return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
    }


    logger.info('Analytics export requested', {
      format,
      branch,
      startDate,
      endDate,
      groupBy: groupBy || null,
      department: department || null,
      sex: sex || null,
      ageGroup: ageGroup || null,
      dataTypes: dataTypes.length,
      preset: preset || null,
      userId: req.user.id,
    });

    const meta = {
      branch,
      startDate,
      endDate,
      ...filters,
      requestedDataTypes: dataTypes,
      generatedAt: new Date().toISOString(),
    };

    // ── CSV (Matrix ZIP bundle: flat + wide per sheet) ──────
    if (format === 'csv') {
      const csvFiles = await analyticsMatrixExport.generateMatrixCsvFiles(meta, dataTypes);
      if (csvFiles.analyticsFailures?.length) return res.status(503).json({ error: 'EXPORT_INCOMPLETE' });
      await setSystemAuditLog({ eventType: 'ANALYTICS_EXPORT', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'EXPORT_ANALYTICS', details: JSON.stringify({ format, branch, startDate, endDate, ...filters, dataTypes, preset: preset || null, outcome: 'generated' }), changedBy: 'Medical' });
      const filename = analyticsExport.buildFilename(
        (preset || 'analytics_matrix').replace(/\s+/g, '_').toLowerCase(),
        branch,
        startDate,
        endDate,
        'zip'
      );

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      await new Promise((resolve, reject) => {
        const archive = archiver('zip', { zlib: { level: 9 } });
        archive.on('error', reject);
        res.on('close', () => archive.destroy());
        res.on('finish', resolve);
        archive.pipe(res);

        for (const file of csvFiles) {
          archive.append(file.content, { name: file.filename });
        }

        archive.finalize();
      });
      return;
    }

    // ── Excel (Matrix workbook with category tabs) ──────────
    if (format === 'excel') {
      const workbook = await analyticsMatrixExport.generateMatrixExcelWorkbook(meta, dataTypes);
      if (workbook.analyticsFailures?.length) return res.status(503).json({ error: 'EXPORT_INCOMPLETE' });
      await setSystemAuditLog({ eventType: 'ANALYTICS_EXPORT', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'EXPORT_ANALYTICS', details: JSON.stringify({ format, branch, startDate, endDate, ...filters, dataTypes, preset: preset || null, outcome: 'generated' }), changedBy: 'Medical' });
      const filename = analyticsExport.buildFilename(
        (preset || 'analytics_matrix').replace(/\s+/g, '_').toLowerCase(),
        branch,
        startDate,
        endDate,
        'xlsx'
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      // Awaited so a stream/write failure is caught below instead of becoming an
      // unhandled rejection that leaves the download hanging.
      await workbook.xlsx.write(res);
      res.end();
      return;
    }

    // Fetch analytics data for PDF export.
    const data = await analyticsExport.fetchExportData(dataTypes, branch, startDate, endDate, filters);
    if (data.failedTypes?.length) return res.status(503).json({ error: 'EXPORT_INCOMPLETE' });

    if (Object.keys(data).length === 0) {
      return res.status(404).json({ error: 'NO_DATA', message: 'No data found for the selected queries' });
    }

    // ── PDF ──────────────────────────────────────────────────
    {
      // Physician info for PDF signature
      meta.physician = await loadReportPhysician(req.user.id);
      meta.title = preset
        ? (analyticsExport.EXPORT_PRESETS[preset]?.label || 'Analytics Report')
        : 'Analytics Report';

      const { buffer, filename } = await analyticsExport.generatePDF(data, meta);
      await setSystemAuditLog({ eventType: 'ANALYTICS_EXPORT', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'EXPORT_ANALYTICS', details: JSON.stringify({ format, branch, startDate, endDate, ...filters, dataTypes, preset: preset || null, outcome: 'generated' }), changedBy: 'Medical' });
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    }
  } catch (err) {
    if (err.code === 'INVALID_POPULATION_FILTERS') return res.status(400).json({ error: err.code });
    logger.error('Analytics export failed', { error: err.message, stack: err.stack });
    if (!res.headersSent) {
      res.status(500).json({ error: 'EXPORT_FAILED' });
    }
  }
});

/**
 * POST /analytics/export/single
 * Export a single metric to PDF (focused report with table + chart).
 *
 * Body:
 *   - dataType: string
 *   - branch: 'Manila' | 'QuezonCity' | 'Both'
 *   - startDate: YYYY-MM-DD
 *   - endDate: YYYY-MM-DD
 */
router.post('/export/single', jwtProtect('medical'), (req, res, next) => requireAnalyticsAccess(req, res, next, 'analytics_allow_export'), async (req, res) => {
  try {
    const { dataType, branch, startDate, endDate } = req.body;
    const filters = resolveAnalyticsFilters(req.body, req.query);
    const { groupBy, sex, department, ageGroup } = filters;
    const requestedDataType = String(dataType || '').trim();
    const normalizedDataType = normalizeDataTypeKey(requestedDataType);

    if (!normalizedDataType || !analyticsExport.EXPORT_META[normalizedDataType]) {
      return res.status(400).json({ error: 'INVALID_DATA_TYPE' });
    }
    if (!branch || !['Manila', 'QuezonCity', 'Both'].includes(branch)) {
      return res.status(400).json({ error: 'INVALID_BRANCH' });
    }
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'DATE_RANGE_REQUIRED' });
    }
    if (!isWithinAnalyticsRange(startDate, endDate, groupBy)) {
      return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
    }

    // Check user branch access
    if (!(await canAccessBranch(req.user.id, branch, req.analyticsBranch))) {
      return res.status(403).json({ error: 'BRANCH_ACCESS_DENIED' });
    }

    logger.info('Single metric export requested', {
      dataType: requestedDataType,
      canonicalDataType: normalizedDataType,
      branch,
      startDate,
      endDate,
      department: department || null,
      sex: sex || null,
      ageGroup: ageGroup || null,
      userId: req.user.id,
    });

    // Fetch data for single metric
    const fetchResult = await analyticsExport.fetchExportData([normalizedDataType], branch, startDate, endDate, filters);
    if (fetchResult.failedTypes?.length) return res.status(503).json({ error: 'EXPORT_INCOMPLETE' });
    const result = fetchResult[normalizedDataType];

    if (!result) {
      return res.status(404).json({ error: 'NO_DATA' });
    }

    const meta = {
      branch,
      startDate,
      endDate,
      ...filters,
      physician: await loadReportPhysician(req.user.id),
    };

    const { buffer, filename } = await analyticsExport.generateSingleMetricPDF(normalizedDataType, result, meta);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Content-Type', 'application/pdf');
    await setSystemAuditLog({ eventType: 'ANALYTICS_EXPORT', actorId: req.user.id, actorType: 'Staff', targetId: null, action: 'EXPORT_SINGLE_ANALYTICS', details: JSON.stringify({ dataType: normalizedDataType, branch, startDate, endDate, ...filters, outcome: 'completed' }), changedBy: 'Medical' });
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(buffer);
  } catch (err) {
    if (err.code === 'INVALID_POPULATION_FILTERS') return res.status(400).json({ error: err.code });
    logger.error('Single metric export failed', { error: err.message, stack: err.stack });
    if (!res.headersSent) {
      res.status(500).json({ error: 'EXPORT_FAILED' });
    }
  }
});

module.exports = router;
