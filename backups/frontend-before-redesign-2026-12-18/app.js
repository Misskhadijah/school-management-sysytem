const API = "/api";
const $ = (selector) => document.querySelector(selector);
let token = localStorage.getItem("sms_token");
let currentUser = JSON.parse(localStorage.getItem("sms_user") || "null");
let currentPage = "dashboard";
let editingId = null;
let lookupData = {};

const moduleConfig = {
  students: {
    title: "Students",
    singular: "Student",
    description: "Register and manage student information.",
    fields: [
      ["admission_no", "Admission number", "text", true],
      ["first_name", "First name", "text", true],
      ["last_name", "Last name", "text", true],
      ["gender", "Gender", "select", false, ["Male", "Female", "Other"]],
      ["date_of_birth", "Date of birth", "date"],
      ["phone", "Phone", "tel"],
      ["email", "Email", "email"],
      ["address", "Address", "text"],
      ["class_id", "Class", "lookup", "classes"],
      ["guardian_name", "Guardian name", "text"],
      ["guardian_phone", "Guardian phone", "tel"],
      [
        "status",
        "Status",
        "select",
        false,
        ["Active", "Inactive", "Graduated"],
      ],
    ],
    columns: [
      "admission_no",
      "first_name",
      "last_name",
      "gender",
      "class_name",
      "phone",
      "status",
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
      ["gender", "Gender", "select", false, ["Male", "Female", "Other"]],
      ["phone", "Phone", "tel"],
      ["email", "Email", "email"],
      ["address", "Address", "text"],
      ["hire_date", "Hire date", "date"],
      ["specialization", "Specialization", "text"],
      ["status", "Status", "select", false, ["Active", "Inactive"]],
    ],
    columns: [
      "employee_no",
      "first_name",
      "last_name",
      "phone",
      "email",
      "specialization",
      "status",
    ],
  },
  classes: {
    title: "Classes",
    singular: "Class",
    description: "Organize class levels, rooms and class teachers.",
    fields: [
      ["name", "Class name", "text", true],
      ["level", "Level / Grade", "text", true],
      ["room", "Room", "text"],
      ["class_teacher_id", "Class teacher", "lookup", "teachers"],
      ["academic_year", "Academic year", "text"],
    ],
    columns: ["name", "level", "room", "teacher_name", "academic_year"],
  },
  subjects: {
    title: "Subjects",
    singular: "Subject",
    description: "Create and maintain school subjects.",
    fields: [
      ["name", "Subject name", "text", true],
      ["code", "Subject code", "text", true],
      ["description", "Description", "textarea"],
    ],
    columns: ["name", "code", "description"],
  },
  attendance: {
    title: "Attendance",
    singular: "Attendance record",
    description: "Record daily student attendance.",
    fields: [
      ["student_id", "Student", "lookup", "students", true],
      ["class_id", "Class", "lookup", "classes"],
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
      "student_name",
      "class_name",
      "attendance_date",
      "status",
      "remarks",
    ],
  },
  exams: {
    title: "Exams",
    singular: "Exam",
    description: "Schedule examinations and set maximum marks.",
    fields: [
      ["name", "Exam name", "text", true],
      ["subject_id", "Subject", "lookup", "subjects", true],
      ["class_id", "Class", "lookup", "classes", true],
      ["exam_date", "Exam date", "date", true],
      ["total_marks", "Total marks", "number", true],
      ["term", "Term", "text"],
    ],
    columns: [
      "name",
      "subject_name",
      "class_name",
      "exam_date",
      "total_marks",
      "term",
    ],
  },
  results: {
    title: "Results",
    singular: "Result",
    description: "Enter student marks for scheduled exams.",
    fields: [
      ["exam_id", "Exam", "lookup", "exams", true],
      ["student_id", "Student", "lookup", "students", true],
      ["marks_obtained", "Marks obtained", "number", true],
      ["remarks", "Remarks", "text"],
    ],
    columns: ["exam_name", "student_name", "marks_obtained", "remarks"],
  },
  fees: {
    title: "Fees",
    singular: "Fee",
    description: "Create and track student fee records.",
    fields: [
      ["student_id", "Student", "lookup", "students", true],
      ["fee_type", "Fee type", "text", true],
      ["amount", "Amount", "number", true],
      ["due_date", "Due date", "date"],
      [
        "status",
        "Payment status",
        "select",
        false,
        ["Unpaid", "Partially Paid", "Paid"],
      ],
      ["description", "Description", "text"],
    ],
    columns: [
      "student_name",
      "fee_type",
      "amount",
      "due_date",
      "status",
      "description",
    ],
  },
  payments: {
    title: "Payments",
    singular: "Payment",
    description: "Record payments against student fee records.",
    fields: [
      ["fee_id", "Fee record", "lookup", "fees", true],
      ["student_id", "Student", "lookup", "students", true],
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
      "student_name",
      "fee_id",
      "amount_paid",
      "payment_date",
      "payment_method",
      "reference_no",
    ],
  },
};

