const express = require('express');
const router = express.Router();
const db = require('../../config/query.js');
const { jwtProtect } = require('../../config/middleware/jwtProtect.js');
const logger = require('../../utils/logger.js');
const notificationsRouter = require('./notifications.js');
const { setKey } = require('../../config/redis.js');
const { staffPresenceKey } = require('../../utils/access-token-session.js');
const {
    getStaffBranch, getStaffPermissions, isMedicalAdmin, isMedicalPermitted, permissions,
} = require('../../services/authorization/permit.js');
const {
    patientLookupCampuses, resolvePatientLookupBranch,
} = require('../../services/authorization/patient-search.js');

const ALLOWED_SEARCH_BRANCHES = new Set(['Manila', 'QuezonCity', 'Both']);
const MAX_SEARCH_INPUT_LENGTH = 120;

function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function validateSearchInput(value, fieldName) {
    if (!value) {
        return `${fieldName} is required`;
    }
    if (value.length > MAX_SEARCH_INPUT_LENGTH) {
        return `${fieldName} must be at most ${MAX_SEARCH_INPUT_LENGTH} characters`;
    }
    return null;
}

async function authorizePatientSearch(req, res, requestedBranch, purpose = 'Records') {
    const branch = normalizeText(requestedBranch);

    if (!ALLOWED_SEARCH_BRANCHES.has(branch)) {
        res.status(400).json({
            error: 'INVALID_BRANCH',
            message: 'branch must be one of Manila, QuezonCity, or Both',
        });
        return null;
    }

    const [designation, { permissions: grants }, isAdmin] = await Promise.all([
        getStaffBranch(req.user.id),
        getStaffPermissions(req.user.id),
        isMedicalAdmin(req.user.id),
    ]);
    const effectiveBranch = resolvePatientLookupBranch(
        patientLookupCampuses(grants, designation, isAdmin, purpose), branch
    );
    if (!effectiveBranch) {
        res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Insufficient permission to search patient records.',
        });
        return null;
    }

    const { permitted } = await isMedicalPermitted(req.user.id, permissions.privileged_to_perform_on_superior);
    return { branch: effectiveBranch, canIncludeProtected: permitted === true };
}

// Helper function to get user ID via identifier
async function getUserIDViaIdentifier(identifier, { branch, canIncludeProtected }) {
    const query = `
        SELECT uc.id as "userId", up.first_name, up.middle_name, up.last_name, up.identifier
        FROM "UserCredentials" uc
        INNER JOIN "UsersPersonal" up ON uc.id = up.id
        JOIN "Patients" p ON p.id = up.id
        WHERE up.identifier::text ILIKE '%' || $1 || '%' AND 
        (up.branch = $2 OR $2 = 'Both')
        AND ($3::boolean OR p.profile <> 'Superior')
    `;
    const result = await db.query(query, [identifier, branch, canIncludeProtected]);
    return result.rows;
}

async function getUserIdViaName(name, { branch, canIncludeProtected }) {
    const tags = name
        .split(/\s+/)
        .map(t => t.trim())
        .filter(Boolean);

    const scoreClauses = [];
    const searchConditions = [];
    const params = [];

    tags.forEach((tag, i) => {
        const paramIndex = i + 1;
        params.push(`%${tag}%`);
        // Score weighting: first=3, middle=1, last=2
        scoreClauses.push(`(CASE WHEN up.first_name ILIKE $${paramIndex} THEN 3 ELSE 0 END +
                           CASE WHEN up.middle_name ILIKE $${paramIndex} THEN 1 ELSE 0 END +
                           CASE WHEN up.last_name ILIKE $${paramIndex} THEN 2 ELSE 0 END)`);
        // Each word must match at least one name field
        searchConditions.push(`(up.first_name ILIKE $${paramIndex} OR up.middle_name ILIKE $${paramIndex} OR up.last_name ILIKE $${paramIndex})`);
    });

    const branchIndex = params.length + 1;
    params.push(branch, canIncludeProtected);

    const query = `
        SELECT DISTINCT uc.id AS "userId",
               up.first_name, up.middle_name, up.last_name, up.identifier,
               (${scoreClauses.join(' + ')}) AS score
        FROM "UserCredentials" uc
        JOIN "UsersPersonal" up ON uc.id = up.id
        JOIN "Patients" p ON p.id = up.id
        WHERE (${searchConditions.join(' AND ')})
          AND (up.branch = $${branchIndex} OR $${branchIndex} = 'Both')
          AND ($${branchIndex + 1}::boolean OR p.profile <> 'Superior')
        ORDER BY score DESC
        LIMIT 50
    `;

    const result = await db.query(query, params);
    return result.rows;
}

