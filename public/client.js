let allUsers = [];
let selectedIds = new Set();
let isRegisterMode = false;

document.addEventListener("DOMContentLoaded", () => {
  const tooltipTriggerList = [].slice.call(
    document.querySelectorAll('[data-bs-toggle="tooltip"]'),
  );
  tooltipTriggerList.map((el) => new bootstrap.Tooltip(el));

  if (localStorage.getItem("token")) {
    loadUsers();
  } else {
    showAuthScreen();
  }
});

function showMessage(text, type = "success", htmlContent = null) {
  const container = document.getElementById("alertContainer");
  const alertDiv = document.createElement("div");
  alertDiv.className = `alert alert-${type} alert-dismissible fade show shadow-sm mb-2`;
  alertDiv.role = "alert";
  alertDiv.innerHTML = `
    <div>${htmlContent || text}</div>
    <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
  `;
  container.appendChild(alertDiv);

  setTimeout(() => {
    alertDiv.remove();
  }, 8000);
}

function showAuthScreen() {
  localStorage.removeItem("token");
  document.getElementById("authSection").classList.remove("d-none");
  document.getElementById("adminSection").classList.add("d-none");
}

function showAdminScreen() {
  document.getElementById("authSection").classList.add("d-none");
  document.getElementById("adminSection").classList.remove("d-none");
}

document.getElementById("toggleAuthLink").addEventListener("click", (e) => {
  e.preventDefault();
  isRegisterMode = !isRegisterMode;

  if (isRegisterMode) {
    document.getElementById("loginForm").classList.add("d-none");
    document.getElementById("registerForm").classList.remove("d-none");
    document.getElementById("authSubtitle").textContent =
      "Create a new account";
    document.getElementById("authTitle").textContent = "Sign Up to The App";
    document.getElementById("toggleAuthText").textContent =
      "Already have an account?";
    document.getElementById("toggleAuthLink").textContent = "Sign in";
  } else {
    document.getElementById("registerForm").classList.add("d-none");
    document.getElementById("loginForm").classList.remove("d-none");
    document.getElementById("authSubtitle").textContent = "Start your journey";
    document.getElementById("authTitle").textContent = "Sign In to The App";
    document.getElementById("toggleAuthText").textContent =
      "Don't have an account?";
    document.getElementById("toggleAuthLink").textContent = "Sign up";
  }
});

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("loginEmail").value;
  const password = document.getElementById("loginPassword").value;

  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();

  if (!res.ok) {
    showMessage(data.error || "Login failed", "danger");
    return;
  }

  localStorage.setItem("token", data.token);
  e.target.reset();
  showMessage("Welcome back!", "success");
  loadUsers();
});

document
  .getElementById("registerForm")
  .addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("regName").value;
    const email = document.getElementById("regEmail").value;
    const password = document.getElementById("regPassword").value;

    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await res.json();

    if (!res.ok) {
      showMessage(data.error || "Registration failed", "danger");
      return;
    }

    localStorage.setItem("token", data.token);
    e.target.reset();
    showMessage(
      "",
      "info",
      `<b>Registered!</b> Confirmation email sent.<br><a href="${data.verifyUrl}" target="_blank" class="alert-link">Click here to verify e-mail now</a>`,
    );
    loadUsers();
  });

async function apiRequest(url, options = {}) {
  const token = localStorage.getItem("token");
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  const data = await res.json();

  if (data.redirect || res.status === 401 || res.status === 403) {
    showMessage(data.error || "Session expired or account blocked", "warning");
    showAuthScreen();
    return null;
  }

  if (!res.ok) {
    showMessage(data.error || "Operation failed", "danger");
    return null;
  }

  return data;
}

async function loadUsers() {
  const data = await apiRequest("/api/users");
  if (!data) return;

  allUsers = data.users;
  document.getElementById("currentUserName").textContent =
    `${data.currentUser.name} (${data.currentUser.email})`;
  showAdminScreen();
  renderTable();
}

function formatDate(dateStr) {
  if (!dateStr) return "Never";
  const d = new Date(dateStr);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function renderTable() {
  const tbody = document.getElementById("usersTableBody");
  const filterText = document.getElementById("filterInput").value.toLowerCase();
  tbody.innerHTML = "";

  const filtered = allUsers.filter(
    (u) =>
      u.name.toLowerCase().includes(filterText) ||
      u.email.toLowerCase().includes(filterText),
  );

  filtered.forEach((user) => {
    const isBlocked = user.status === "blocked";
    const badgeClass =
      user.status === "active"
        ? "bg-success"
        : user.status === "blocked"
          ? "bg-danger"
          : "bg-secondary";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="text-center">
        <input class="form-check-input row-checkbox" type="checkbox" data-id="${user.id}" ${
          selectedIds.has(user.id) ? "checked" : ""
        }>
      </td>
      <td class="${isBlocked ? "status-blocked" : "fw-medium"}">${user.name}</td>
      <td class="${isBlocked ? "status-blocked" : ""}">${user.email}</td>
      <td><span class="badge ${badgeClass} text-capitalize">${user.status}</span></td>
      <td class="text-muted small">${formatDate(user.lastLogin)}</td>
    `;

    tr.querySelector(".row-checkbox").addEventListener("change", (e) => {
      if (e.target.checked) selectedIds.add(user.id);
      else selectedIds.delete(user.id);
      syncSelectAllCheckbox(filtered);
    });

    tbody.appendChild(tr);
  });

  syncSelectAllCheckbox(filtered);
}

function syncSelectAllCheckbox(visibleUsers) {
  const selectAll = document.getElementById("selectAllCheckbox");
  if (visibleUsers.length === 0) {
    selectAll.checked = false;
    selectAll.indeterminate = false;
    return;
  }
  const checkedCount = visibleUsers.filter((u) => selectedIds.has(u.id)).length;
  selectAll.checked = checkedCount === visibleUsers.length;
  selectAll.indeterminate =
    checkedCount > 0 && checkedCount < visibleUsers.length;
}

// Чекбокс "Выделить все / Снять выделение"
document.getElementById("selectAllCheckbox").addEventListener("change", (e) => {
  const filterText = document.getElementById("filterInput").value.toLowerCase();
  const visible = allUsers.filter(
    (u) =>
      u.name.toLowerCase().includes(filterText) ||
      u.email.toLowerCase().includes(filterText),
  );

  visible.forEach((u) => {
    if (e.target.checked) selectedIds.add(u.id);
    else selectedIds.delete(u.id);
  });
  renderTable();
});

document.getElementById("filterInput").addEventListener("input", renderTable);

async function performBulkAction(endpoint, requireSelection = true) {
  const ids = Array.from(selectedIds);
  if (requireSelection && ids.length === 0) {
    showMessage("Please select at least one user using checkboxes.", "warning");
    return;
  }

  const data = await apiRequest(endpoint, {
    method: "POST",
    body: JSON.stringify({ ids }),
  });

  if (data) {
    showMessage(data.message, "success");
    selectedIds.clear();
    loadUsers();
  }
}

document
  .getElementById("btnBlock")
  .addEventListener("click", () => performBulkAction("/api/users/block"));
document
  .getElementById("btnUnblock")
  .addEventListener("click", () => performBulkAction("/api/users/unblock"));
document
  .getElementById("btnDelete")
  .addEventListener("click", () => performBulkAction("/api/users/delete"));
document
  .getElementById("btnDeleteUnverified")
  .addEventListener("click", () =>
    performBulkAction("/api/users/delete-unverified", false),
  );

document.getElementById("logoutBtn").addEventListener("click", () => {
  selectedIds.clear();
  showAuthScreen();
});