async function api(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API}${path}`, { ...options, headers });
  const data = await response
    .json()
    .catch(() => ({ message: "Unexpected server response." }));
  if (response.status === 401 && !path.includes("/auth/login")) logout(false);
  if (!response.ok) throw new Error(data.message || "Request failed.");
  return data;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}
function showLogin() {
  $("#loginView").classList.remove("hidden");
  $("#appView").classList.add("hidden");
}
function showApp() {
  $("#loginView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#userName").textContent = currentUser?.name || "Administrator";
  $("#userRole").textContent = currentUser?.role || "admin";
  $("#userAvatar").textContent = (currentUser?.name || "A")
    .charAt(0)
    .toUpperCase();
  $("#todayDate").textContent = new Date().toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  navigate("dashboard");
}
function logout(showMessage = true) {
  token = null;
  currentUser = null;
  localStorage.removeItem("sms_token");
  localStorage.removeItem("sms_user");
  showLogin();
  if (showMessage) $("#loginMessage").textContent = "You have signed out.";
}

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#loginMessage").textContent = "Signing in...";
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
    localStorage.setItem("sms_token", token);
    localStorage.setItem("sms_user", JSON.stringify(currentUser));
    $("#password").value = "";
    $("#loginMessage").textContent = "";
    showApp();
  } catch (error) {
    $("#loginMessage").textContent = error.message;
  }
});
$("#logoutBtn").addEventListener("click", () => logout());
$("#menuToggle").addEventListener("click", () =>
  $("#sidebar").classList.toggle("open"),
);
$("#navigation").addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (button) {
    navigate(button.dataset.page);
    $("#sidebar").classList.remove("open");
  }
});

async function navigate(page) {
  currentPage = page;
  document
    .querySelectorAll(".nav-link")
    .forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.page === page),
    );
  const title =
    page === "dashboard"
      ? "Dashboard"
      : moduleConfig[page]?.title || "Dashboard";
  $("#pageHeading").textContent = title;
  if (page === "dashboard") return renderDashboard();
  return renderModule(page);
}

async function renderDashboard() {
  $("#pageContent").innerHTML =
    `<div class="page-intro"><div><p class="eyebrow">OVERVIEW</p><h1>School dashboard</h1><p>Here is what is happening at your school today.</p></div></div><div id="statsGrid" class="stats-grid"><div class="panel panel-body">Loading statistics...</div></div><div class="panel"><div class="panel-head"><h3>Recently added students</h3><span class="muted">Latest records</span></div><div class="table-wrap"><table><thead><tr><th>Admission No.</th><th>Student</th><th>Class</th><th>Status</th></tr></thead><tbody id="recentRows"><tr><td colspan="4" class="empty-state">Loading...</td></tr></tbody></table></div></div>`;
  try {
    const d = await api("/dashboard");
    const stats = [
      ["Total students", d.students, "♙"],
      ["Teachers", d.teachers, "♧"],
      ["Classes", d.classes, "▤"],
      ["Subjects", d.subjects, "▧"],
    ];
    $("#statsGrid").innerHTML =
      stats
        .map(
          ([label, value, icon]) =>
            `<div class="stat-card"><div class="stat-top">${label}<span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-note">Current registered records</div></div>`,
        )
        .join("") +
      `<div class="stat-card"><div class="stat-top">Present today<span class="stat-icon">✓</span></div><div class="stat-value">${d.presentToday}</div><div class="stat-note">Attendance marked present</div></div><div class="stat-card"><div class="stat-top">Outstanding fees<span class="stat-icon">$</span></div><div class="stat-value">${Number(d.unpaidFees).toLocaleString()}</div><div class="stat-note">Unpaid fee amount</div></div>`;
    $("#recentRows").innerHTML = d.recentStudents.length
      ? d.recentStudents
          .map(
            (s) =>
              `<tr><td>${escapeHtml(s.admission_no)}</td><td>${escapeHtml(s.first_name)} ${escapeHtml(s.last_name)}</td><td>${escapeHtml(s.class_name || "—")}</td><td>${statusPill(s.status)}</td></tr>`,
          )
          .join("")
      : `<tr><td colspan="4" class="empty-state">No students added yet.</td></tr>`;
  } catch (error) {
    $("#statsGrid").innerHTML =
      `<div class="panel panel-body">${escapeHtml(error.message)}</div>`;
  }
}

