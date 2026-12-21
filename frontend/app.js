const API = (() => {
  const configured = document.querySelector(
    'meta[name="school-api-base"]',
  )?.content;
  if (configured) return configured.replace(/\/$/, "");
  if (location.protocol === "file:") return "http://localhost:3000/api";
  if (["5500", "5501", "5502", "5503"].includes(location.port))
    return `${location.protocol}//${location.hostname}:3000/api`;
  return "/api";
})();
const $ = (selector, root = document) => root.querySelector(selector);
function readStorage(name, key) {
  try {
    return window[name].getItem(key);
  } catch {
    return null;
  }
}
let token =
  readStorage("localStorage", "sms_token") ||
  readStorage("sessionStorage", "sms_token");
let currentUser = JSON.parse(
  readStorage("localStorage", "sms_user") ||
    readStorage("sessionStorage", "sms_user") ||
    "null",
);
let currentPage = "dashboard";
let currentFinanceTab = "fees";
let adminPermissionDefaults = {};
const financeModules = [
  "fees",
  "payments",
  "fee_structures",
  "invoices",
  "reports",
];
let editingId = null;
let lookupData = {};
let moduleRows = [];
let currentPageNumber = 1;
const pageSize = 8;

// Each module uses the existing API routes and database fields.
const moduleConfig = {
  students: {
    title: "Students",
    singular: "Student",
    description: "Keep student records and guardians up to date.",
    fields: [
      ["admission_no", "Admission number", "text", true],
      ["first_name", "First name", "text", true],
      ["last_name", "Last name", "text", true],
      ["gender", "Gender", "select", false, ["Male", "Female"]],
      ["date_of_birth", "Date of birth", "date"],
      ["phone", "Phone", "tel"],
      ["email", "Email", "email"],
      ["address", "Address", "text"],
      ["class_id", "Class", "lookup", false, "classes"],
      ["guardian_name", "Guardian name", "text"],
      ["guardian_phone", "Guardian phone", "tel"],
      ["photo_url", "Photo URL", "url"],
      [
        "status",
        "Status",
        "select",
        false,
        ["Active", "Inactive", "Graduated", "On Leave"],
      ],
    ],
    columns: [
      ["admission_no", "Admission no."],
      ["student_name", "Student"],
      ["class_name", "Class"],
      ["gender", "Gender"],
      ["phone", "Phone"],
      ["status", "Status"],
    ],
  },
  teachers: {
    title: "Teachers",
    singular: "Teacher",
    description: "Manage teaching staff and contact details.",
    fields: [
      ["employee_no", "Employee number", "text", true],
      ["first_name", "First name", "text", true],
      ["last_name", "Last name", "text", true],
      ["gender", "Gender", "select", false, ["Male", "Female"]],
      ["phone", "Phone", "tel"],
      ["email", "Email", "email"],
      ["address", "Address", "text"],
      ["hire_date", "Hire date", "date"],
      ["specialization", "Department / specialization", "text"],
      ["department", "Department", "text"],
      ["photo_url", "Photo URL", "url"],
      ["status", "Status", "select", false, ["Active", "Inactive"]],
    ],
    columns: [
      ["employee_no", "Employee no."],
      ["teacher_name", "Teacher"],
      ["specialization", "Department"],
      ["gender", "Gender"],
      ["phone", "Phone"],
      ["status", "Status"],
    ],
  },
  classes: {
    title: "Classes",
    singular: "Class",
    description: "Organize grade levels, sections, rooms and class teachers.",
    fields: [
      ["name", "Class name", "text", true],
      ["level", "Level / grade", "text", true],
      ["section", "Section", "text"],
      ["room", "Room", "text"],
      ["class_teacher_id", "Class teacher", "lookup", false, "teachers"],
      ["academic_year", "Academic year", "text"],
    ],
    columns: [
      ["name", "Class"],
      ["level", "Level"],
      ["section", "Section"],
      ["room", "Room"],
      ["teacher_name", "Class teacher"],
      ["academic_year", "Academic year"],
    ],
  },
  subjects: {
    title: "Subjects",
    singular: "Subject",
    description: "Maintain the subjects taught at your school.",
    fields: [
      ["name", "Subject name", "text", true],
      ["code", "Subject code", "text", true],
      ["description", "Description", "textarea"],
    ],
    columns: [
      ["name", "Subject"],
      ["code", "Code"],
      ["description", "Description"],
    ],
  },
  attendance: {
    title: "Attendance",
    singular: "Attendance record",
    description: "Record daily attendance for students.",
    fields: [
      ["student_id", "Student", "lookup", true, "students"],
      ["class_id", "Class", "lookup", false, "classes"],
      ["subject_id", "Subject", "lookup", false, "subjects"],
      ["attendance_date", "Date", "date", true],
      [
        "status",
        "Attendance status",
        "select",
        true,
        ["Present", "Absent", "Late", "Excused"],
      ],
      ["remarks", "Remarks", "text"],
    ],
    columns: [
      ["student_name", "Student"],
      ["admission_no", "Admission no."],
      ["class_name", "Class"],
      ["status", "Attendance status"],
      ["remarks", "Notes"],
      ["saved_status", "Record"],
    ],
  },
  exams: {
    title: "Exams",
    singular: "Exam",
    description: "Schedule exams and set maximum marks.",
    fields: [
      ["name", "Exam name", "text", true],
      ["subject_id", "Subject", "lookup", true, "subjects"],
      ["class_id", "Class", "lookup", true, "classes"],
      ["exam_date", "Exam date", "date", true],
      ["total_marks", "Total marks", "number", true],
      ["term", "Term", "text"],
      ["academic_year_id", "Academic year", "lookup", false, "academic_years"],
      ["term_id", "Academic term", "lookup", false, "academic_terms"],
    ],
    columns: [
      ["name", "Exam"],
      ["subject_name", "Subject"],
      ["class_name", "Class"],
      ["exam_date", "Date"],
      ["total_marks", "Total marks"],
      ["term", "Term"],
    ],
  },
  results: {
    title: "Results",
    singular: "Result",
    description: "Record student marks for scheduled exams.",
    fields: [
      ["exam_id", "Exam", "lookup", true, "exams"],
      ["student_id", "Student", "lookup", true, "students"],
      ["marks_obtained", "Marks obtained", "number", true],
      ["remarks", "Remarks", "text"],
    ],
    columns: [
      ["exam_name", "Exam"],
      ["student_name", "Student"],
      ["marks_obtained", "Marks"],
      ["score_percent", "Score (%)"],
      ["grade", "Grade"],
      ["pass_status", "Pass / fail"],
      ["position", "Position"],
      ["remarks", "Remarks"],
    ],
  },
  fees: {
    title: "Fee records",
    singular: "Fee record",
    description: "Manage student charges, balances and due dates.",
    fields: [
      ["student_id", "Student", "lookup", true, "students"],
      ["fee_type", "Fee type", "text", true],
      ["amount", "Fee amount", "number", true],
      ["due_date", "Due date", "date"],
      ["description", "Description", "text"],
    ],
    columns: [
      ["student_name", "Student"],
      ["class_name", "Class"],
      ["fee_type", "Fee type"],
      ["amount", "Fee amount"],
      ["paid_amount", "Paid"],
      ["balance", "Balance"],
      ["due_date", "Due date"],
      ["status", "Status"],
    ],
  },
  payments: {
    title: "Payments",
    singular: "Payment",
    description: "Record payments against existing fee records.",
    fields: [
      ["fee_id", "Fee record", "lookup", true, "fees"],
      ["student_id", "Student", "lookup", true, "students"],
      ["amount_paid", "Amount paid", "number", true],
      ["payment_date", "Payment date", "date", true],
      [
        "payment_method",
        "Payment method",
        "select",
        false,
        ["Cash", "Bank", "Mobile Money", "Other"],
      ],
      ["reference_no", "Reference number", "text"],
      ["notes", "Notes", "text"],
    ],
    columns: [
      ["student_name", "Student"],
      ["receipt_no", "Receipt"],
      ["fee_id", "Fee ID"],
      ["amount_paid", "Amount paid"],
      ["payment_date", "Date"],
      ["payment_method", "Method"],
      ["reference_no", "Reference"],
    ],
  },
  class_subjects: {
    title: "Class subject assignments",
    singular: "Class subject assignment",
    description: "Assign subjects and teachers to a class and term.",
    fields: [
      ["class_id", "Class", "lookup", true, "classes"],
      ["subject_id", "Subject", "lookup", true, "subjects"],
      ["teacher_id", "Teacher", "lookup", false, "teachers"],
      ["academic_year_id", "Academic year", "lookup", false, "academic_years"],
      ["term_id", "Term", "lookup", false, "academic_terms"],
    ],
    columns: [
      ["class_name", "Class"],
      ["subject_name", "Subject"],
      ["teacher_name", "Teacher"],
      ["academic_year_name", "Year"],
      ["term_name", "Term"],
    ],
  },
  academic_years: {
    title: "Academic years",
    singular: "Academic year",
    description: "Manage school academic years.",
    fields: [
      ["name", "Year name", "text", true],
      ["start_date", "Start date", "date", true],
      ["end_date", "End date", "date", true],
      ["status", "Status", "select", false, ["Planned", "Current", "Closed"]],
    ],
    columns: [
      ["name", "Academic year"],
      ["start_date", "Starts"],
      ["end_date", "Ends"],
      ["status", "Status"],
    ],
  },
  academic_terms: {
    title: "Academic terms",
    singular: "Academic term",
    description: "Manage terms within academic years.",
    fields: [
      ["academic_year_id", "Academic year", "lookup", true, "academic_years"],
      ["name", "Term name", "text", true],
      ["start_date", "Start date", "date", true],
      ["end_date", "End date", "date", true],
      ["status", "Status", "select", false, ["Planned", "Current", "Closed"]],
    ],
    columns: [
      ["academic_year_name", "Year"],
      ["name", "Term"],
      ["start_date", "Starts"],
      ["end_date", "Ends"],
      ["status", "Status"],
    ],
  },
  fee_structures: {
    title: "Fee structures",
    singular: "Fee structure",
    description:
      "Set fees by class, year and term, then apply to enrolled students.",
    fields: [
      ["class_id", "Class", "lookup", true, "classes"],
      ["academic_year_id", "Academic year", "lookup", true, "academic_years"],
      ["term_id", "Term", "lookup", true, "academic_terms"],
      ["fee_type", "Fee type", "text", true],
      ["amount", "Amount", "number", true],
      ["due_date", "Due date", "date"],
      ["description", "Description", "text"],
      ["status", "Status", "select", false, ["Active", "Inactive"]],
    ],
    columns: [
      ["class_name", "Class"],
      ["fee_type", "Fee type"],
      ["amount", "Amount"],
      ["academic_year_name", "Year"],
      ["term_name", "Term"],
      ["status", "Status"],
    ],
  },
  invoices: {
    title: "Invoices",
    singular: "Invoice",
    description: "View invoices generated from student fee records.",
    fields: [],
    columns: [
      ["invoice_no", "Invoice"],
      ["student_name", "Student"],
      ["fee_type", "Fee type"],
      ["amount", "Amount"],
      ["issue_date", "Issued"],
      ["due_date", "Due"],
      ["fee_status", "Status"],
    ],
  },
  grading_scales: {
    title: "Grading scales",
    singular: "Grading scale",
    description:
      "Set grade bands and passing grades used on student report cards.",
    fields: [
      ["grade", "Grade", "text", true],
      ["minimum_percent", "Minimum percent", "number", true],
      ["maximum_percent", "Maximum percent", "number", true],
      ["remark", "Remark", "text"],
      ["is_passing", "Passing grade", "boolean"],
    ],
    columns: [
      ["grade", "Grade"],
      ["minimum_percent", "From (%)"],
      ["maximum_percent", "To (%)"],
      ["remark", "Remark"],
      ["is_passing", "Passing grade"],
    ],
  },
};