// Helper function to get user ID via email
async function getUserIdViaEmail(email, { branch, canIncludeProtected }) {
    const query = `
        SELECT uc.id as "userId", uc.email, up.first_name, up.middle_name, up.last_name, up.identifier
        FROM "UserCredentials" uc
        JOIN "UsersPersonal" up ON uc.id = up.id
        JOIN "Patients" p ON p.id = up.id
        WHERE LOWER(uc.email) LIKE '%' || LOWER($1) || '%' AND 
        (up.branch = $2 OR $2 = 'Both')
        AND ($3::boolean OR p.profile <> 'Superior')
    `;
    const result = await db.query(query, [email, branch, canIncludeProtected]);
    return result.rows;
}

// Unified patient search — name, identifier, and email in one query
async function searchPatients(query, { branch, canIncludeProtected }) {
    const param = `%${query}%`;
    const sql = `
        SELECT DISTINCT uc.id AS "userId", uc.email,
               up.first_name, up.middle_name, up.last_name, up.identifier,
               p.profile::text AS profile_type,
               spd.label AS program,
               sp.year,
               COALESCE(ed.label, ep.department) AS department,
               ep.role
        FROM "UserCredentials" uc
        JOIN "UsersPersonal" up ON uc.id = up.id
        JOIN "Patients" p ON p.id = uc.id
        LEFT JOIN LATERAL (
            SELECT pr2.id
            FROM "profileRecord" pr2
            JOIN "patientUpdateLog" pul2 ON pul2.id = pr2.id
            WHERE pul2."patientId" = uc.id
            ORDER BY pul2.created_at DESC
            LIMIT 1
        ) pr ON true
        LEFT JOIN "student_profile" sp ON sp."profileId" = pr.id
        LEFT JOIN "student_programs" spd ON spd.id = sp."programId"
        LEFT JOIN "employee_profile" ep ON ep."profileId" = pr.id
        LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
        WHERE (
            up.first_name  ILIKE $1 OR
            up.middle_name ILIKE $1 OR
            up.last_name   ILIKE $1 OR
            LOWER(uc.email) LIKE LOWER($1) OR
            up.identifier::text ILIKE $1
        )
        AND (up.branch = $2 OR $2 = 'Both')
        AND ($3::boolean OR p.profile <> 'Superior')
        LIMIT 50
    `;
    const result = await db.query(sql, [param, branch, canIncludeProtected]);
    return result.rows;
}

router.post('/me/presence', jwtProtect('medical'), async (req, res) => {
    if (!req.user.jti || typeof req.body?.active !== 'boolean') {
        return res.sendStatus(400);
    }
    try {
        await setKey(staffPresenceKey(req.user.id, req.user.jti), req.body.active ? 'Active' : 'Away', 150);
        return res.sendStatus(204);
    } catch (error) {
        logger.error('Failed to record staff presence:', error);
        return res.sendStatus(503);
    }
});

