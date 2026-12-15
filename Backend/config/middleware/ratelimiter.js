const { rateLimitIP, getIPRateLimitTTL } = require("../redis.js");
const { detectRoleFromEmail } = require("../../utils/validator.js");

const { mapRoleToProfile, rateLimitMatrix } = require("../data/matrix.js");
const { detectPortalFromSubdomain } = require("../../utils/portal.js");


function ipRateLimiter(profileName="genericLimiter", route = profileName) {
  const profile = rateLimitMatrix[profileName];
  if (!profile) throw new Error(`Rate limit profile "${profileName}" does not exist.`);

  const { ipWindow, ipMax } = profile;

  return async function (req, res, next) {
    const ip = req.ip;

    const ipBlocked = await rateLimitIP(ip, route, ipMax, ipWindow);
    if (ipBlocked) {
      const ttl = await getIPRateLimitTTL(ip, route);
      res.setHeader("Retry-After", String(Math.max(1, ttl)));
      return res.status(429).json({
        error: "RATE_LIMITED",
        message: ttl > 0 ? `Too many requests. Please try again in ${ttl} seconds.` : 'Too many requests. Please try again now.',
        retryAfterSeconds: Math.max(1, ttl)
      });
    }

    next();
  };
}


function roleBasedIpRateLimiter(route = "r") {
  return function (req, res, next) {
    const email = req.body?.email;

    // If no email yet, skip — validation will handle it
    if (!email) return next();

    const role = detectRoleFromEmail(email);
    const profileName = mapRoleToProfile(role);

    // If role is not Student/Employee/Staff → skip limiter
    if (!profileName) return next();

    // Apply the correct IP limiter
    return ipRateLimiter(profileName, route)(req, res, next);
  };
}

function portalBasedIpRateLimiter(route = "auth") {
  return function (req, res, next) {
    const portal = detectPortalFromSubdomain(req).toLowerCase();

    const profileName = portal === "patient" ? "PatientAuthentication" : "staffAuthentication";

    // Apply the correct IP limiter
    return ipRateLimiter(profileName, portal + ":" + route)(req, res, next);
  };
}


module.exports = { ipRateLimiter, roleBasedIpRateLimiter, portalBasedIpRateLimiter };
