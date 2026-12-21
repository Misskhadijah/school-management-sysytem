const roleCapabilities = {
  admin: {
    dashboard: ["view"],
    students: ["view", "create", "update", "delete"],
    teachers: ["view", "create", "update", "delete"],
    classes: ["view", "create", "update", "delete"],
    subjects: ["view", "create", "update", "delete"],
    class_subjects: ["view", "create", "update", "delete"],
    academic_years: ["view", "create", "update", "delete"],
    academic_terms: ["view", "create", "update", "delete"],
    attendance: ["view", "create", "update", "delete"],
    exams: ["view", "create", "update", "delete"],
    results: ["view", "create", "update", "delete"],
    grading_scales: ["view", "create", "update", "delete"],
    reports: ["view"],
  },
  assistant_admin: {
    dashboard: ["view"],
    students: ["view", "create", "update"],
    classes: ["view"],
    subjects: ["view"],
    attendance: ["view", "create", "update", "delete"],
    reports: ["view"],
  },
};

function defaultPermissions(role) {
  const capabilities = roleCapabilities[role];
  if (!capabilities) return {};
  return Object.fromEntries(
    Object.entries(capabilities).map(([module, actions]) => [
      module,
      Object.fromEntries(actions.map((action) => [action, true])),
    ]),
  );
}

function sanitizePermissions(role, permissions) {
  const capabilities = roleCapabilities[role];
  if (!capabilities) throw new Error("Administrator role is not permitted.");
  if (permissions === undefined || permissions === null) {
    return defaultPermissions(role);
  }
  if (
    typeof permissions !== "object" ||
    Array.isArray(permissions) ||
    Object.keys(permissions).some((module) => !capabilities[module])
  ) {
    throw new Error("Permissions contain an unsupported module.");
  }

  const sanitized = {};
  for (const [module, actions] of Object.entries(capabilities)) {
    const requested = permissions[module] || {};
    if (
      typeof requested !== "object" ||
      Array.isArray(requested) ||
      Object.keys(requested).some((action) => !actions.includes(action)) ||
      Object.values(requested).some((value) => typeof value !== "boolean")
    ) {
      throw new Error("Permissions contain an unsupported action.");
    }
    const selected = Object.fromEntries(
      actions.map((action) => [action, requested[action] === true]),
    );
    if (actions.some((action) => action !== "view" && selected[action])) {
      selected.view = true;
    }
    sanitized[module] = selected;
  }
  return sanitized;
}

function storedPermissions(role, stored) {
  let value = stored;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  try {
    return sanitizePermissions(role, value);
  } catch {
    return {};
  }
}

function hasPermission(user, module, action) {
  if (user?.role === "super_admin") return true;
  if (user?.role !== "admin" && user?.role !== "assistant_admin") return false;
  return user.permissions?.[module]?.[action] === true;
}

function moduleAccess(module, actionForMethod = (method) => {
  if (method === "GET" || method === "HEAD") return "view";
  if (method === "POST") return "create";
  if (method === "PUT" || method === "PATCH") return "update";
  if (method === "DELETE") return "delete";
  return null;
}) {
  return (req, res, next) => {
    const action = actionForMethod(req.method);
    const resolvedModule =
      typeof module === "function" ? module(req) : module;
    if (
      action &&
      (req.user?.role === "super_admin" ||
        (req.user?.role !== "admin" &&
          req.user?.role !== "assistant_admin" &&
          action === "view") ||
        hasPermission(req.user, resolvedModule, action))
    ) {
      return next();
    }
    return res.status(403).json({ message: "You do not have permission to access this module." });
  };
}

module.exports = {
  defaultPermissions,
  hasPermission,
  moduleAccess,
  sanitizePermissions,
  storedPermissions,
};