// Route: Get current staff's own profile info
router.get('/me/profile', jwtProtect("medical"), async (req, res) => {
    try {
        const result = await db.query(
            `SELECT
               uc.email,
               up.first_name, up.middle_name, up.last_name,
               mp.role AS personnel_role,
               mp.designation AS branch,
               mp.is_active
             FROM "UserCredentials" uc
             LEFT JOIN "UsersPersonal" up ON up.id = uc.id
             LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
             WHERE uc.id = $1`,
            [req.user.id]
        );

        // A valid JWT guarantees this user exists in UserCredentials
        if (result.rows.length === 0) {
            return res.status(500).json({ error: 'Unexpected: authenticated user not found in credentials' });
        }

        const row = result.rows[0];
        const nameParts = [
            row.first_name,
            row.middle_name ? `${row.middle_name[0]}.` : null,
            row.last_name,
        ].filter(Boolean);

        res.json({
            email: row.email || null,
            name: nameParts.length > 0 ? nameParts.join(' ') : null,
            firstName: row.first_name || null,
            lastName: row.last_name || null,
            role: row.personnel_role || null,
            branch: row.branch || null,
            isActive: row.is_active ?? true,
        });
    } catch (error) {
        logger.error('Error fetching own profile:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Current staff member's own medical-portal login activity.
router.get('/me/login-activity', jwtProtect('medical'), async (req, res) => {
    try {
        const columns = await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'UserLoginAttempt'`);
        const available = new Set(columns.rows.map((row) => row.column_name));
        const timestamp = available.has('attempted_at') ? 'attempted_at' : available.has('created_at') ? 'created_at' : null;
        // Without a portal discriminator, do not expose another portal's activity.
        if (!timestamp || !available.has('type')) return res.json({ ok: true, sessions: [] });
        const ip = available.has('ip_address') ? 'ip_address' : 'NULL::text AS ip_address';
        const agent = available.has('user_agent') ? 'user_agent' : 'NULL::text AS user_agent';
        const result = await db.query(`SELECT id, was_successful, ${timestamp} AS login_at, ${ip}, ${agent}
            FROM "UserLoginAttempt" WHERE user_id = $1 AND type = 'Medical'
            ORDER BY login_at DESC LIMIT 50`, [req.user.id]);
        return res.json({ ok: true, sessions: result.rows.map((row) => ({
            id: String(row.id), wasSuccessful: Boolean(row.was_successful), timestamp: row.login_at,
            ipAddress: row.ip_address || null, userAgent: row.user_agent || null,
        })) });
    } catch (error) {
        if (error?.code === '42P01' || error?.code === '42703') return res.json({ ok: true, sessions: [] });
        logger.error('Error fetching own login activity:', error);
        return res.status(500).json({ ok: false, message: 'Unable to load login activity.' });
    }
});

// Route: Get current user's module permissions
router.get('/me/permissions', jwtProtect("medical"), async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
        const {
            getStaffModulePermissions,
            isGlobalAction,
        } = require('../../services/authorization/permit.js');
        const modulePerms = await getStaffModulePermissions(req.user.id);
        const granularPerms = await getStaffPermissions(req.user.id);
        const isAdmin = await isMedicalAdmin(req.user.id);
        const branch = await getStaffBranch(req.user.id);

        const granularByKey = {};
        for (const perm of granularPerms?.permissions || []) {
            if (!perm?.key) continue;
            const global = isGlobalAction?.(perm.key) || false;
            granularByKey[perm.key] = Boolean(perm.enabled && (!global || perm.branch === 'Both'));
        }

        const searchPatientPermissions = granularByKey;

        res.json({
            modules: modulePerms.modules,
            isAdmin: !!isAdmin,
            branch: branch || 'Both',
            searchPatientPermissions,
            patientSearchBranches: patientLookupCampuses(granularPerms?.permissions || [], branch, isAdmin, 'Records'),
            permissionBranches: Object.fromEntries((granularPerms?.permissions || []).filter(perm => perm.enabled).map(perm => [perm.key, perm.branch])),
        });
    } catch (error) {
        logger.error('Error fetching own permissions:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Route: Unified patient search by name, identifier, or email
router.get('/id/search', jwtProtect("medical"), async (req, res) => {
    try {
        const query = normalizeText(req.query.query);
        const scope = await authorizePatientSearch(req, res, req.query.branch, 'Inventory');
        if (!scope) return;
        const { branch } = scope;

        const queryValidationError = validateSearchInput(query, 'query');
        if (queryValidationError) {
            return res.status(400).json({
                error: 'INVALID_QUERY',
                message: queryValidationError,
            });
        }

        const users = await searchPatients(query, scope);

        logger.info(`[STAFF_SEARCH] userId=${req.user.id} route=/id/search branch=${branch} queryLength=${query.length} results=${users.length}`);
        res.json({
            users: users.map((u) => ({
                id: u.userId,
                email: u.email,
                firstName: u.first_name,
                middleName: u.middle_name,
                lastName: u.last_name,
                identifier: u.identifier,
                profile_type: u.profile_type ?? null,
                program: u.program ?? null,
                year: u.year ?? null,
                department: u.department ?? null,
                role: u.role ?? null,
            })),
        });
    } catch (error) {
        logger.error('Error in unified patient search:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Route: Get user ID by identifier
router.get('/id/identifier/:identifier/:branch', jwtProtect("medical"), async (req, res) => {
    try {
        const identifier = normalizeText(req.params.identifier);
        const scope = await authorizePatientSearch(req, res, req.params.branch);
        if (!scope) return;
        const { branch } = scope;

        const identifierValidationError = validateSearchInput(identifier, 'identifier');
        if (identifierValidationError) {
            return res.status(400).json({
                error: 'INVALID_IDENTIFIER',
                message: identifierValidationError,
            });
        }

        const users = await getUserIDViaIdentifier(identifier, scope);
        
        logger.info(`[STAFF_SEARCH] userId=${req.user.id} route=/id/identifier branch=${branch} identifierLength=${identifier.length} results=${users.length}`);
        res.json({ users: users.map(u => ({ id: u.userId, firstName: u.first_name, middleName: u.middle_name, lastName: u.last_name, identifier: u.identifier })) });
    } catch (error) {
        logger.error('Error getting user ID by identifier:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Route: Get user ID by name
router.get('/id/name/:name/:branch', jwtProtect("medical"), async (req, res) => {
    try {
        const name = normalizeText(req.params.name);
        const scope = await authorizePatientSearch(req, res, req.params.branch);
        if (!scope) return;
        const { branch } = scope;

        const nameValidationError = validateSearchInput(name, 'name');
        if (nameValidationError) {
            return res.status(400).json({
                error: 'INVALID_NAME',
                message: nameValidationError,
            });
        }

        const users = await getUserIdViaName(name, scope);
        
        logger.info(`[STAFF_SEARCH] userId=${req.user.id} route=/id/name branch=${branch} nameLength=${name.length} results=${users.length}`);
        res.json({ users: users.map(u => ({ id: u.userId, firstName: u.first_name, middleName: u.middle_name, lastName: u.last_name, identifier: u.identifier })) });
    } catch (error) {
        logger.error('Error getting user ID by name:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Route: Get user ID by email
router.get('/id/email', jwtProtect("medical"), async (req, res) => {
    try {
        const email = normalizeText(req.query.email);
        const scope = await authorizePatientSearch(req, res, req.query.branch);
        if (!scope) return;
        const { branch } = scope;

        const emailValidationError = validateSearchInput(email, 'email');
        if (emailValidationError) {
            return res.status(400).json({
                error: 'INVALID_EMAIL',
                message: emailValidationError,
            });
        }
        const users = await getUserIdViaEmail(email, scope);
        
        logger.info(`[STAFF_SEARCH] userId=${req.user.id} route=/id/email branch=${branch} emailLength=${email.length} results=${users.length}`);
        res.json({ users: users.map(u => ({ id: u.userId, email: u.email, firstName: u.first_name, middleName: u.middle_name, lastName: u.last_name, identifier: u.identifier })) });
    } catch (error) {
        logger.error('Error getting user ID by email:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Register notification routes
router.use('/', notificationsRouter);

module.exports = router;


