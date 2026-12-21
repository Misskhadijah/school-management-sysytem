const jwt = require("jsonwebtoken");
const pool = require("../db");
const { storedPermissions } = require("./permissions");

async function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Please log in first." });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!Number.isInteger(Number(payload.id))) {
      return res.status(401).json({ message: "Your session expired. Please log in again." });
    }
    const [[user]] = await pool.execute(
      "SELECT id, full_name, username, role, is_active, permissions, auth_version FROM users WHERE id = ? LIMIT 1",
      [payload.id],
    );
    if (!user || !user.is_active) {
      return res.status(401).json({ message: "This account is inactive. Please contact your administrator." });
    }
    if (Number(payload.auth_version || 0) !== Number(user.auth_version || 0)) {
      return res.status(401).json({ message: "Your session was revoked. Please log in again." });
    }
    req.user = {
      id: user.id,
      username: user.username,
      name: user.full_name,
      role: user.role,
      permissions: storedPermissions(user.role, user.permissions),
    };
    next();
  } catch (error) {
    if (error.name !== "JsonWebTokenError" && error.name !== "TokenExpiredError") {
      console.error("Authentication account lookup failed:", error.code || error.message);
      return res.status(503).json({ message: "Authentication is temporarily unavailable." });
    }
    return res
      .status(401)
      .json({ message: "Your session expired. Please log in again." });
  }
}

function adminOnly(req, res, next) {
  if (req.user?.role !== "super_admin") {
    return res
      .status(403)
      .json({ message: "Super Admin permission required." });
  }
  next();
}

module.exports = { authenticate, adminOnly };