async function api(path, options = {}) {
  if (location.protocol === "file:") {
    throw new Error(
      "The page was opened as a local file. Start the backend with npm.cmd start, then open http://localhost:3000.",
    );
  }
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${API}${path}`, { ...options, headers });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        `Cannot reach the school API at ${API}. Start the backend with npm.cmd start and open http://localhost:3000. If it is running, check the server terminal and .env database settings.`,
      );
    }
    throw error;
  }
  const data = await response
    .json()
    .catch(() => ({ message: "Unexpected server response." }));
  if (response.status === 401 && !path.includes("/auth/login")) logout(false);
  if (!response.ok) throw new Error(data.message || "Request failed.");
  return data;
}
function money(value) {
  return `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}
function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
function initials(first, last) {
  return (
    `${String(first || "").charAt(0)}${String(last || "").charAt(0)}`.toUpperCase() ||
    "?"
  );
}
function showToast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}
function showLogin() {
  $("#loginView").classList.remove("hidden");
  $("#appView").classList.add("hidden");
}
function roleTitle(role) {
  return ({
    super_admin: "Super Admin",
    admin: "Admin",
    assistant_admin: "Assistant Admin",
    teacher: "Teacher",
    accountant: "Accountant",
  })[role] || "Administrator";
}
function canPage(page) {
  const role = currentUser?.role;
  if (page === "admin-management") return role === "super_admin";
  if (role === "super_admin" || (role !== "admin" && role !== "assistant_admin")) {
    return true;
  }
  const permissions = currentUser?.permissions || {};
  const allowed = (module) => permissions[module]?.view === true;
  if (page === "profile") return true;
  if (page === "dashboard") return allowed("dashboard");
  if (page === "classes") return allowed("classes") || allowed("subjects");
  if (page === "exams") return allowed("exams") || allowed("results");
  if (page === "admin-management" || page === "settings" || page === "fees") {
    return false;
  }
  return allowed(page);
}
function canModuleRead(module) {
  const role = currentUser?.role;
  if (role === "super_admin" || (role !== "admin" && role !== "assistant_admin")) {
    return true;
  }
  return currentUser?.permissions?.[module]?.view === true;
}
function canModuleAction(module, action) {
  if (currentUser?.role === "super_admin") return true;
  if (currentUser?.role !== "admin" && currentUser?.role !== "assistant_admin") {
    return false;
  }
  return currentUser?.permissions?.[module]?.[action] === true;
}
function showApp() {
  $("#loginView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  const name = currentUser?.name || "Administrator",
    role = roleTitle(currentUser?.role || "admin");
  $("#userName").textContent = name;
  $("#userRole").textContent = role;
  $("#topUserName").textContent = name;
  $("#topUserRole").textContent = role;
  $("#userAvatar").textContent = initials(name, " ");
  $("#topAvatar").textContent = initials(name, " ");
  $("#todayDate").textContent = new Date().toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  document.querySelectorAll("#navigation [data-page]").forEach((button) => {
    button.classList.toggle("hidden", !canPage(button.dataset.page));
  });
  navigate("dashboard");
}
function logout(showMessage = true) {
  token = null;
  currentUser = null;
  localStorage.removeItem("sms_token");
  localStorage.removeItem("sms_user");
  sessionStorage.removeItem("sms_token");
  sessionStorage.removeItem("sms_user");
  showLogin();
  if (showMessage) $("#loginMessage").textContent = "You have signed out.";
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#loginMessage").textContent = "Signing in…";
  try {
    const result = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: $("#username").value.trim(),
        password: $("#password").value,
      }),
    });
    token = result.token;
    currentUser = result.user;
    const storage = $("#rememberMe").checked ? localStorage : sessionStorage;
    localStorage.removeItem("sms_token");
    localStorage.removeItem("sms_user");
    sessionStorage.removeItem("sms_token");
    sessionStorage.removeItem("sms_user");
    storage.setItem("sms_token", token);
    storage.setItem("sms_user", JSON.stringify(currentUser));
    $("#password").value = "";
    $("#loginMessage").textContent = "";
    await refreshLookups();
    showApp();
  } catch (error) {
    $("#loginMessage").textContent = error.message;
  }
});
$("#logoutBtn").addEventListener("click", () => logout());
$("#profileShortcut").addEventListener("click", () => navigate("profile"));
$("#passwordToggle").addEventListener("click", () => {
  const input = $("#password"),
    visible = input.type === "password";
  input.type = visible ? "text" : "password";
  $("#passwordToggle").textContent = visible ? "Hide" : "Show";
  $("#passwordToggle").setAttribute(
    "aria-label",
    visible ? "Hide password" : "Show password",
  );
});
$("#loginYear").textContent = new Date().getFullYear();
$("#globalSearch").addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = $("#globalSearchInput").value.trim();
  if (query) await searchAllRecords(query);
});
$("#globalSearchInput").addEventListener("input", () => {
  if (!$("#globalSearchInput").value.trim())
    $("#globalSearchResults").classList.add("hidden");
});
$("#notificationsToggle").addEventListener("click", () =>
  $("#notificationsPanel").classList.toggle("hidden"),
);
document.addEventListener("click", (event) => {
  if (!event.target.closest(".notification-wrap"))
    $("#notificationsPanel").classList.add("hidden");
});
$("#menuToggle").addEventListener("click", () =>
  $("#sidebar").classList.toggle("open"),
);
$("#sidebarScrim").addEventListener("click", () =>
  $("#sidebar").classList.remove("open"),
);
$("#navigation").addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (button) {
    navigate(button.dataset.page);
    $("#sidebar").classList.remove("open");
  }
});

async function navigate(page) {
  if (!canPage(page)) {
    showToast("Your account does not have access to that section.");
    return;
  }
  currentPage = page;
  currentPageNumber = 1;
  document
    .querySelectorAll(".nav-link")
    .forEach((button) =>
      button.classList.toggle("active", button.dataset.page === page),
    );
  const labels = {
    dashboard: "Dashboard",
    students: "Students",
    teachers: "Teachers",
    classes: "Classes & Subjects",
    attendance: "Attendance",
    exams: "Exams & Results",
    fees: "Fees & Payments",
    reports: "Reports",
    "admin-management": "Admin Management",
    settings: "Settings",
    profile: "Profile",
  };
  const pageHeading = $("#pageHeading");
  if (pageHeading) pageHeading.textContent = labels[page] || "Dashboard";
  if (page === "dashboard") return renderDashboard();
  if (page === "reports") return renderReports();
  if (page === "admin-management") return renderAdminManagement();
  if (page === "settings") return renderSettings();
  if (page === "profile") return renderProfile();
  const module = {
    students: "students",
    teachers: "teachers",
    classes: "classes",
    attendance: "attendance",
    exams: "exams",
    fees: "fees",
  }[page];
  if (module) return renderModule(module);
}
function pageIntro(eyebrow, title, description, action = "") {
  return `<div class="page-intro"><div><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="#" data-nav-page="dashboard">Dashboard</a><span aria-hidden="true">›</span><span aria-current="page">${escapeHtml(title)}</span></nav><p class="eyebrow">${eyebrow}</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${action}</div>`;
}
document.addEventListener("click", (event) => {
  const link = event.target.closest("[data-nav-page]");
  if (link) {
    event.preventDefault();
    navigate(link.dataset.navPage);
  }
});
async function searchAllRecords(query) {
  const panel = $("#globalSearchResults");
  panel.classList.remove("hidden");
  panel.innerHTML = `<div class="search-result-message">Searching school records…</div>`;
  const modules = [
    "students",
    "teachers",
    "classes",
    "subjects",
    "attendance",
    "exams",
    "results",
    "fees",
    "payments",
  ].filter((module) => {
    if (currentUser?.role !== "admin" && currentUser?.role !== "assistant_admin") return true;
    if (module === "fees" || module === "payments") return false;
    return canModuleRead(module);
  });
  try {
    const groups = await Promise.all(
      modules.map(async (module) => ({
        module,
        rows: await api(`/${module}?search=${encodeURIComponent(query)}`),
      })),
    );
    const results = groups
      .flatMap((group) =>
        group.rows.map((row) => ({ module: group.module, row })),
      )
      .slice(0, 10);
    if (!results.length) {
      panel.innerHTML = `<div class="search-result-message">No matching records found.</div>`;
      return;
    }
    panel.innerHTML = results
      .map(({ module, row }) => {
        const name =
          module === "students" || module === "teachers"
            ? `${row.first_name || ""} ${row.last_name || ""}`.trim()
            : module === "attendance"
              ? row.student_name
              : module === "results"
                ? `${row.student_name || "Student"} · ${row.exam_name || "Result"}`
                : module === "fees"
                  ? `${row.student_name || "Student"} · ${row.fee_type}`
                  : module === "payments"
                    ? `${row.student_name || "Student"} · ${money(row.amount_paid)}`
                    : module === "exams"
                      ? row.name
                      : row.name || row.code;
        const sub =
          module === "students"
            ? row.admission_no
            : module === "teachers"
              ? row.employee_no
              : moduleConfig[module].title;
        return `<button class="global-search-result" type="button" data-result-module="${module}" data-result-id="${row.id}">${avatar(row.first_name, row.last_name, module === "teachers" ? "violet" : "blue")}<span><strong>${escapeHtml(name || "School record")}</strong><small>${escapeHtml(sub || moduleConfig[module].title)}</small></span><em class="search-result-type">${escapeHtml(moduleConfig[module].title)}</em></button>`;
      })
      .join("");
    panel.querySelectorAll("[data-result-module]").forEach((button) =>
      button.addEventListener("click", async () => {
        const module = button.dataset.resultModule;
        const page =
          { subjects: "classes", results: "exams", payments: "fees" }[module] ||
          module;
        panel.classList.add("hidden");
        await navigate(page);
        if (["subjects", "results", "payments"].includes(module))
          await renderTabbedModule(
            module,
            module === "subjects"
              ? ["classes", "subjects"]
              : module === "results"
                ? ["exams", "results"]
                : financeModules,
          );
        const search = $("#searchBox");
        if (search) {
          search.value = query;
          search.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }),
    );
  } catch (error) {
    panel.innerHTML = `<div class="search-result-message">${escapeHtml(error.message)}</div>`;
  }
}
function metricCard(label, value, note, icon, tone = "blue", trend = "") {
  const symbols = {
    "♙": "students",
    "♧": "teachers",
    "▦": "classes",
    "✓": "check",
    "◉": "wallet",
    $: "dollar",
    "×": "close",
    "◷": "calendar",
    "＋": "plus",
    "▤": "book",
    "◌": "check",
    "↻": "chart",
    "!": "bell",
  };
  const symbol = symbols[icon];
  const graphic = symbol
    ? `<svg class="icon" aria-hidden="true"><use href="#i-${symbol}" /></svg>`
    : escapeHtml(icon);
  return `<article class="metric-card tone-${tone}"><div class="metric-top"><span>${label}</span><span class="metric-icon ${tone}">${graphic}</span></div><strong class="metric-value">${value}</strong><span class="metric-note">${note}</span>${trend ? `<span class="metric-trend">${trend}</span>` : ""}</article>`;
}
function emptyRow(cols, message = "No records yet") {
  return `<tr><td colspan="${cols}" class="empty-state"><span class="empty-icon">⌕</span><strong>${message}</strong><small>Records added to the system will appear here.</small></td></tr>`;
}
function avatar(first, last, color = "blue", photoUrl = "") {
  const safeUrl = String(photoUrl || "").trim();
  return `<span class="person-avatar ${color} ${safeUrl ? "has-photo" : ""}">${safeUrl ? `<img src="${escapeHtml(safeUrl)}" alt="" loading="lazy" onerror="this.hidden=true">` : ""}<span>${escapeHtml(initials(first, last))}</span></span>`;
}
function statusPill(value) {
  const cls = String(value || "unknown")
    .toLowerCase()
    .replaceAll(" ", "-");
  return `<span class="pill ${cls}"><i></i>${escapeHtml(value || "Unknown")}</span>`;
}
function formatCell(col, value, row = null) {
  if (col === "score_percent" && row) {
    const percent = Number(row.total_marks)
      ? Math.round((Number(row.marks_obtained) / Number(row.total_marks)) * 100)
      : null;
    return percent === null
      ? `<span class="cell-muted">—</span>`
      : `<span class="score-value">${percent}%</span>`;
  }
  if (col === "is_passing") return statusPill(Number(value) ? "Pass" : "Fail");
  if (col === "pass_status")
    return value
      ? statusPill(value)
      : `<span class="cell-muted">Set grading scale</span>`;
  if (
    [
      "amount",
      "paid_amount",
      "balance",
      "amount_paid",
      "total_marks",
      "marks_obtained",
    ].includes(col)
  )
    return value === null || value === undefined
      ? `<span class="cell-muted">—</span>`
      : money(value);
  if (value === null || value === undefined || value === "")
    return `<span class="cell-muted">—</span>`;
  if (col === "status") return statusPill(value);
  return escapeHtml(String(value));
}
function monthTotals(rows, dateKey, amountKey, count = 6) {
  const months = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    months.push({
      key,
      label: d.toLocaleDateString(undefined, { month: "short" }),
      value: 0,
    });
  }
  rows.forEach((row) => {
    const date = String(row[dateKey] || "").slice(0, 7);
    const slot = months.find((m) => m.key === date);
    if (slot) slot.value += Number(row[amountKey] || 0);
  });
  return months;
}
function barChart(items, format = "number") {
  const max = Math.max(1, ...items.map((x) => x.value));
  return `<div class="bar-chart">${items.map((item) => `<div class="bar-item"><div class="bar-track"><span class="bar-fill" style="height:${Math.max(3, (item.value / max) * 100)}%" title="${escapeHtml(format === "money" ? money(item.value) : item.value)}"></span></div><span class="bar-label">${escapeHtml(item.label)}</span></div>`).join("")}</div>`;
}
function areaChart(items) {
  const width = 420,
    height = 120,
    pad = 8,
    max = Math.max(1, ...items.map((item) => item.value));
  const points = items.map(
    (item, index) =>
      `${pad + (index * (width - 2 * pad)) / Math.max(items.length - 1, 1)},${height - pad - (item.value / max) * (height - 2 * pad)}`,
  );
  const line = points.join(" "),
    first = points[0]?.split(",")[0] || pad,
    last = points.at(-1)?.split(",")[0] || width - pad;
  return `<div class="area-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Fees collected by month"><defs><linearGradient id="paymentGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#21a34a" stop-opacity=".25"/><stop offset="100%" stop-color="#21a34a" stop-opacity=".02"/></linearGradient></defs><path class="area-grid" d="M0 30H${width}M0 65H${width}M0 100H${width}"/><polygon class="area-fill" points="${first},${height} ${line} ${last},${height}"/><polyline class="area-line" points="${line}"/>${points
    .map((point) => {
      const [x, y] = point.split(",");
      return `<circle cx="${x}" cy="${y}" r="3" fill="#fff" stroke="#1677f2" stroke-width="2"/>`;
    })
    .join(
      "",
    )}</svg></div><div class="area-labels">${items.map((item) => `<span>${escapeHtml(item.label)}</span>`).join("")}</div>`;
}
function setNotifications(items) {
  const badge = $("#notificationCount"),
    panel = $("#notificationItems");
  badge.textContent = items.length > 9 ? "9+" : String(items.length);
  badge.classList.toggle("hidden", items.length === 0);
  $("#notificationCaption").textContent = items.length
    ? `${items.length} recent updates`
    : "All caught up";
  panel.innerHTML = items.length
    ? items
        .slice(0, 6)
        .map(
          (item) =>
            `<div class="notification-item"><i></i><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.detail)}</span></div></div>`,
        )
        .join("")
    : emptyContent("No recent notifications");
}

async function renderDashboard() {
  const content = $("#pageContent");
  content.innerHTML = `<div class="loading-card">Loading your school overview…</div>`;
  try {
    const isSuperAdmin = currentUser?.role === "super_admin";
    const canViewFinance =
      isSuperAdmin || !["admin", "assistant_admin"].includes(currentUser?.role);
    const [stats, students, teachers, classes, fees, payments, attendance] =
      await Promise.all([
        api("/dashboard"),
        canModuleRead("students") ? api("/students") : [],
        canModuleRead("teachers") ? api("/teachers") : [],
        canModuleRead("classes") ? api("/classes") : [],
        canViewFinance ? api("/fees") : [],
        canViewFinance ? api("/payments") : [],
        canModuleRead("attendance") ? api("/attendance") : [],
      ]);
    const paid = Number(stats.feesCollected || 0),
      totalFees = fees.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const pending = Number(stats.unpaidFees || 0),
      activeStudents = students.filter((row) => row.status === "Active").length,
      activeTeachers = teachers.filter((row) => row.status === "Active").length;
    const feePercent = totalFees ? Math.round((paid / totalFees) * 100) : 0,
      studentPercent = students.length
        ? Math.round((activeStudents / students.length) * 100)
        : 0,
      teacherPercent = teachers.length
        ? Math.round((activeTeachers / teachers.length) * 100)
        : 0,
      classAssignedPercent = classes.length
        ? Math.round(
            (classes.filter((row) => row.class_teacher_id).length /
              classes.length) *
              100,
          )
        : 0;
    const monthly = monthTotals(payments, "payment_date", "amount_paid");
    const activities = [
      ...payments
        .slice(0, 4)
        .map((row) => ({
          type: "Payment recorded",
          title: `${row.student_name || "Student"} · ${money(row.amount_paid)}`,
          date: row.payment_date,
        })),
      ...students
        .slice(0, 4)
        .map((row) => ({
          type: "Student registered",
          title: `${row.first_name} ${row.last_name}`,
          date: row.created_at,
        })),
    ]
      .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
      .slice(0, 5);
    const notifs = [
      ...payments
        .slice(0, 2)
        .map((row) => ({
          title: "Payment recorded",
          detail: `${row.student_name || "Student"} · ${money(row.amount_paid)}`,
        })),
      ...students
        .slice(0, 2)
        .map((row) => ({
          title: "New student",
          detail: `${row.first_name} ${row.last_name}`,
        })),
    ];
    if (pending > 0)
      notifs.unshift({
        title: "Outstanding fees",
        detail: `${money(pending)} in unpaid fee value`,
      });
    setNotifications(notifs);
    const icon = (name) => `<svg class="icon"><use href="#i-${name}" /></svg>`;
    const welcomeName =
      currentUser?.role === "super_admin"
        ? "Super Admin"
        : (currentUser?.name || "Admin").split(" ")[0];
    const enrollment = classes
      .map((item) => ({
        label: item.name,
        value: students.filter(
          (student) => Number(student.class_id) === Number(item.id),
        ).length,
      }))
      .slice(0, 8);
    const attendanceToday = stats.attendanceToday || {
      Present: 0,
      Absent: 0,
      Late: 0,
      Excused: 0,
    };
    const markedToday = Object.values(attendanceToday).reduce(
      (sum, value) => sum + Number(value || 0),
      0,
    );
    const presentPercent = markedToday
      ? Math.round((Number(attendanceToday.Present || 0) / markedToday) * 100)
      : 0;
    const metricCards = [
      canModuleRead("students")
        ? metricCard("Total students", stats.students, "Active students", "♙", "blue", `${studentPercent}% active`)
        : "",
      canModuleRead("teachers")
        ? metricCard("Total teachers", stats.teachers, "Active teaching staff", "♧", "violet", `${teacherPercent}% active`)
        : "",
      canModuleRead("classes")
        ? metricCard("Total classes", stats.classes, "Class groups", "▦", "teal", `${classAssignedPercent}% assigned`)
        : "",
      canViewFinance
        ? metricCard("Fees collected", money(paid), `${money(pending)} outstanding fee value`, "◉", "orange", `${feePercent}% of fee value`)
        : "",
    ].join("");
    const enrollmentPanel = canModuleRead("students") && canModuleRead("classes")
      ? `<article class="panel chart-panel"><div class="panel-head"><div><h2>Student enrollment</h2><p>Students currently registered in each class</p></div><button class="text-button" data-go="students">View students →</button></div>${enrollment.length ? barChart(enrollment) : emptyContent("Add classes and students to see enrollment")}</article>`
      : "";
    const financePanel = canViewFinance
      ? `<article class="panel chart-panel"><div class="panel-head"><div><h2>Fees collection overview</h2><p>Payments received in the last six months</p></div><button class="text-button" data-go="fees">View finance →</button></div>${payments.length ? areaChart(monthly) : emptyContent("No payment records yet")}<div class="chart-summary"><span>Total collected</span><strong>${money(paid)}</strong></div></article>`
      : "";
    const quickActions = [
      canModuleAction("students", "create") ? `<button data-action="add-student"><i>+</i><span>Add student</span><b>→</b></button>` : "",
      canModuleAction("teachers", "create") ? `<button data-action="add-teacher"><i>♧</i><span>Add teacher</span><b>→</b></button>` : "",
      canModuleAction("classes", "create") ? `<button data-action="add-class"><i>▦</i><span>Add class</span><b>→</b></button>` : "",
      canViewFinance ? `<button data-action="add-payment"><i>◉</i><span>Record payment</span><b>→</b></button>` : "",
    ].join("");
    const attendancePanel = canModuleRead("attendance")
      ? `<article class="panel chart-panel attendance-overview-panel"><div class="panel-head"><div><h2>Attendance overview</h2><p>Today's saved attendance records</p></div><button class="text-button" data-go="attendance">Take attendance →</button></div>${markedToday ? `<div class="donut-layout"><div class="donut-chart" style="--score:${presentPercent}%"><div class="donut-center"><strong>${presentPercent}%</strong><span>Present</span></div></div><div class="chart-legend-list"><span class="legend-line"><i></i>Present<strong>${attendanceToday.Present || 0}</strong></span><span class="legend-line"><i></i>Absent<strong>${attendanceToday.Absent || 0}</strong></span><span class="legend-line"><i></i>Late<strong>${attendanceToday.Late || 0}</strong></span></div></div>` : emptyContent("No attendance records today")}</article>`
      : "";
    const upcomingPanel = canModuleRead("exams")
      ? `<article class="panel upcoming-panel"><div class="panel-head"><div><h2>Upcoming exams</h2><p>Next scheduled examinations</p></div><button class="text-button" data-go="exams">View exams →</button></div><div class="upcoming-list">${stats.upcomingExams?.length ? stats.upcomingExams.map((exam) => `<div class="upcoming-item"><span class="exam-date-badge"><strong>${escapeHtml(new Date(exam.exam_date).getDate())}</strong><small>${escapeHtml(new Date(exam.exam_date).toLocaleDateString(undefined, { month: "short" }))}</small></span><span><strong>${escapeHtml(exam.name)}</strong><small>${escapeHtml(exam.class_name)} · ${escapeHtml(exam.subject_name)}</small></span></div>`).join("") : emptyContent("No upcoming exams scheduled")}</div></article>`
      : "";
    content.innerHTML = `<section class="dashboard-hero"><div class="hero-copy"><p class="eyebrow">HANTI-WADAAG PRIMARY AND SECONDARY SCHOOL</p><h1>Welcome back, ${escapeHtml(welcomeName)}!</h1><p>Here is what is happening at your school today. Manage the records available to your account.</p></div><div class="hero-aside"><span>${new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span><strong>${Number(stats.presentToday || 0)} present today</strong></div></section>
      <div class="metrics-grid">${metricCards}</div>
      <div class="dashboard-grid">${enrollmentPanel}${financePanel}
      <article class="panel activity-panel"><div class="panel-head"><div><h2>Recent activities</h2><p>Latest changes from your records</p></div><span class="small-tag">LIVE DATA</span></div><div class="activity-list">${activities.length ? activities.map((item, index) => `<div class="activity-item"><span class="activity-rail"><i class="activity-dot dot-${index % 4}"></i></span><div class="activity-copy"><strong>${escapeHtml(item.type)}</strong><span>${escapeHtml(item.title)}</span></div><time>${escapeHtml(formatDate(item.date))}</time></div>`).join("") : emptyContent("No recent activity yet")}</div></article>
      <article class="panel student-panel"><div class="panel-head"><div><h2>Recently added students</h2><p>Latest student registrations</p></div><button class="text-button" data-go="students">View all →</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Admission no.</th><th>Class</th><th>Gender</th><th>Status</th></tr></thead><tbody>${
        students.length
          ? students
              .slice(0, 5)
              .map(
                (student) =>
                  `<tr><td><div class="person-cell">${avatar(student.first_name, student.last_name, "blue", student.photo_url)}<strong>${escapeHtml(student.first_name)} ${escapeHtml(student.last_name)}</strong></div></td><td>${escapeHtml(student.admission_no)}</td><td>${escapeHtml(student.class_name || "Unassigned")}</td><td>${formatCell("gender", student.gender)}</td><td>${statusPill(student.status)}</td></tr>`,
              )
              .join("")
          : emptyRow(5, "No students registered yet")
      }</tbody></table></div></article>
      <article class="panel calendar-panel"><div class="panel-head"><div><h2>School calendar</h2><p>${new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p></div><span class="calendar-month">${new Date().toLocaleDateString(undefined, { month: "short" })}</span></div><div class="calendar-day-head">${["S", "M", "T", "W", "T", "F", "S"].map((day) => `<span>${day}</span>`).join("")}</div><div class="calendar-days">${calendarDays()}</div><div class="calendar-note"><span class="calendar-dot"></span> Attendance records today <strong>${stats.presentToday || 0}</strong></div></article>
      <article class="panel quick-panel"><div class="panel-head"><div><h2>Quick actions</h2><p>Common administration tasks</p></div></div><div class="quick-actions">${quickActions}</div></article>
      ${attendancePanel}${upcomingPanel}</div>`;
    if (!canModuleRead("students")) content.querySelector(".student-panel")?.remove();
    content
      .querySelectorAll("[data-go]")
      .forEach((b) =>
        b.addEventListener("click", () => navigate(b.dataset.go)),
      );
    content.querySelectorAll("[data-action]").forEach((b) =>
      b.addEventListener("click", async () => {
        const kind = b.dataset.action;
        const map = {
          "add-student": "students",
          "add-teacher": "teachers",
          "add-class": "classes",
          "add-attendance": "attendance",
          "add-exam": "exams",
        };
        if (kind === "add-payment") {
          await navigate("fees");
          await renderTabbedModule("payments", financeModules);
          openModal("payments");
          return;
        }
        await navigate(map[kind]);
        openModal(map[kind]);
      }),
    );
  } catch (error) {
    content.innerHTML = `${pageIntro("OVERVIEW", "School dashboard", "Your live school overview.")}<div class="notice error">${escapeHtml(error.message)}<button class="btn secondary" id="retryDashboard">Try again</button></div>`;
    $("#retryDashboard")?.addEventListener("click", renderDashboard);
  }
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
function emptyContent(message) {
  return `<div class="empty-chart"><span class="empty-icon">◌</span><strong>${message}</strong><small>When records are added, the chart will appear here.</small></div>`;
}
function calendarDays() {
  const now = new Date(),
    first = new Date(now.getFullYear(), now.getMonth(), 1).getDay(),
    total = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let out = "";
  for (let i = 0; i < first; i++) out += '<span class="calendar-blank"></span>';
  for (let d = 1; d <= total; d++)
    out += `<span class="${d === now.getDate() ? "today" : ""}">${d}</span>`;
  return out;
}