async function renderModule(module) {
  const config = moduleConfig[module];
  if (!config) return;
  $("#pageContent").innerHTML =
    `<div class="page-intro"><div><p class="eyebrow">SCHOOL MANAGEMENT</p><h1>${config.title}</h1><p>${config.description}</p></div><button class="btn primary" id="addRecordBtn">+ Add ${config.singular}</button></div><div class="panel"><div class="panel-head"><h3>All ${config.title}</h3><div class="table-tools"><input id="searchBox" class="search-input" placeholder="Search records..."></div></div><div class="table-wrap"><table><thead><tr>${config.columns.map((c) => `<th>${humanize(c)}</th>`).join("")}<th>Actions</th></tr></thead><tbody id="moduleRows"><tr><td colspan="${config.columns.length + 1}" class="empty-state">Loading records...</td></tr></tbody></table></div></div>`;
  $("#addRecordBtn").addEventListener("click", () => openModal(module));
  $("#searchBox").addEventListener(
    "input",
    debounce(() => loadRows(module), 300),
  );
  await loadRows(module);
}

async function loadRows(module) {
  const config = moduleConfig[module],
    search = $("#searchBox")?.value || "";
  try {
    const rows = await api(`/${module}?search=${encodeURIComponent(search)}`);
    const body = $("#moduleRows");
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="${config.columns.length + 1}" class="empty-state">No records found. Select “Add ${config.singular}” to create one.</td></tr>`;
      return;
    }
    body.innerHTML = rows
      .map(
        (row) =>
          `<tr>${config.columns.map((col) => `<td>${formatCell(col, row[col])}</td>`).join("")}<td><div class="actions"><button class="action-btn" data-edit="${row.id}">Edit</button><button class="action-btn delete" data-delete="${row.id}">Delete</button></div></td></tr>`,
      )
      .join("");
    body.querySelectorAll("[data-edit]").forEach((btn) =>
      btn.addEventListener("click", () =>
        openModal(
          module,
          rows.find((r) => r.id === Number(btn.dataset.edit)),
        ),
      ),
    );
    body
      .querySelectorAll("[data-delete]")
      .forEach((btn) =>
        btn.addEventListener("click", () =>
          deleteRecord(module, btn.dataset.delete),
        ),
      );
  } catch (error) {
    $("#moduleRows").innerHTML =
      `<tr><td colspan="${config.columns.length + 1}" class="empty-state">${escapeHtml(error.message)}</td></tr>`;
  }
}

function openModal(module, record = null) {
  editingId = record?.id || null;
  const config = moduleConfig[module];
  $("#modalTitle").textContent =
    `${record ? "Edit" : "Add"} ${config.singular}`;
  $("#formMessage").textContent = "";
  $("#formFields").innerHTML = config.fields
    .map(([name, label, type, required, extra]) => {
      const value = record?.[name] ?? "";
      let control = "";
      if (type === "select")
        control = `<select id="field_${name}" ${required ? "required" : ""}><option value="">Select ${label.toLowerCase()}</option>${extra.map((v) => `<option ${String(value) === v ? "selected" : ""}>${v}</option>`).join("")}</select>`;
      else if (type === "lookup") {
        const options = lookupData[extra] || [];
        const labelFor =
          extra === "students"
            ? (o) => `${o.admission_no} - ${o.first_name} ${o.last_name}`
            : extra === "teachers"
              ? (o) => `${o.first_name} ${o.last_name}`
              : extra === "fees"
                ? (o) => `${o.id} - ${o.fee_type}`
                : (o) => o.name;
        control = `<select id="field_${name}" ${required ? "required" : ""}><option value="">Select ${label.toLowerCase()}</option>${options.map((o) => `<option value="${o.id}" ${String(value) === String(o.id) ? "selected" : ""}>${escapeHtml(labelFor(o))}</option>`).join("")}</select>`;
      } else if (type === "textarea")
        control = `<textarea id="field_${name}" rows="3">${escapeHtml(value)}</textarea>`;
      else
        control = `<input id="field_${name}" type="${type}" value="${escapeHtml(value)}" ${required ? "required" : ""} ${type === "number" ? 'min="0" step="0.01"' : ""}>`;
      return `<div class="field ${type === "textarea" ? "full-width" : ""}"><label for="field_${name}">${label}${required ? " *" : ""}</label>${control}</div>`;
    })
    .join("");
  $("#modal").classList.remove("hidden");
}
function closeModal() {
  $("#modal").classList.add("hidden");
  editingId = null;
}
$("#modalClose").addEventListener("click", closeModal);
$("#cancelBtn").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => {
  if (e.target.dataset.close) closeModal();
});
$("#recordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const config = moduleConfig[currentPage],
    payload = {};
  for (const field of config.fields) {
    const el = $(`#field_${field[0]}`);
    payload[field[0]] = el ? el.value : "";
  }
  try {
    if (editingId)
      await api(`/${currentPage}/${editingId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    else
      await api(`/${currentPage}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    closeModal();
    showToast(`${config.singular} saved successfully.`);
    await refreshLookups();
    await loadRows(currentPage);
    if (currentPage === "students") renderDashboard();
  } catch (error) {
    $("#formMessage").textContent = error.message;
  }
});
async function deleteRecord(module, id) {
  if (!confirm("Are you sure you want to delete this record?")) return;
  try {
    await api(`/${module}/${id}`, { method: "DELETE" });
    showToast("Record deleted.");
    await loadRows(module);
    await refreshLookups();
  } catch (error) {
    showToast(error.message);
  }
}
async function refreshLookups() {
  try {
    lookupData = await api("/lookups");
  } catch (error) {
    console.warn(error);
  }
}
function statusPill(value) {
  const cls = String(value || "")
    .toLowerCase()
    .replaceAll(" ", "-");
  return `<span class="pill ${cls}">${escapeHtml(value || "—")}</span>`;
}
function formatCell(col, value) {
  if (value === null || value === undefined || value === "") return "—";
  if (col === "status") return statusPill(value);
  if (["amount", "amount_paid", "total_marks", "marks_obtained"].includes(col))
    return Number(value).toLocaleString();
  return escapeHtml(String(value));
}
function humanize(value) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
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
function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

(async function init() {
  if (token && currentUser) {
    try {
      await api("/auth/me");
      await refreshLookups();
      showApp();
    } catch {
      logout(false);
    }
  } else showLogin();
})();
