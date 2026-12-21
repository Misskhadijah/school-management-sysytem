const test = require("node:test");
const assert = require("node:assert/strict");
const {
  defaultPermissions,
  hasPermission,
  moduleAccess,
  sanitizePermissions,
} = require("./permissions");

test("Admin defaults cover school operations but not finance or system control", () => {
  const permissions = defaultPermissions("admin");
  assert.equal(permissions.students.create, true);
  assert.equal(permissions.teachers.update, true);
  assert.equal(permissions.results.view, true);
  assert.equal(permissions.fees, undefined);
  assert.equal(permissions.settings, undefined);
});

test("Assistant Admin defaults allow student updates and attendance, not deletion or finance", () => {
  const permissions = defaultPermissions("assistant_admin");
  assert.equal(permissions.students.view, true);
  assert.equal(permissions.students.create, true);
  assert.equal(permissions.students.update, true);
  assert.equal(permissions.students.delete, undefined);
  assert.equal(permissions.classes.view, true);
  assert.equal(permissions.attendance.create, true);
  assert.equal(permissions.fees, undefined);
  assert.equal(permissions.teachers, undefined);
});

test("permission assignment rejects unsupported modules and actions", () => {
  assert.throws(
    () => sanitizePermissions("admin", { settings: { view: true } }),
    /unsupported module/,
  );
  assert.throws(
    () => sanitizePermissions("assistant_admin", { students: { manage: true } }),
    /unsupported action/,
  );
});

test("a write permission implies view and subordinate roles cannot access admin functions", () => {
  const permissions = sanitizePermissions("assistant_admin", {
    students: { update: true },
  });
  assert.equal(permissions.students.view, true);
  assert.equal(hasPermission({ role: "admin", permissions }, "admin-management", "view"), false);
  assert.equal(hasPermission({ role: "assistant_admin", permissions }, "fees", "view"), false);
});

test("only the database-authorized Super Admin role is universally privileged", () => {
  assert.equal(hasPermission({ role: "super_admin" }, "settings", "update"), true);
  assert.equal(hasPermission({ role: "admin" }, "settings", "update"), false);
});

test("module middleware rejects restricted endpoints and permits an assigned action", () => {
  const permissions = defaultPermissions("assistant_admin");
  let nextCalled = false;
  let statusCode = 200;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json() {},
  };
  moduleAccess("fees")(
    { method: "GET", user: { role: "assistant_admin", permissions } },
    response,
    () => { nextCalled = true; },
  );
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 403);

  nextCalled = false;
  moduleAccess("students")(
    { method: "POST", user: { role: "assistant_admin", permissions } },
    response,
    () => { nextCalled = true; },
  );
  assert.equal(nextCalled, true);
});