async function renderModule(module) {
  if (module === "classes") {
    const modules = [
      "classes",
      "subjects",
      "class_subjects",
      "academic_years",
      "academic_terms",
    ].filter(canModuleRead);
    return renderTabbedModule(modules[0], modules);
  }
  if (module === "exams") {
    const modules = ["exams", "results", "grading_scales"].filter(canModuleRead);
    return renderTabbedModule(modules[0], modules);
  }
  if (module === "fees")
    return renderTabbedModule(currentFinanceTab, financeModules);
  const content = $("#pageContent");
  content.innerHTML = `<div id="moduleSlot"></div>`;
  await renderModuleTable(module, $("#moduleSlot"));
}
async function renderTabbedModule(page, modules) {
  const chosen = modules.includes(page)
    ? page
    : page === "classes"
      ? "classes"
      : page === "exams"
        ? "exams"
        : "fees";
  if (modules.includes("fee_structures")) currentFinanceTab = chosen;
  const tabs = modules
    .map(
      (m) =>
        `<button class="module-tab ${m === chosen ? "active" : ""}" data-module="${m}">${m === "fee_structures" ? "Fee structure" : m === "reports" ? "Reports" : moduleConfig[m].title}</button>`,
    )
    .join("");
  const content = $("#pageContent");
  content.innerHTML = `<div class="module-tabs">${tabs}</div><div id="moduleSlot"></div>`;
  content
    .querySelectorAll("[data-module]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        b.dataset.module === "reports"
          ? navigate("reports")
          : renderTabbedModule(b.dataset.module, modules),
      ),
    );
  await renderModuleTable(chosen, $("#moduleSlot"));
}
async function renderModuleTable(module, slot) {
  const config = moduleConfig[module];
  const title = config.title,
    isPeople = module === "teachers",
    isClasses = module === "classes";
  const action = `${module === "results" ? `<button class="btn secondary" id="printResults">Print result sheet</button>` : ""}${module === "fee_structures" && canModuleAction(module, "create") ? `<button class="btn secondary" id="applyFeeStructure">Apply to class</button>` : ""}${!config.readOnly && module !== "attendance" && canModuleAction(module, "create") ? `<button class="btn primary" id="addRecordBtn">+ ${module === "payments" ? "Record payment" : "Add " + config.singular.toLowerCase()}</button>` : ""}`;
  const financeFilters =
    module === "fees"
      ? `<select id="financeClassFilter" class="filter-control"><option value="">All classes</option></select><select id="feeStatusFilter" class="filter-control"><option value="">All fee statuses</option><option>Unpaid</option><option>Partially Paid</option><option>Paid</option><option>Overdue</option></select>`
      : module === "payments"
        ? `<select id="financeClassFilter" class="filter-control"><option value="">All classes</option></select><select id="paymentMethodFilter" class="filter-control"><option value="">All methods</option><option>Cash</option><option>Bank</option><option>Mobile Money</option><option>Other</option></select><input id="paymentMonthFilter" class="filter-control" type="month" aria-label="Filter payments by month">`
        : "";
  const hasActions = !config.readOnly && module !== "attendance";
  const tableColumns =
    module === "attendance"
      ? [
          ["student_name", "Student"],
          ["admission_no", "Admission no."],
          ["class_name", "Class"],
          ["status", "Attendance status"],
          ["remarks", "Notes"],
          ["saved_status", "Record"],
        ]
      : config.columns;
  slot.innerHTML = `${pageIntro(module === "fees" || module === "payments" ? "FINANCE" : "ACADEMICS", title, config.description, action)}<div class="metrics-grid compact-grid" id="moduleSummary"></div>${module === "attendance" ? attendanceControls() : ""}${module === "fees" ? `<div class="settings-notice">Fee records are student charges. Manage reusable charges in the Fee structure tab.</div>` : ""}<section class="panel data-panel"><div class="panel-head"><div><h2>${module === "payments" ? "Payment records" : module === "results" ? "Student marks and results" : `${title} directory`}</h2><p id="recordCount">Loading records…</p></div><div class="filters"><label class="search-control"><svg class="icon"><use href="#i-search" /></svg><input id="searchBox" type="search" placeholder="Search ${title.toLowerCase()}…"></label>${module === "students" ? `<select id="classFilter" class="filter-control"><option value="">All classes</option></select><select id="genderFilter" class="filter-control"><option value="">All genders</option><option>Male</option><option>Female</option></select><select id="studentStatusFilter" class="filter-control"><option value="">All statuses</option><option>Active</option><option>Inactive</option><option>On Leave</option><option>Graduated</option></select>` : ""}${financeFilters}${module === "teachers" ? `<select id="teacherGenderFilter" class="filter-control"><option value="">All genders</option><option>Male</option><option>Female</option></select><select id="departmentFilter" class="filter-control"><option value="">All departments</option></select><select id="teacherStatusFilter" class="filter-control"><option value="">All statuses</option><option>Active</option><option>Inactive</option></select>` : ""}</div></div>${isPeople ? `<div class="teacher-grid" id="teacherGrid"></div>` : isClasses ? `<div class="class-grid" id="classGrid"></div>` : `<div class="table-wrap"><table><thead><tr>${tableColumns.map((c) => `<th>${c[1]}</th>`).join("")}${hasActions ? "<th>Actions</th>" : ""}</tr></thead><tbody id="moduleRows">${emptyRow(tableColumns.length + (hasActions ? 1 : 0), "Loading records…")}</tbody></table></div>`}<div class="pagination" id="pagination"></div></section>`;
  $("#addRecordBtn", slot)?.addEventListener("click", () => openModal(module));
  $("#applyFeeStructure", slot)?.addEventListener("click", async () => {
    const id = prompt(
      "Enter the fee structure ID to apply to its active students:",
    );
    if (!id) return;
    try {
      const result = await api(
        `/fee-structures/${encodeURIComponent(id)}/apply`,
        { method: "POST" },
      );
      showToast(result.message);
      await loadRows(module, slot);
    } catch (error) {
      showToast(error.message);
    }
  });
  $("#printResults", slot)?.addEventListener("click", () => window.print());
  $("#searchBox", slot).addEventListener("input", () => {
    currentPageNumber = 1;
    if (module !== "attendance") loadRows(module, slot);
  });
  [
    "#classFilter",
    "#genderFilter",
    "#studentStatusFilter",
    "#teacherGenderFilter",
    "#teacherStatusFilter",
    "#departmentFilter",
    "#financeClassFilter",
    "#feeStatusFilter",
    "#paymentMethodFilter",
    "#paymentMonthFilter",
  ].forEach((sel) =>
    $(sel, slot)?.addEventListener("change", () => {
      currentPageNumber = 1;
      loadRows(module, slot);
    }),
  );
  await loadRows(module, slot);
}
async function loadRows(module, root = document) {
  const config = moduleConfig[module];
  try {
    const rows = await api(
      `/${module}?search=${encodeURIComponent($("#searchBox", root)?.value || "")}`,
    );
    moduleRows = rows;
    const assignments =
      module === "teachers" ? await api("/class_subjects") : [];
    let dashboardStats = null;
    if (module === "students") {
      try {
        dashboardStats = await api("/dashboard");
      } catch {
        dashboardStats = {};
      }
    }
    if (module === "students") {
      const filter = $("#classFilter", root);
      if (filter && filter.options.length === 1)
        filter.innerHTML += (lookupData.classes || [])
          .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
          .join("");
      const classId = filter?.value,
        gender = $("#genderFilter", root)?.value,
        status = $("#studentStatusFilter", root)?.value;
      moduleRows = rows.filter(
        (r) =>
          (!classId || String(r.class_id) === classId) &&
          (!gender || r.gender === gender) &&
          (!status || r.status === status),
      );
    }
    if (module === "teachers") {
      const departmentFilter = $("#departmentFilter", root);
      const departments = [
        ...new Set(
          rows.map((r) => r.department || r.specialization).filter(Boolean),
        ),
      ].sort();
      if (departmentFilter && departmentFilter.options.length === 1)
        departmentFilter.innerHTML += departments
          .map((value) => `<option>${escapeHtml(value)}</option>`)
          .join("");
      const gender = $("#teacherGenderFilter", root)?.value,
        department = departmentFilter?.value,
        status = $("#teacherStatusFilter", root)?.value;
      moduleRows = rows.filter(
        (row) =>
          (!gender || row.gender === gender) &&
          (!department ||
            (row.department || row.specialization) === department) &&
          (!status || row.status === status),
      );
    }
    if (module === "fees" || module === "payments") {
      const classFilter = $("#financeClassFilter", root);
      if (classFilter && classFilter.options.length === 1)
        classFilter.innerHTML += (lookupData.classes || [])
          .map(
            (c) =>
              `<option value="${c.id}">${escapeHtml(c.name)}${c.section ? ` — ${escapeHtml(c.section)}` : ""}</option>`,
          )
          .join("");
      const classId = classFilter?.value || "",
        feeStatus = $("#feeStatusFilter", root)?.value || "",
        method = $("#paymentMethodFilter", root)?.value || "",
        month = $("#paymentMonthFilter", root)?.value || "";
      moduleRows = rows.filter(
        (row) =>
          (!classId || String(row.class_id) === classId) &&
          (!feeStatus || row.status === feeStatus) &&
          (!method || row.payment_method === method) &&
          (!month || String(row.payment_date || "").slice(0, 7) === month),
      );
    }
    if (module === "teachers")
      renderTeacherCards(moduleRows, root, assignments);
    else if (module === "classes") renderClassCards(moduleRows, root);
    else renderTable(module, moduleRows, root);
    renderSummary(module, rows, root, dashboardStats);
    if (module === "attendance") wireAttendance(rows, root);
  } catch (error) {
    const body = $("#moduleRows", root);
    if (body)
      body.innerHTML = emptyRow(
        config.columns.length +
          (config.readOnly || module === "attendance" ? 0 : 1),
        error.message,
      );
  }
}
function renderTable(module, rows, root) {
  const config = moduleConfig[module],
    body = $("#moduleRows", root);
  if (!body) return;
  const total = rows.length,
    pages = Math.max(1, Math.ceil(total / pageSize)),
    from = (currentPageNumber - 1) * pageSize,
    view = rows.slice(from, from + pageSize);
  $("#recordCount", root).textContent =
    `${total} record${total === 1 ? "" : "s"} found`;
  body.innerHTML = view.length
    ? view
        .map(
          (row) =>
            `<tr>${config.columns.map(([key]) => `<td>${key === "student_name" ? `<div class="person-cell">${avatar(row.first_name, row.last_name, "blue", row.photo_url)}<strong>${escapeHtml(`${row.first_name || ""} ${row.last_name || ""}`.trim())}</strong></div>` : key === "teacher_name" ? `<div class="person-cell">${avatar(row.first_name, row.last_name, "violet", row.photo_url)}<strong>${escapeHtml(`${row.first_name || ""} ${row.last_name || ""}`.trim())}</strong></div>` : formatCell(key, row[key], row)}</td>`).join("")}${config.readOnly ? "" : `<td><div class="actions"><button class="action-btn" data-view="${row.id}" aria-label="View record">View</button>${canModuleAction(module, "update") ? `<button class="action-btn" data-edit="${row.id}" aria-label="Edit record">Edit</button>` : ""}${module === "fees" ? `<button class="action-btn" data-invoice="${row.id}" aria-label="Print invoice">Invoice</button>` : ""}${module === "students" && canModuleRead("reports") ? `<button class="action-btn" data-report-card="${row.id}">Report card</button>` : ""}${canModuleAction(module, "delete") ? `<button class="action-btn delete" data-delete="${row.id}" aria-label="Delete record">Delete</button>` : ""}</div></td>`}</tr>`,
        )
        .join("")
    : emptyRow(
        config.columns.length + (config.readOnly ? 0 : 1),
        rows.length ? "No records on this page" : "No matching records",
      );
  body.querySelectorAll("[data-edit]").forEach((b) =>
    b.addEventListener("click", () =>
      openModal(
        module,
        rows.find((r) => r.id === Number(b.dataset.edit)),
      ),
    ),
  );
  body.querySelectorAll("[data-view]").forEach((b) =>
    b.addEventListener("click", () =>
      viewRecord(
        module,
        rows.find((r) => r.id === Number(b.dataset.view)),
      ),
    ),
  );
  body
    .querySelectorAll("[data-delete]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        deleteRecord(module, b.dataset.delete, root),
      ),
    );
  body
    .querySelectorAll("[data-invoice]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        printFeeInvoice(
          rows.find((row) => row.id === Number(button.dataset.invoice)),
        ),
      ),
    );
  body
    .querySelectorAll("[data-report-card]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        printStudentReportCard(button.dataset.reportCard),
      ),
    );
  const pager = $("#pagination", root);
  if (pager)
    pager.innerHTML = `<span>Showing ${total ? from + 1 : 0}–${Math.min(from + pageSize, total)} of ${total}</span><div><button class="page-btn" ${currentPageNumber <= 1 ? "disabled" : ""} data-page-step="-1">‹ Previous</button><span class="page-count">Page ${currentPageNumber} of ${pages}</span><button class="page-btn" ${currentPageNumber >= pages ? "disabled" : ""} data-page-step="1">Next ›</button></div>`;
  pager?.querySelectorAll("[data-page-step]").forEach((b) =>
    b.addEventListener("click", () => {
      currentPageNumber += Number(b.dataset.pageStep);
      renderTable(module, rows, root);
    }),
  );
}
function renderCardPagination(rows, root, redraw) {
  const pager = $("#pagination", root),
    pages = Math.max(1, Math.ceil(rows.length / pageSize));
  if (!pager) return;
  pager.innerHTML = `<span>Showing ${rows.length ? (currentPageNumber - 1) * pageSize + 1 : 0}–${Math.min(currentPageNumber * pageSize, rows.length)} of ${rows.length}</span><div><button class="page-btn" ${currentPageNumber <= 1 ? "disabled" : ""} data-card-page="-1">‹ Previous</button><span class="page-count">Page ${currentPageNumber} of ${pages}</span><button class="page-btn" ${currentPageNumber >= pages ? "disabled" : ""} data-card-page="1">Next ›</button></div>`;
  pager.querySelectorAll("[data-card-page]").forEach((button) =>
    button.addEventListener("click", () => {
      currentPageNumber += Number(button.dataset.cardPage);
      redraw();
    }),
  );
}
function renderTeacherCards(rows, root, assignments = []) {
  const grid = $("#teacherGrid", root);
  if (!grid) return;
  $("#recordCount", root).textContent =
    `${rows.length} teacher${rows.length === 1 ? "" : "s"} found`;
  const view = rows.slice(
    (currentPageNumber - 1) * pageSize,
    currentPageNumber * pageSize,
  );
  grid.innerHTML = view.length
    ? view
        .map((t) => {
          const assigned = assignments.filter(
            (item) => Number(item.teacher_id) === Number(t.id),
          );
          const subjects = [
            ...new Set(
              assigned.map((item) => item.subject_name).filter(Boolean),
            ),
          ];
          const classes = [
            ...new Set(assigned.map((item) => item.class_name).filter(Boolean)),
          ];
          return `<article class="teacher-card"><div class="teacher-card-top">${avatar(t.first_name, t.last_name, "violet", t.photo_url)}<span class="card-menu">${statusPill(t.status)}</span></div><h3>${escapeHtml(t.first_name)} ${escapeHtml(t.last_name)}</h3><p>${escapeHtml(t.department || t.specialization || "Teaching staff")}</p><div class="teacher-meta"><span>◉ ${escapeHtml(subjects.join(", ") || t.specialization || "No subjects assigned")}</span><span>▦ ${escapeHtml(classes.join(", ") || "No classes assigned")}</span><span>☎ ${escapeHtml(t.phone || "No phone recorded")}</span><span>✉ ${escapeHtml(t.email || "No email recorded")}</span></div><div class="teacher-actions"><button class="action-btn" data-view="${t.id}">View</button>${canModuleAction("teachers", "update") ? `<button class="action-btn" data-edit="${t.id}">Edit</button>` : ""}${canModuleAction("teachers", "delete") ? `<button class="action-btn delete" data-delete="${t.id}">Delete</button>` : ""}</div></article>`;
        })
        .join("")
    : emptyContent("No teachers found");
  renderCardPagination(rows, root, () =>
    renderTeacherCards(rows, root, assignments),
  );
  grid.querySelectorAll("[data-edit]").forEach((b) =>
    b.addEventListener("click", () =>
      openModal(
        "teachers",
        rows.find((r) => r.id === Number(b.dataset.edit)),
      ),
    ),
  );
  grid.querySelectorAll("[data-view]").forEach((b) =>
    b.addEventListener("click", () =>
      viewRecord(
        "teachers",
        rows.find((r) => r.id === Number(b.dataset.view)),
      ),
    ),
  );
  grid
    .querySelectorAll("[data-delete]")
    .forEach((b) =>
      b.addEventListener("click", () =>
        deleteRecord("teachers", b.dataset.delete, root),
      ),
    );
}
function renderClassCards(rows, root) {
  const grid = $("#classGrid", root);
  if (!grid) return;
  $("#recordCount", root).textContent =
    `${rows.length} class${rows.length === 1 ? "" : "es"} found`;
  const view = rows.slice(
    (currentPageNumber - 1) * pageSize,
    currentPageNumber * pageSize,
  );
  grid.innerHTML = view.length
    ? view
        .map((record) => {
          const count = (lookupData.students || []).filter(
            (student) => String(student.class_id) === String(record.id),
          ).length;
          return `<article class="class-card"><div class="class-card-top"><span class="metric-icon teal">▦</span><span class="small-tag">${escapeHtml(record.academic_year || "School class")}</span></div><h3>${escapeHtml(record.name)}</h3><p>${escapeHtml(record.level)}${record.section ? ` · Section ${escapeHtml(record.section)}` : ""}${record.room ? ` · Room ${escapeHtml(record.room)}` : ""}</p><div class="class-stats"><span>Class teacher <strong>${escapeHtml(record.teacher_name || "Not assigned")}</strong></span><span>Students <strong>${count}</strong></span></div><div class="teacher-actions"><button class="action-btn" data-view="${record.id}">View</button>${canModuleAction("classes", "update") ? `<button class="action-btn" data-edit="${record.id}">Edit</button>` : ""}${canModuleAction("classes", "delete") ? `<button class="action-btn delete" data-delete="${record.id}">Delete</button>` : ""}</div></article>`;
        })
        .join("")
    : emptyContent("No classes found");
  renderCardPagination(rows, root, () => renderClassCards(rows, root));
  grid.querySelectorAll("[data-edit]").forEach((button) =>
    button.addEventListener("click", () =>
      openModal(
        "classes",
        rows.find((row) => row.id === Number(button.dataset.edit)),
      ),
    ),
  );
  grid.querySelectorAll("[data-view]").forEach((button) =>
    button.addEventListener("click", () =>
      viewRecord(
        "classes",
        rows.find((row) => row.id === Number(button.dataset.view)),
      ),
    ),
  );
  grid
    .querySelectorAll("[data-delete]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        deleteRecord("classes", button.dataset.delete, root),
      ),
    );
}
function renderSummary(module, rows, root, stats = null) {
  const el = $("#moduleSummary", root);
  if (!el) return;
  let cards = [];
  if (module === "students") {
    cards = [
      ["Total students", rows.length, "All student records", "♙", "blue"],
      [
        "Active",
        rows.filter((r) => r.status === "Active").length,
        "Currently enrolled",
        "✓",
        "teal",
      ],
      [
        "Inactive",
        rows.filter((r) => r.status === "Inactive").length,
        "Not currently active",
        "◌",
        "orange",
      ],
      [
        "New this term",
        Number(stats?.newStudentsThisTerm || 0),
        "Based on current term dates",
        "＋",
        "violet",
      ],
    ];
  } else if (module === "teachers") {
    cards = [
      ["Total teachers", rows.length, "All staff records", "♧", "blue"],
      [
        "Active",
        rows.filter((r) => r.status === "Active").length,
        "Currently active",
        "✓",
        "teal",
      ],
      [
        "Inactive",
        rows.filter((r) => r.status === "Inactive").length,
        "Not currently active",
        "◌",
        "orange",
      ],
      [
        "Departments",
        new Set(
          rows.map((r) => r.department || r.specialization).filter(Boolean),
        ).size,
        "Staff departments",
        "▦",
        "violet",
      ],
      [
        "Male",
        rows.filter((r) => r.gender === "Male").length,
        "Recorded profiles",
        "♙",
        "blue",
      ],
      [
        "Female",
        rows.filter((r) => r.gender === "Female").length,
        "Recorded profiles",
        "♙",
        "orange",
      ],
    ];
  } else if (module === "attendance") {
    const counts = { Present: 0, Absent: 0, Late: 0 };
    rows.forEach((r) => {
      if (counts[r.status] !== undefined) counts[r.status]++;
    });
    cards = [
      ["Present", counts.Present, "Attendance records", "✓", "teal"],
      ["Absent", counts.Absent, "Attendance records", "×", "orange"],
      ["Late", counts.Late, "Attendance records", "◷", "violet"],
    ];
  } else if (module === "fees") {
    cards = [
      [
        "Total fees",
        money(rows.reduce((sum, row) => sum + Number(row.amount || 0), 0)),
        "Total charges",
        "$",
        "blue",
      ],
      [
        "Paid",
        money(rows.reduce((sum, row) => sum + Number(row.paid_amount || 0), 0)),
        "Payments allocated",
        "✓",
        "teal",
      ],
      [
        "Pending",
        money(
          rows.reduce(
            (sum, row) => sum + Number(row.balance ?? row.amount ?? 0),
            0,
          ),
        ),
        "Outstanding balance",
        "↻",
        "orange",
      ],
      [
        "Overdue",
        money(
          rows
            .filter(
              (r) =>
                Number(r.balance ?? r.amount) > 0 &&
                r.due_date &&
                String(r.due_date).slice(0, 10) <
                  new Date().toISOString().slice(0, 10),
            )
            .reduce(
              (sum, row) => sum + Number(row.balance ?? row.amount ?? 0),
              0,
            ),
        ),
        "Outstanding past-due balance",
        "!",
        "violet",
      ],
    ];
  } else if (module === "payments") {
    cards = [
      ["Payments", rows.length, "Recorded transactions", "◉", "blue"],
      [
        "Total collected",
        money(rows.reduce((s, r) => s + Number(r.amount_paid || 0), 0)),
        "Sum of payment records",
        "✓",
        "teal",
      ],
    ];
  } else if (module === "results") {
    cards = [["Results entered", rows.length, "Recorded marks", "▤", "blue"]];
  } else if (module === "classes") {
    cards = [["Total classes", rows.length, "Class groups", "▦", "blue"]];
  } else if (module === "subjects") {
    cards = [["Subjects", rows.length, "School subjects", "▤", "blue"]];
  } else if (module === "exams") {
    cards = [["Exams scheduled", rows.length, "Exam records", "▤", "blue"]];
  }
  if (module === "attendance") {
    const selectedDate = $("#attendanceDate", root)?.value,
      classId = $("#attendanceClass", root)?.value,
      subjectId = $("#attendanceSubject", root)?.value || "";
    const dayRows = rows.filter(
      (row) =>
        (!selectedDate ||
          String(row.attendance_date).slice(0, 10) === selectedDate) &&
        (!classId || String(row.class_id) === classId) &&
        String(row.subject_id || "") === subjectId,
    );
    const roster = (lookupData.students || []).filter(
      (student) => !classId || String(student.class_id) === classId,
    ).length;
    cards = [
      [
        "Present",
        dayRows.filter((row) => row.status === "Present").length,
        "Selected date",
        "✓",
        "teal",
      ],
      [
        "Absent",
        dayRows.filter((row) => row.status === "Absent").length,
        "Selected date",
        "×",
        "orange",
      ],
      [
        "Late",
        dayRows.filter((row) => row.status === "Late").length,
        "Selected date",
        "◷",
        "violet",
      ],
      ["Total students", roster, "Selected class", "♙", "blue"],
    ];
  }
  el.innerHTML = cards
    .map((c) => metricCard(c[0], c[1], c[2], c[3], c[4]))
    .join("");
}
function wireAttendance(rows, root) {
  const date = $("#attendanceDate", root);
  const classSelect = $("#attendanceClass", root);
  const drawRows = () => {
    const selectedDate = date.value;
    const classId = classSelect.value;
    const subjectId = $("#attendanceSubject", root)?.value || "";
    const search = $("#searchBox", root)?.value.trim().toLowerCase() || "";
    const students = (lookupData.students || []).filter(
      (student) =>
        (!classId || String(student.class_id) === classId) &&
        (!search ||
          `${student.first_name} ${student.last_name} ${student.admission_no}`
            .toLowerCase()
            .includes(search)),
    );
    const existing = rows.filter(
      (record) =>
        String(record.attendance_date).slice(0, 10) === selectedDate &&
        (!classId || String(record.class_id) === classId) &&
        String(record.subject_id || "") === subjectId,
    );
    const body = $("#moduleRows", root);
    body.innerHTML = students.length
      ? students
          .map((student) => {
            const saved = existing.find(
              (record) => Number(record.student_id) === Number(student.id),
            );
            const options = ["Present", "Absent", "Late", "Excused"]
              .map(
                (status) =>
                  `<option ${saved?.status === status ? "selected" : ""}>${status}</option>`,
              )
              .join("");
            const className =
              (lookupData.classes || []).find(
                (item) => item.id === student.class_id,
              )?.name || "—";
            const canEdit = saved
              ? canModuleAction("attendance", "update")
              : canModuleAction("attendance", "create");
            return `<tr data-student="${student.id}" data-existing="${saved?.id || ""}"><td><div class="person-cell">${avatar(student.first_name, student.last_name, "blue", student.photo_url)}<strong>${escapeHtml(student.first_name)} ${escapeHtml(student.last_name)}</strong></div></td><td>${escapeHtml(student.admission_no || "—")}</td><td>${escapeHtml(className)}</td><td><select class="attendance-status" ${canEdit ? "" : "disabled"}>${options}</select></td><td><input class="attendance-remarks" value="${escapeHtml(saved?.remarks || "")}" placeholder="Add note" ${canEdit ? "" : "disabled"}></td><td>${saved ? statusPill("Saved") : statusPill("New")}</td></tr>`;
          })
          .join("")
      : emptyRow(6, "No students found for this class");
    renderSummary("attendance", rows, root);
  };
  date.addEventListener("change", drawRows);
  classSelect.addEventListener("change", drawRows);
  $("#attendanceSubject", root)?.addEventListener("change", drawRows);
  $("#searchBox", root)?.addEventListener("input", drawRows);
  drawRows();
  $("#bulkPresent", root)?.addEventListener("click", () =>
    root.querySelectorAll(".attendance-status:not(:disabled)").forEach((select) => {
      select.value = "Present";
    }),
  );
  $("#bulkAbsent", root)?.addEventListener("click", () =>
    root.querySelectorAll(".attendance-status:not(:disabled)").forEach((select) => {
      select.value = "Absent";
    }),
  );
  $("#saveAttendance", root)?.addEventListener("click", async () => {
    const button = $("#saveAttendance", root);
    const records = [
      ...$("#moduleRows", root).querySelectorAll("tr[data-student]"),
    ];
    button.disabled = true;
    try {
      for (const row of records) {
        if (
          (row.dataset.existing && !canModuleAction("attendance", "update")) ||
          (!row.dataset.existing && !canModuleAction("attendance", "create"))
        ) {
          continue;
        }
        const payload = {
          student_id: Number(row.dataset.student),
          class_id: classSelect.value || null,
          subject_id: $("#attendanceSubject", root)?.value || null,
          attendance_date: date.value,
          status: $(".attendance-status", row).value,
          remarks: $(".attendance-remarks", row).value,
        };
        if (row.dataset.existing)
          await api(`/attendance/${row.dataset.existing}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          });
        else
          await api("/attendance", {
            method: "POST",
            body: JSON.stringify(payload),
          });
      }
      showToast(`Attendance saved for ${records.length} students.`);
      const refreshedRows = await api("/attendance");
      rows.splice(0, rows.length, ...refreshedRows);
      drawRows();
    } catch (error) {
      showToast(error.message);
    } finally {
      button.disabled = false;
    }
  });
}
function attendanceControls(
  canWrite =
    canModuleAction("attendance", "create") ||
    canModuleAction("attendance", "update"),
) {
  const toolbar = canWrite
    ? `<div class="toolbar"><button class="btn secondary" id="bulkPresent">Mark visible present</button><button class="btn secondary" id="bulkAbsent">Mark visible absent</button><button class="btn primary" id="saveAttendance">Save attendance</button></div>`
    : "";
  return `<section class="panel attendance-controls"><label>Attendance date<input id="attendanceDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></label><label>Class<select id="attendanceClass"><option value="">All classes</option>${(lookupData.classes || []).map((c) => `<option value="${c.id}">${escapeHtml(c.name)}${c.section ? ` — ${escapeHtml(c.section)}` : ""}</option>`).join("")}</select></label><label>Subject / session<select id="attendanceSubject"><option value="">General attendance</option>${(lookupData.subjects || []).map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("")}</select><small>You can record separate attendance for each subject on the same day.</small></label></section>${toolbar}`;
}
function openModal(module, record = null) {
  editingId = record?.id || null;
  const config = moduleConfig[module];
  $("#modalTitle").textContent =
    `${record ? "Edit" : "Add"} ${config.singular}`;
  $("#formMessage").textContent = "";
  $("#formFields").innerHTML = config.fields
    .map(([name, label, type, required, options]) => {
      const value = record?.[name] ?? "";
      if (type === "lookup") {
        const rows = lookupData[options] || [];
        const nameOf = (o) =>
          options === "students"
            ? `${o.admission_no} ? ${o.first_name} ${o.last_name}`
            : options === "teachers"
              ? `${o.first_name} ${o.last_name}`
              : options === "fees"
                ? `${o.id} ? ${o.fee_type}`
                : o.name;
        return `<div class="field"><label for="field_${name}">${label}${required ? " *" : ""}</label><select id="field_${name}" ${required ? "required" : ""}><option value="">Select ${label.toLowerCase()}</option>${rows.map((o) => `<option value="${o.id}" ${String(value) === String(o.id) ? "selected" : ""}>${escapeHtml(nameOf(o))}</option>`).join("")}</select></div>`;
      }
      let control;
      if (type === "select")
        control = `<select id="field_${name}" ${required ? "required" : ""}><option value="">Select ${label.toLowerCase()}</option>${options.map((v) => `<option ${String(value) === v ? "selected" : ""}>${v}</option>`).join("")}</select>`;
      else if (type === "boolean")
        control = `<select id="field_${name}" required><option value="1" ${Number(value) ? "selected" : ""}>Passing grade</option><option value="0" ${value !== "" && !Number(value) ? "selected" : ""}>Not passing</option></select>`;
      else if (type === "textarea")
        control = `<textarea id="field_${name}" rows="3">${escapeHtml(value)}</textarea>`;
      else
        control = `<input id="field_${name}" type="${type}" value="${escapeHtml(value)}" ${required ? "required" : ""} ${type === "number" ? 'min="0" step="0.01"' : ""}>`;
      return `<div class="field ${type === "textarea" ? "full-width" : ""}"><label for="field_${name}">${label}${required ? " *" : ""}</label>${control}</div>`;
    })
    .join("");
  if (module === "payments") {
    const feeSelect = $("#field_fee_id"),
      studentSelect = $("#field_student_id");
    feeSelect?.addEventListener("change", () => {
      const selectedFee = (lookupData.fees || []).find(
        (fee) => String(fee.id) === feeSelect.value,
      );
      if (studentSelect)
        studentSelect.value = selectedFee ? String(selectedFee.student_id) : "";
    });
  }
  $("#modal").classList.remove("hidden");
}
function closeModal() {
  $("#modal").classList.add("hidden");
  editingId = null;
}
function viewRecord(module, row) {
  const config = moduleConfig[module];
  const entries = config.fields
    .map(
      ([key, label]) =>
        `<div class="detail-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(row[key] ?? row[key.replace("_id", "_name")] ?? "—")}</strong></div>`,
    )
    .join("");
  $("#modalTitle").textContent = `${config.singular} details`;
  $("#formFields").innerHTML = entries;
  $("#recordForm").querySelector(".modal-actions").classList.add("hidden");
  $("#formMessage").textContent = "";
  $("#modal").classList.remove("hidden");
}
async function printFeeInvoice(fee) {
  if (!fee) return;
  try {
    const saved = await api(`/fees/${fee.id}/invoice`, { method: "POST" });
    const invoice = window.open("", "_blank", "width=800,height=900");
    if (!invoice) {
      showToast("Allow pop-ups to print this invoice.");
      return;
    }
    const school = "Hanti-Wadaag Primary and Secondary School";
    invoice.document.write(
      `<!doctype html><html><head><title>${escapeHtml(saved.invoice_no)}</title><style>body{font:15px Arial,sans-serif;color:#172b4d;margin:48px}.head{display:flex;justify-content:space-between;border-bottom:2px solid #1677f2;padding-bottom:18px}.muted{color:#718096}.total{margin-top:35px;padding:18px;background:#f4f7fc;font-size:20px;font-weight:bold}.line{padding:12px 0;border-bottom:1px solid #e7ecf3}</style></head><body><div class="head"><div><h1>${school}</h1><p class="muted">Fee invoice</p></div><div><strong>Invoice ${escapeHtml(saved.invoice_no)}</strong><p>Issued ${escapeHtml(formatDate(saved.issue_date))}</p></div></div><div class="line"><strong>Student</strong><p>${escapeHtml(fee.student_name || "Student")}</p></div><div class="line"><strong>Fee type</strong><p>${escapeHtml(fee.fee_type || "School fee")}</p></div><div class="line"><strong>Status</strong><p>${escapeHtml(fee.status || "Unpaid")}</p></div><div class="total">Fee amount: ${escapeHtml(money(fee.amount))}</div><script>window.onload=()=>window.print()</script></body></html>`,
    );
    invoice.document.close();
  } catch (error) {
    showToast(error.message);
  }
}
async function printStudentReportCard(studentId) {
  try {
    const data = await api(`/report-cards/${studentId}`);
    const win = window.open("", "_blank", "width=900,height=900");
    if (!win) {
      showToast("Allow pop-ups to print the report card.");
      return;
    }
    const s = data.student;
    win.document.write(
      `<!doctype html><html><head><title>Student report card</title><style>body{font:15px Arial,sans-serif;color:#172b4d;margin:40px}h1{color:#071b3a}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{text-align:left;padding:11px;border-bottom:1px solid #dfe6f0}.header{border-bottom:2px solid #1677f2;padding-bottom:15px}.meta{display:flex;gap:36px;color:#475569}</style></head><body><div class="header"><h1>HANTI-WADAAG PRIMARY AND SECONDARY SCHOOL</h1><h2>Student report card</h2></div><div class="meta"><span>Student: <b>${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}</b></span><span>Admission: <b>${escapeHtml(s.admission_no)}</b></span><span>Class: <b>${escapeHtml(s.class_name || "Unassigned")}</b></span></div><table><thead><tr><th>Examination</th><th>Subject</th><th>Date</th><th>Marks</th><th>Percent</th><th>Grade</th><th>Pass / fail</th><th>Position</th></tr></thead><tbody>${data.results.length ? data.results.map((r) => `<tr><td>${escapeHtml(r.exam_name)}</td><td>${escapeHtml(r.subject_name)}</td><td>${escapeHtml(formatDate(r.exam_date))}</td><td>${escapeHtml(r.marks_obtained)} / ${escapeHtml(r.total_marks)}</td><td>${r.percentage === null ? "—" : `${escapeHtml(r.percentage)}%`}</td><td>${escapeHtml(r.grade || "Not configured")}</td><td>${escapeHtml(r.pass_status || "Not configured")}</td><td>${escapeHtml(r.position)}</td></tr>`).join("") : `<tr><td colspan="8">No examination results recorded.</td></tr>`}</tbody></table><script>window.onload=()=>window.print()</script></body></html>`,
    );
    win.document.close();
  } catch (error) {
    showToast(error.message);
  }
}
$("#modalClose").addEventListener("click", () => {
  closeModal();
  $("#recordForm .modal-actions").classList.remove("hidden");
});
$("#cancelBtn").addEventListener("click", () => {
  closeModal();
  $("#recordForm .modal-actions").classList.remove("hidden");
});
$("#modal").addEventListener("click", (e) => {
  if (e.target.dataset.close) {
    closeModal();
    $("#recordForm .modal-actions").classList.remove("hidden");
  }
});
$("#recordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const config =
    moduleConfig[currentPage] ||
    moduleConfig[
      { classes: "classes", exams: "exams", fees: "fees" }[currentPage]
    ];
  const active = Object.keys(moduleConfig).find((m) =>
    $("#modalTitle")
      .textContent.toLowerCase()
      .endsWith(moduleConfig[m].singular.toLowerCase()),
  );
  const module = active || currentPage;
  const fields = moduleConfig[module].fields,
    payload = {};
  for (const field of fields) {
    const el = $(`#field_${field[0]}`);
    payload[field[0]] = el ? el.value : "";
  }
  try {
    if (editingId)
      await api(`/${module}/${editingId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    else
      await api(`/${module}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    closeModal();
    $("#recordForm .modal-actions").classList.remove("hidden");
    showToast(`${moduleConfig[module].singular} saved successfully.`);
    await refreshLookups();
    navigate(currentPage);
  } catch (error) {
    $("#formMessage").textContent = error.message;
  }
});
async function deleteRecord(module, id) {
  if (!confirm("Delete this record? Related records may prevent deletion."))
    return;
  try {
    await api(`/${module}/${id}`, { method: "DELETE" });
    showToast("Record deleted.");
    await refreshLookups();
    navigate(currentPage);
  } catch (error) {
    showToast(error.message);
  }
}
async function refreshLookups() {
  try {
    lookupData = await api("/lookups");
    lookupData.students = await api("/students");
  } catch (error) {
    console.warn("Could not refresh dropdown records", error);
  }
}

function downloadCsv(filename, rows) {
  const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = rows.map((row) => row.map(quote).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
const permissionLabels = {
  dashboard: "Dashboard",
  students: "Students",
  teachers: "Teachers",
  classes: "Classes",
  subjects: "Subjects",
  class_subjects: "Class subject assignments",
  academic_years: "Academic years",
  academic_terms: "Academic terms",
  attendance: "Attendance",
  exams: "Examinations",
  results: "Results",
  grading_scales: "Grading scales",
  reports: "Reports",
};
function permissionEditor(role, selected) {
  const defaults = adminPermissionDefaults[role] || {};
  return Object.entries(defaults).map(([module, actions]) => {
    const granted = selected?.[module] || {};
    return `<fieldset class="permission-group"><legend>${escapeHtml(permissionLabels[module] || module)}</legend><div>${Object.keys(actions).map((action) => `<label><input type="checkbox" data-permission-module="${module}" data-permission-action="${action}" ${granted[action] === true ? "checked" : ""}><span>${action === "view" ? "View" : action[0].toUpperCase() + action.slice(1)}</span></label>`).join("")}</div></fieldset>`;
  }).join("");
}
function readPermissionEditor(root) {
  const permissions = {};
  root.querySelectorAll("[data-permission-module]").forEach((input) => {
    const { permissionModule: module, permissionAction: action } = input.dataset;
    permissions[module] ||= {};
    permissions[module][action] = input.checked;
  });
  return permissions;
}
function bindPermissionDependencies(root) {
  root.querySelectorAll("[data-permission-module]").forEach((input) => {
    input.addEventListener("change", () => {
      const { permissionModule: module, permissionAction: action } = input.dataset;
      const related = root.querySelectorAll(`[data-permission-module="${module}"]`);
      if (action === "view" && !input.checked) {
        related.forEach((permission) => {
          if (permission.dataset.permissionAction !== "view") permission.checked = false;
        });
      } else if (input.checked) {
        related.forEach((permission) => {
          if (permission.dataset.permissionAction === "view") permission.checked = true;
        });
      }
    });
  });
}
async function renderAdminManagement() {
  const content = $("#pageContent");
  content.innerHTML = `${pageIntro("SYSTEM ACCESS", "Admin Management", "Create and manage subordinate administrators, role permissions and account activity.")}<div class="admin-management-grid">
    <section class="panel admin-form-panel"><div class="panel-head"><div><h2>Create administrator</h2><p>Only Admin and Assistant Admin accounts can be created here. Parent and guardian details are managed in student records.</p></div></div><form id="adminCreateForm" class="admin-form-grid">
      <label>Full name<input id="createAdminName" required maxlength="120"></label>
      <label>Username<input id="createAdminUsername" required maxlength="60" autocomplete="off"></label>
      <label>Email<input id="createAdminEmail" type="email" required maxlength="120"></label>
      <label>Role<select id="createAdminRole"><option value="admin">Admin</option><option value="assistant_admin">Assistant Admin</option></select></label>
      <label>Password<input id="createAdminPassword" type="password" required minlength="8" autocomplete="new-password"></label>
      <label>Confirm password<input id="createAdminConfirm" type="password" required minlength="8" autocomplete="new-password"></label>
      <div class="permission-editor full-width"><h3>Permissions</h3><div id="createAdminPermissions" class="permission-grid">Loading permission options…</div></div>
      <button class="btn primary" type="submit">Create account</button><p id="adminCreateMessage" class="settings-note" aria-live="polite"></p>
    </form></section>
    <section class="panel admin-directory-panel"><div class="panel-head"><div><h2>Administrator accounts</h2><p>Super Admin accounts are protected from editing here.</p></div></div>
      <div class="admin-filters"><label class="search-control"><svg class="icon"><use href="#i-search" /></svg><input id="adminSearch" type="search" placeholder="Search name or email"></label><select id="adminRoleFilter" class="filter-control"><option value="">All roles</option><option value="super_admin">Super Admin</option><option value="admin">Admin</option><option value="assistant_admin">Assistant Admin</option></select></div>
      <div class="table-wrap"><table><thead><tr><th>Administrator</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody id="adminAccounts"><tr><td colspan="5">Loading administrator accounts…</td></tr></tbody></table></div>
    </section>
    <section id="adminEditPanel" class="panel admin-form-panel full-width hidden"><div class="panel-head"><div><h2>Edit administrator</h2><p>Update account details, status and the allowed permissions.</p></div><button id="cancelAdminEdit" class="btn secondary" type="button">Close</button></div>
      <form id="adminEditForm" class="admin-form-grid">
        <input id="editAdminId" type="hidden">
        <label>Full name<input id="editAdminName" required maxlength="120"></label>
        <label>Username<input id="editAdminUsername" required maxlength="60"></label>
        <label>Email<input id="editAdminEmail" type="email" required maxlength="120"></label>
        <label>Role<select id="editAdminRole"><option value="admin">Admin</option><option value="assistant_admin">Assistant Admin</option></select></label>
        <div class="permission-editor full-width"><h3>Permissions</h3><div id="editAdminPermissions" class="permission-grid"></div></div>
        <button class="btn primary" type="submit">Save changes</button><p id="adminEditMessage" class="settings-note" aria-live="polite"></p>
      </form>
      <form id="adminResetForm" class="admin-form-grid admin-reset-form">
        <h3 class="full-width">Reset password</h3>
        <label>New password<input id="resetAdminPassword" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Confirm new password<input id="resetAdminConfirm" type="password" required minlength="8" autocomplete="new-password"></label>
        <button class="btn secondary" type="submit">Reset password</button><p id="adminResetMessage" class="settings-note" aria-live="polite"></p>
      </form>
    </section>
    <section class="panel admin-activity-panel full-width"><div class="panel-head"><div><h2>Administrator activity</h2><p>Recent sign-ins and account management actions.</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>When</th><th>Administrator</th><th>Action</th><th>Account</th><th>Details</th></tr></thead><tbody id="adminActivity"><tr><td colspan="5">Loading activity…</td></tr></tbody></table></div>
    </section>
  </div>`;

  const accountBody = $("#adminAccounts");
  const loadAccounts = async () => {
    const params = new URLSearchParams();
    if ($("#adminSearch").value.trim()) params.set("search", $("#adminSearch").value.trim());
    if ($("#adminRoleFilter").value) params.set("role", $("#adminRoleFilter").value);
    const accounts = await api(`/admin-management?${params}`);
    accountBody.innerHTML = accounts.length ? accounts.map((user) => {
      const editable = user.role !== "super_admin";
      return `<tr><td><strong>${escapeHtml(user.full_name)}</strong><small class="admin-account-username">${escapeHtml(user.username)}</small></td><td>${escapeHtml(user.email || "—")}</td><td><span class="role-badge ${escapeHtml(user.role)}">${escapeHtml(roleTitle(user.role))}</span></td><td>${statusPill(user.is_active ? "Active" : "Inactive")}</td><td>${editable ? `<div class="actions"><button class="action-btn" data-edit-admin="${user.id}">Edit</button><button class="action-btn" data-toggle-admin="${user.id}" data-active="${user.is_active}">${user.is_active ? "Deactivate" : "Activate"}</button><button class="action-btn" data-reset-admin="${user.id}">Reset password</button></div>` : `<span class="cell-muted">Protected account</span>`}</td></tr>`;
    }).join("") : `<tr><td colspan="5" class="empty-state">No administrator accounts match this search.</td></tr>`;
    accountBody.querySelectorAll("[data-edit-admin]").forEach((button) => {
      button.addEventListener("click", () => {
        const user = accounts.find((item) => Number(item.id) === Number(button.dataset.editAdmin));
        if (!user) return;
        const permissions = typeof user.permissions === "string"
          ? JSON.parse(user.permissions || "{}")
          : user.permissions || {};
        $("#editAdminId").value = user.id;
        $("#editAdminName").value = user.full_name;
        $("#editAdminUsername").value = user.username;
        $("#editAdminEmail").value = user.email || "";
        $("#editAdminRole").value = user.role;
        $("#adminEditForm").dataset.isActive = String(Boolean(user.is_active));
        $("#editAdminPermissions").innerHTML = permissionEditor(user.role, permissions);
        bindPermissionDependencies($("#editAdminPermissions"));
        $("#adminEditPanel").classList.remove("hidden");
        $("#adminEditPanel").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    accountBody.querySelectorAll("[data-toggle-admin]").forEach((button) => {
      button.addEventListener("click", async () => {
        const user = accounts.find((item) => Number(item.id) === Number(button.dataset.toggleAdmin));
        if (!user) return;
        const activating = !Number(button.dataset.active);
        if (!confirm(`${activating ? "Activate" : "Deactivate"} ${user.full_name}'s account?`)) return;
        try {
          await api(`/admin-management/${user.id}`, {
            method: "PUT",
            body: JSON.stringify({
              full_name: user.full_name,
              username: user.username,
              email: user.email,
              role: user.role,
              permissions: typeof user.permissions === "string" ? JSON.parse(user.permissions || "{}") : user.permissions,
              is_active: activating,
            }),
          });
          showToast(`Administrator account ${activating ? "activated" : "deactivated"}.`);
          await loadAccounts();
          await loadActivity();
        } catch (error) {
          showToast(error.message);
        }
      });
    });
    accountBody.querySelectorAll("[data-reset-admin]").forEach((button) => {
      button.addEventListener("click", () => {
        const user = accounts.find((item) => Number(item.id) === Number(button.dataset.resetAdmin));
        if (!user) return;
        $("#editAdminId").value = user.id;
        $("#adminResetMessage").textContent = `Resetting password for ${user.full_name}.`;
        $("#adminEditPanel").classList.remove("hidden");
        $("#adminEditPanel").scrollIntoView({ behavior: "smooth", block: "start" });
        $("#resetAdminPassword").focus();
      });
    });
  };
  const loadActivity = async () => {
    const items = await api("/admin-management/activity");
    $("#adminActivity").innerHTML = items.length ? items.map((item) => {
      let details = "";
      try {
        details = item.details ? JSON.stringify(JSON.parse(item.details)) : "";
      } catch {
        details = String(item.details || "");
      }
      return `<tr><td>${escapeHtml(new Date(item.created_at).toLocaleString())}</td><td>${escapeHtml(item.actor_name || "System")}<small class="admin-account-username">${escapeHtml(roleTitle(item.actor_role))}</small></td><td>${escapeHtml(item.action.replaceAll("_", " "))}</td><td>${escapeHtml(item.target_name || "—")}</td><td>${escapeHtml(details)}</td></tr>`;
    }).join("") : `<tr><td colspan="5" class="empty-state">No administrator activity has been recorded yet.</td></tr>`;
  };

  try {
    adminPermissionDefaults = await api("/admin-management/permissions");
    const drawCreatePermissions = () => {
      const role = $("#createAdminRole").value;
      $("#createAdminPermissions").innerHTML = permissionEditor(role, adminPermissionDefaults[role]);
      bindPermissionDependencies($("#createAdminPermissions"));
    };
    const drawEditPermissions = () => {
      const role = $("#editAdminRole").value;
      $("#editAdminPermissions").innerHTML = permissionEditor(role, adminPermissionDefaults[role]);
      bindPermissionDependencies($("#editAdminPermissions"));
    };
    drawCreatePermissions();
    $("#createAdminRole").addEventListener("change", drawCreatePermissions);
    $("#editAdminRole").addEventListener("change", drawEditPermissions);
    $("#adminCreateForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = $("#adminCreateMessage");
      message.textContent = "";
      try {
        await api("/admin-management", {
          method: "POST",
          body: JSON.stringify({
            full_name: $("#createAdminName").value.trim(),
            username: $("#createAdminUsername").value.trim(),
            email: $("#createAdminEmail").value.trim(),
            role: $("#createAdminRole").value,
            password: $("#createAdminPassword").value,
            confirm_password: $("#createAdminConfirm").value,
            permissions: readPermissionEditor($("#createAdminPermissions")),
          }),
        });
        event.target.reset();
        drawCreatePermissions();
        showToast("Administrator account created.");
        await loadAccounts();
        await loadActivity();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    $("#adminEditForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = $("#adminEditMessage");
      message.textContent = "";
      try {
        const id = $("#editAdminId").value;
        await api(`/admin-management/${id}`, {
          method: "PUT",
          body: JSON.stringify({
            full_name: $("#editAdminName").value.trim(),
            username: $("#editAdminUsername").value.trim(),
            email: $("#editAdminEmail").value.trim(),
            role: $("#editAdminRole").value,
            is_active: $("#adminEditForm").dataset.isActive === "true",
            permissions: readPermissionEditor($("#editAdminPermissions")),
          }),
        });
        showToast("Administrator account updated.");
        await loadAccounts();
        await loadActivity();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    $("#adminResetForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const message = $("#adminResetMessage");
      message.textContent = "";
      if ($("#resetAdminPassword").value !== $("#resetAdminConfirm").value) {
        message.textContent = "The new passwords do not match.";
        return;
      }
      try {
        await api(`/admin-management/${$("#editAdminId").value}/reset-password`, {
          method: "POST",
          body: JSON.stringify({
            password: $("#resetAdminPassword").value,
            confirm_password: $("#resetAdminConfirm").value,
          }),
        });
        event.target.reset();
        message.textContent = "Password reset successfully.";
        showToast("Administrator password reset.");
        await loadActivity();
      } catch (error) {
        message.textContent = error.message;
      }
    });
    $("#cancelAdminEdit").addEventListener("click", () => {
      $("#adminEditPanel").classList.add("hidden");
    });
    $("#adminSearch").addEventListener("input", () => {
      window.clearTimeout(window.adminSearchTimeout);
      window.adminSearchTimeout = window.setTimeout(() => loadAccounts().catch((error) => showToast(error.message)), 180);
    });
    $("#adminRoleFilter").addEventListener("change", () => {
      loadAccounts().catch((error) => showToast(error.message));
    });
    await Promise.all([loadAccounts(), loadActivity()]);
  } catch (error) {
    $("#adminAccounts").innerHTML = `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`;
    $("#adminActivity").innerHTML = `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`;
    showToast(error.message);
  }
}
async function renderReports() {
  const content = $("#pageContent");
  content.innerHTML = `${pageIntro("INSIGHTS", "Reports", "A live summary built from records in your school database.")}<div class="loading-card">Preparing report data…</div>`;
  if (["admin", "assistant_admin"].includes(currentUser?.role)) {
    try {
      const reportModules = [
        ["students", "Students", "♙", "blue"],
        ["teachers", "Teachers", "♧", "violet"],
        ["classes", "Classes", "▦", "teal"],
        ["attendance", "Attendance records", "✓", "teal"],
        ["results", "Exam results", "▤", "orange"],
      ].filter(([module]) => canModuleRead(module));
      const rows = await Promise.all(
        reportModules.map(async ([module]) => [module, await api(`/${module}`)]),
      );
      const counts = Object.fromEntries(rows.map(([module, records]) => [module, records.length]));
      content.innerHTML = `${pageIntro("INSIGHTS", "Reports", "A summary of the school records available to your role.", `<button class="btn secondary" id="printReport">Print report</button>`)}<div class="metrics-grid">${reportModules.map(([module, label, icon, color]) => metricCard(label, counts[module], "Available records", icon, color)).join("")}</div><section class="panel chart-panel"><div class="panel-head"><div><h2>Role-limited report summary</h2><p>Financial records are available to Super Admin only.</p></div></div><div class="record-list">${reportModules.map(([module, label]) => `<div><span>${escapeHtml(label)}</span><strong>${counts[module] || 0}</strong></div>`).join("")}</div></section>`;
      $("#printReport").addEventListener("click", () => window.print());
    } catch (error) {
      content.innerHTML = `${pageIntro("INSIGHTS", "Reports", "Live school reports")}<div class="notice error">${escapeHtml(error.message)}</div>`;
    }
    return;
  }
  try {
    const [
      stats,
      students,
      teachers,
      classes,
      fees,
      payments,
      results,
      attendance,
    ] = await Promise.all([
      api("/dashboard"),
      api("/students"),
      api("/teachers"),
      api("/classes"),
      api("/fees"),
      api("/payments"),
      api("/results"),
      api("/attendance"),
    ]);
    const paid = payments.reduce((s, r) => s + Number(r.amount_paid || 0), 0),
      monthly = monthTotals(payments, "payment_date", "amount_paid");
    const reportEarned = results.reduce(
        (sum, row) => sum + Number(row.marks_obtained || 0),
        0,
      ),
      reportPossible = results.reduce(
        (sum, row) => sum + Number(row.total_marks || 0),
        0,
      ),
      reportScore = reportPossible
        ? Math.round((reportEarned / reportPossible) * 100)
        : 0;
    content.innerHTML = `${pageIntro("INSIGHTS", "Reports", "A live summary built from records in your school database.", `<button class="btn secondary" id="exportReport">Export CSV</button><button class="btn secondary" id="printReport">Print report</button>`)}<div class="metrics-grid">${metricCard("Students", stats.students, "All registered learners", "♙")}${metricCard("Teachers", stats.teachers, "Staff records", "♧", "violet")}${metricCard("Attendance records", attendance.length, "All recorded days", "✓", "teal")}${metricCard("Payments collected", money(paid), `${payments.length} payment records`, `◉`, `orange`)}</div><div class="dashboard-grid report-grid"><article class="panel chart-panel"><div class="panel-head"><div><h2>Monthly payments</h2><p>From actual payment dates</p></div></div>${payments.length ? barChart(monthly, "money") : emptyContent("No payment records yet")}</article><article class="panel chart-panel"><div class="panel-head"><div><h2>Student gender</h2><p>Based on recorded profiles</p></div></div><div class="report-breakdown">${[
      "Female",
      "Male",
    ]
      .map((g) => {
        const n = students.filter((s) => s.gender === g).length;
        return `<div><span>${g}</span><div class="progress-track"><i style="width:${students.length ? (n / students.length) * 100 : 0}%"></i></div><strong>${n}</strong></div>`;
      })
      .join(
        "",
      )}</div></article><article class="panel chart-panel"><div class="panel-head"><div><h2>Fee status</h2><p>Current fee record status</p></div></div><div class="report-breakdown">${["Paid", "Partially Paid", "Unpaid", "Overdue"].map((g) => `<div><span>${g}</span><div class="progress-track"><i style="width:${fees.length ? (fees.filter((f) => f.status === g).length / fees.length) * 100 : 0}%"></i></div><strong>${fees.filter((f) => f.status === g).length}</strong></div>`).join("")}</div></article><article class="panel chart-panel"><div class="panel-head"><div><h2>School records</h2><p>Current counts</p></div></div><div class="record-list">${[
      ["Classes", classes.length],
      ["Exam results", results.length],
      ["Payments", payments.length],
      ["Attendance marks", attendance.length],
    ]
      .map(([l, n]) => `<div><span>${l}</span><strong>${n}</strong></div>`)
      .join(
        "",
      )}</div></article><article class="panel chart-panel"><div class="panel-head"><div><h2>Attendance summary</h2><p>Saved attendance marks by status</p></div></div><div class="report-breakdown">${[
      "Present",
      "Absent",
      "Late",
    ]
      .map((status) => {
        const count = attendance.filter((row) => row.status === status).length;
        return `<div><span>${status}</span><div class="progress-track"><i style="width:${attendance.length ? (count / attendance.length) * 100 : 0}%"></i></div><strong>${count}</strong></div>`;
      })
      .join(
        "",
      )}</div></article><article class="panel chart-panel"><div class="panel-head"><div><h2>Academic performance</h2><p>Recorded marks compared with exam maximums</p></div></div><div class="record-list"><div><span>Marks earned</span><strong>${money(reportEarned)}</strong></div><div><span>Possible marks</span><strong>${money(reportPossible)}</strong></div><div><span>Average score</span><strong>${results.length && reportPossible ? `${reportScore}%` : "—"}</strong></div><div><span>Result records</span><strong>${results.length}</strong></div></div></article></div>`;
    $("#printReport").addEventListener("click", () => window.print());
    $("#exportReport").addEventListener("click", () =>
      downloadCsv("hanti-wadaag-school-report.csv", [
        ["Metric", "Value"],
        ["Students", stats.students],
        ["Teachers", stats.teachers],
        ["Classes", classes.length],
        ["Attendance records", attendance.length],
        ["Exam results", results.length],
        ["Payment records", payments.length],
        ["Fees collected", paid],
      ]),
    );
  } catch (error) {
    content.innerHTML = `${pageIntro("INSIGHTS", "Reports", "Live school reports")}<div class="notice error">${escapeHtml(error.message)}</div>`;
  }
}
async function renderSettings() {
  const content = $("#pageContent");
  content.innerHTML = `${pageIntro("PREFERENCES", "Settings", "School details and academic settings saved to the school database.")}<div class="settings-grid"><article class="panel settings-card"><div class="settings-icon">▣</div><div><h2>School information</h2><p>Update the details shown across the school portal.</p></div><div class="settings-fields"><label>School name<input id="setting_school_name" maxlength="160"></label><label>Phone<input id="setting_school_phone" maxlength="40"></label><label>Email<input id="setting_school_email" type="email" maxlength="120"></label><label>Address<input id="setting_school_address" maxlength="255"></label><label>School logo URL<input id="setting_school_logo" type="url" maxlength="500" placeholder="Paste image URL"></label><label>Currency<input id="setting_currency" maxlength="10" value="USD"></label></div><button class="btn primary" id="saveSchoolSettings">Save school information</button><p id="settingsMessage" class="settings-note"></p></article><article class="panel settings-card"><div class="settings-icon blue">◈</div><div><h2>Academic calendar</h2><p>Choose the current academic year and term from saved records.</p></div><div class="settings-fields"><label>Current year<select id="current_academic_year"><option value="">Select year</option></select></label><label>Current term<select id="current_term"><option value="">Select term</option></select></label></div><button class="btn secondary" id="saveAcademicSettings">Save academic settings</button><hr><h2>Display preferences</h2><div class="settings-fields"><label>Date format<select id="dateFormat"><option value="local">Local format</option><option value="iso">YYYY-MM-DD</option></select></label><label>Dashboard density<select id="density"><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label></div><button class="btn secondary" id="savePreferences">Save display preferences</button></article><article class="panel settings-card"><div><h2>Manage academic years</h2><p>Create years and terms in Classes & Subjects using the tabs above the records.</p><button class="btn secondary" id="manageYears">Open academic years</button></div></article></div>`;
  content.insertAdjacentHTML(
    "beforeend",
    `<article class="panel settings-card full-width"><h2>User management</h2><p>Create and maintain staff portal accounts.</p><form id="newUserForm" class="settings-fields"><label>Full name<input id="newUserName" required maxlength="120"></label><label>Username<input id="newUsername" required maxlength="60"></label><label>Temporary password<input id="newUserPassword" type="password" required minlength="8"></label><label>Role<select id="newUserRole"><option value="teacher">Teacher</option><option value="accountant">Accountant</option></select></label><button class="btn primary">Create user</button></form><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody id="usersTable"><tr><td colspan="5">Loading user accounts...</td></tr></tbody></table></div></article>`,
  );
  const loadUsers = async () => {
    const users = await api("/users");
    $("#usersTable").innerHTML = users.length
      ? users
          .map(
            (user) =>
              `<tr><td>${escapeHtml(user.full_name)}</td><td>${escapeHtml(user.username)}</td><td>${escapeHtml(user.role)}</td><td>${statusPill(user.is_active ? "Active" : "Inactive")}</td><td><div class="actions"><button class="action-btn" data-user-toggle="${user.id}" data-active="${user.is_active}" ${Number(user.id) === Number(currentUser?.id) && user.is_active ? "disabled" : ""}>${user.is_active ? "Deactivate" : "Activate"}</button><button class="action-btn delete" data-user-delete="${user.id}" ${Number(user.id) === Number(currentUser?.id) ? "disabled" : ""}>Delete</button></div></td></tr>`,
          )
          .join("")
      : `<tr><td colspan="5">No user accounts yet.</td></tr>`;
    $("#usersTable")
      .querySelectorAll("[data-user-toggle]")
      .forEach((button) =>
        button.addEventListener("click", async () => {
          const id = Number(button.dataset.userToggle),
            user = users.find((item) => Number(item.id) === id);
          try {
            await api(`/users/${id}`, {
              method: "PUT",
              body: JSON.stringify({
                ...user,
                is_active: !Number(button.dataset.active),
                password: "",
              }),
            });
            await loadUsers();
          } catch (error) {
            showToast(error.message);
          }
        }),
      );
    $("#usersTable")
      .querySelectorAll("[data-user-delete]")
      .forEach((button) =>
        button.addEventListener("click", async () => {
          if (!confirm("Delete this user account?")) return;
          try {
            await api(`/users/${button.dataset.userDelete}`, {
              method: "DELETE",
            });
            await loadUsers();
          } catch (error) {
            showToast(error.message);
          }
        }),
      );
  };
  $("#newUserForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/users", {
        method: "POST",
        body: JSON.stringify({
          full_name: $("#newUserName").value,
          username: $("#newUsername").value,
          password: $("#newUserPassword").value,
          role: $("#newUserRole").value,
        }),
      });
      event.target.reset();
      showToast("User account created.");
      await loadUsers();
    } catch (error) {
      $("#settingsMessage").textContent = error.message;
    }
  });
  loadUsers().catch((error) => {
    $("#usersTable").innerHTML =
      `<tr><td colspan="5">${escapeHtml(error.message)}</td></tr>`;
  });
  try {
    const [settings, lookups] = await Promise.all([
      api("/settings"),
      api("/lookups"),
    ]);
    for (const key of [
      "school_name",
      "school_phone",
      "school_email",
      "school_address",
      "school_logo",
      "currency",
    ])
      $(`#setting_${key}`).value =
        settings[key] ||
        (key === "school_name"
          ? "Hanti-Wadaag Primary and Secondary School"
          : key === "currency"
            ? "USD"
            : "");
    $("#current_academic_year").innerHTML += [...(lookups.academic_years || [])]
      .map((x) => `<option value="${x.id}">${escapeHtml(x.name)}</option>`)
      .join("");
    $("#current_term").innerHTML += [...(lookups.academic_terms || [])]
      .map((x) => `<option value="${x.id}">${escapeHtml(x.name)}</option>`)
      .join("");
    $("#current_academic_year").value = settings.current_academic_year || "";
    $("#current_term").value = settings.current_term || "";
  } catch (error) {
    $("#settingsMessage").textContent = error.message;
  }
  const prefs = JSON.parse(localStorage.getItem("sms_preferences") || "{}");
  $("#dateFormat").value = prefs.dateFormat || "local";
  $("#density").value = prefs.density || "comfortable";
  document.body.dataset.density = prefs.density || "comfortable";
  $("#saveSchoolSettings").addEventListener("click", async () => {
    try {
      const payload = {};
      for (const key of [
        "school_name",
        "school_phone",
        "school_email",
        "school_address",
        "school_logo",
        "currency",
      ])
        payload[key] = $(`#setting_${key}`).value;
      await api("/settings", { method: "PUT", body: JSON.stringify(payload) });
      showToast("School information saved.");
    } catch (e) {
      $("#settingsMessage").textContent = e.message;
    }
  });
  $("#saveAcademicSettings").addEventListener("click", async () => {
    try {
      await api("/settings", {
        method: "PUT",
        body: JSON.stringify({
          current_academic_year: $("#current_academic_year").value,
          current_term: $("#current_term").value,
        }),
      });
      showToast("Academic settings saved.");
    } catch (e) {
      $("#settingsMessage").textContent = e.message;
    }
  });
  $("#savePreferences").addEventListener("click", () => {
    localStorage.setItem(
      "sms_preferences",
      JSON.stringify({
        dateFormat: $("#dateFormat").value,
        density: $("#density").value,
      }),
    );
    document.body.dataset.density = $("#density").value;
    showToast("Display preferences saved on this device.");
  });
  $("#manageYears").addEventListener("click", () => navigate("classes"));
}
async function renderProfile() {
  const content = $("#pageContent");
  content.innerHTML = `${pageIntro("ACCOUNT", "Admin profile", "Update your administrator account and password.")}<div class="settings-grid"><form class="panel settings-card" id="profileForm"><h2>Personal information</h2><div class="settings-fields"><label>Full name<input id="profileName" required maxlength="120"></label><label>Username<input id="profileUsername" required maxlength="60"></label>  <label>Role<input value="${escapeHtml(roleTitle(currentUser?.role || "admin"))}" readonly></label></div><button class="btn primary">Save profile</button><p id="profileMessage" class="settings-note"></p></form><form class="panel settings-card" id="passwordForm"><h2>Change password</h2><div class="settings-fields"><label>Current password<input id="currentPassword" type="password" required autocomplete="current-password"></label><label>New password<input id="newPassword" type="password" required minlength="8" autocomplete="new-password"></label><label>Confirm new password<input id="confirmPassword" type="password" required minlength="8" autocomplete="new-password"></label></div><button class="btn primary">Update password</button><p id="passwordMessage" class="settings-note"></p></form></div>`;
  $("#profileName").value = currentUser?.name || "";
  $("#profileUsername").value = currentUser?.username || "";
  $("#profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const result = await api("/auth/profile", {
        method: "PUT",
        body: JSON.stringify({
          full_name: $("#profileName").value,
          username: $("#profileUsername").value,
        }),
      });
      currentUser = result.user;
      token = result.token;
      const store = localStorage.getItem("sms_token")
        ? localStorage
        : sessionStorage;
      store.setItem("sms_user", JSON.stringify(currentUser));
      store.setItem("sms_token", token);
      showToast(result.message);
      showApp();
    } catch (error) {
      $("#profileMessage").textContent = error.message;
    }
  });
  $("#passwordForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("#newPassword").value !== $("#confirmPassword").value) {
      $("#passwordMessage").textContent = "The new passwords do not match.";
      return;
    }
    try {
      const result = await api("/auth/password", {
        method: "PUT",
        body: JSON.stringify({
          current_password: $("#currentPassword").value,
          new_password: $("#newPassword").value,
        }),
      });
      $("#passwordMessage").textContent = result.message;
      e.target.reset();
    } catch (error) {
      $("#passwordMessage").textContent = error.message;
    }
  });
}

(async function init() {
  if (token && currentUser) {
    try {
      const session = await api("/auth/me");
      currentUser = session.user;
      const store = localStorage.getItem("sms_token")
        ? localStorage
        : sessionStorage;
      store.setItem("sms_user", JSON.stringify(currentUser));
      await refreshLookups();
      showApp();
    } catch {
      logout(false);
    }
  } else showLogin();
})();
