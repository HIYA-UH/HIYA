const defaultFines = [
  { id: "fine-1", title: "Перевищення швидкості", number: "ШТ-882-104", date: "12 грудня 2026", amount: 1250, status: "unpaid" },
  { id: "fine-2", title: "Паркування у забороненому місці", number: "ШТ-881-447", date: "8 грудня 2026", amount: 850, status: "unpaid" },
  { id: "fine-3", title: "Проїзд на червоне світло", number: "ШТ-879-221", date: "29 листопада 2026", amount: 1600, status: "unpaid" }
];

const defaultDebts = [
  { id: "debt-1", title: "Податок на нерухомість", number: "БР-104-903", date: "До 31 грудня 2026", amount: 3400, status: "unpaid" },
  { id: "debt-2", title: "Комунальні послуги", number: "БР-103-618", date: "До 20 грудня 2026", amount: 2150, status: "unpaid" }
];

const state = {
  fines: JSON.parse(localStorage.getItem("rp-fines") || "null") || defaultFines,
  debts: JSON.parse(localStorage.getItem("rp-debt") || "null") || defaultDebts,
  licenses: [],
  roles: [],
  vehicles: [],
  players: [],
  registeredVehicles: [],
  paymentRequests: [],
  user: JSON.parse(localStorage.getItem("hiya-user") || "null")
};

const app = document.getElementById("app");
const backdrop = document.getElementById("modalBackdrop");
const modalContent = document.getElementById("modalContent");

const icons = {
  fine: '<svg viewBox="0 0 24 24"><path d="M7 3h10v18H7zM10 7h4M10 11h4M10 15h4"/></svg>',
  debt: '<svg viewBox="0 0 24 24"><path d="M4 7h16v12H4zM4 10h16M8 14h3"/></svg>',
  license: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M13 10h5M13 14h5"/></svg>'
};

async function loadLicenses() {
  try {
    const cacheBust = Date.now();
    const [licensesRes, rolesRes, vehiclesRes, playersRes, finesRes, requestsRes] = await Promise.all([
      fetch(`data/licenses.json?t=${cacheBust}`),
      fetch(`data/roles.json?t=${cacheBust}`),
      fetch(`data/vehicles.json?t=${cacheBust}`),
      fetch(`data/players.json?t=${cacheBust}`),
      fetch(`data/fines.json?t=${cacheBust}`),
      fetch(`data/payment_requests.json?t=${cacheBust}`)
    ]);
    state.licenses = await licensesRes.json();
    state.roles = await rolesRes.json();
    const vehicleData = await vehiclesRes.json();
    state.vehicles = Array.isArray(vehicleData) ? vehicleData : vehicleData.catalog || [];
    state.registeredVehicles = Array.isArray(vehicleData) ? [] : vehicleData.registered || [];
    const localVehicleData = JSON.parse(localStorage.getItem("hiya-vehicles-data") || "null");
    if (localVehicleData?.registered) state.registeredVehicles = [
      ...state.registeredVehicles,
      ...localVehicleData.registered.filter(item =>
        !state.registeredVehicles.some(existing =>
          existing.roblox === item.roblox && existing.plate === item.plate
        )
      )
    ];
    state.players = await playersRes.json();
    state.fines = await finesRes.json();
    state.paymentRequests = await requestsRes.json();
    const localPlayers = JSON.parse(localStorage.getItem("hiya-local-players") || "null");
    if (Array.isArray(localPlayers)) {
      localPlayers.forEach(player => {
        if (!state.players.some(item =>
          item.roblox.toLowerCase() === player.roblox.toLowerCase()
        )) state.players.push(player);
      });
    }
    syncCurrentUserFromJson();
  } catch (error) {
    state.licenses = [];
  }
  applyTheme();
  setupAuth();
  updateProfile();
  updateRoleNavigation();
  renderLocation();
}

function money(value) {
  return new Intl.NumberFormat("uk-UA").format(value) + " ₴";
}

function updateBadges() {
  document.getElementById("finesBadge").textContent = state.fines.filter(x => x.status !== "paid").length;
  document.getElementById("debtsBadge").textContent = state.debtList?.length ?? state.debts.filter(x => x.status !== "paid").length;
  const badge = document.getElementById("paymentRequestsBadge");
  if (badge) badge.textContent = state.paymentRequests.filter(x => x.status === "pending").length;
}

function hasRole(permission) {
  if (!state.user) return false;
  const role = state.roles.find(item => item.id === state.user.role);
  return role?.permissions.includes("all") || role?.permissions.includes(permission);
}

function syncCurrentUserFromJson() {
  if (!state.user?.roblox) return;
  const player = state.players.find(item =>
    item.roblox.toLowerCase() === state.user.roblox.toLowerCase()
  );
  if (!player) return;
  const changed = state.user.role !== player.role ||
    state.user.displayName !== player.displayName ||
    state.user.rpAge !== player.rpAge;
  state.user = { ...state.user, ...player };
  localStorage.setItem("hiya-user", JSON.stringify(state.user));
  if (changed) showToast("Роль або дані гравця оновлено з JSON");
}

function updateRoleNavigation() {
  document.querySelectorAll(".restricted-role").forEach(button => {
    button.hidden = !hasRole(button.dataset.requiredRole);
  });
}

function setView(view) {
  window.location.hash = view;
}

function navTo(view) {
  document.querySelectorAll("[data-view]").forEach(el => {
    if (el.classList.contains("nav-item")) el.classList.toggle("active", el.dataset.view === view);
  });
  if (view === "home") renderHome();
  if (view === "fines") renderPayments("fines");
  if (view === "debts") renderPayments("debts");
  if (view === "licenses") renderLicenses();
  if (view === "vehicles") renderVehicles();
  if (view === "registry" && hasRole("database")) renderRegistry();
  if (view === "admin" && hasRole("all")) renderAdmin();
  if (view === "payments" && (hasRole("fines") || hasRole("all"))) renderPaymentRequests();
  updateRoleNavigation();
  updateBadges();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderLocation() {
  const view = window.location.hash.slice(1) || "home";
  navTo(["home", "fines", "debts", "licenses", "vehicles", "registry", "admin", "payments"].includes(view) ? view : "home");
}

function renderHome() {
  const unpaidFines = state.fines.filter(x => x.status !== "paid");
  const unpaidDebts = state.debts.filter(x => x.status !== "paid");
  const finesTotal = unpaidFines.reduce((sum, x) => sum + x.amount, 0);
  const debtsTotal = unpaidDebts.reduce((sum, x) => sum + x.amount, 0);

  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">Особистий кабінет</p><h1>Вітаємо, ${state.user?.displayName?.split(" ")[0] || "громадянине"}</h1></div>
    </div>
    <section class="hero">
      <div>
        <h2>Державні послуги у ваших руках</h2>
        <p>Перевіряйте борги, сплачуйте штрафи та переглядайте свої ліцензії в одному місці.</p>
      </div>
      <div class="hero-stamp">УНІФІКОВАНА<br>СЛУЖБА RP</div>
    </section>
    <section class="stats">
      <article class="stat-card"><button type="button" data-view="fines">
        <span class="stat-label">Несплачені штрафи</span>
        <span class="stat-value">${money(finesTotal)}</span>
        <span class="stat-note warning">${unpaidFines.length} до сплати</span>
      </button></article>
      <article class="stat-card"><button type="button" data-view="debts">
        <span class="stat-label">Поточні борги</span>
        <span class="stat-value">${money(debtsTotal)}</span>
        <span class="stat-note warning">${unpaidDebts.length} рахунки</span>
      </button></article>
      <article class="stat-card"><button type="button" data-view="licenses">
        <span class="stat-label">Активні ліцензії</span>
        <span class="stat-value">${state.licenses.filter(x => x.status === "active").length}</span>
        <span class="stat-note">Усі ліцензії чинні</span>
      </button></article>
    </section>
    <h2 class="section-title">Популярні послуги</h2>
    <section class="actions">
      <button class="action-card" type="button" data-view="fines">
        <span class="action-icon">${icons.fine}</span><strong>Штрафи ПДР</strong><small>Переглянути та сплатити штрафи</small>
      </button>
      <button class="action-card" type="button" data-view="debts">
        <span class="action-icon">${icons.debt}</span><strong>Сплатити борг</strong><small>Податки, комунальні та інші платежі</small>
      </button>
      <button class="action-card" type="button" data-view="licenses">
        <span class="action-icon">${icons.license}</span><strong>Мої ліцензії</strong><small>Переглянути чинні дозволи</small>
      </button>
      <button class="action-card" type="button" data-view="vehicles">
        <span class="action-icon">${icons.license}</span><strong>Реєстрація авто</strong><small>Додати транспорт з Emergency Hamburg</small>
      </button>
    </section>`;
}

function renderPayments(type) {
  const isFines = type === "fines";
  const items = isFines ? state.fines : state.debts;
  const title = isFines ? "Штрафи" : "Борги";
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">${isFines ? "Порушення та платежі" : "Зобов’язання"}</p><h1>${title}</h1></div>
    </div>
    <div class="toolbar">
      <input class="search" id="searchInput" type="search" placeholder="Пошук за назвою або номером">
      <select class="filter" id="statusFilter"><option value="all">Усі статуси</option><option value="unpaid">До сплати</option><option value="pending">Очікує НПУ</option><option value="paid">Сплачено</option></select>
    </div>
    <div class="list" id="paymentList"></div>`;
  const list = document.getElementById("paymentList");
  const draw = () => {
    const query = document.getElementById("searchInput").value.trim().toLowerCase();
    const status = document.getElementById("statusFilter").value;
    const filtered = items.filter(item =>
      (status === "all" || item.status === status) &&
      (`${item.title} ${item.number}`).toLowerCase().includes(query)
    );
    list.innerHTML = filtered.length ? filtered.map(item => `
      <article class="item">
        <div class="item-icon">${isFines ? icons.fine : icons.debt}</div>
        <div class="item-name"><strong>${item.title}</strong><small>${item.number}</small></div>
        <div class="item-meta"><strong class="amount">${money(item.amount)}</strong><small>${item.date}</small></div>
        ${item.status === "paid"
          ? '<span class="status paid">Сплачено</span>'
          : item.status === "pending"
            ? '<span class="status">Очікує НПУ</span>'
            : `<button class="pay-button" type="button" data-pay="${item.id}" data-type="${type}">${isFines ? "Подаю заяву" : "Сплатити"}</button>`}
      </article>`).join("") : '<div class="item"><div></div><div class="item-name"><strong>Нічого не знайдено</strong><small>Спробуйте змінити фільтр</small></div></div>';
  };
  document.getElementById("searchInput").addEventListener("input", draw);
  document.getElementById("statusFilter").addEventListener("change", draw);
  draw();
}

function renderLicenses() {
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">Дозволи та документи</p><h1>Мої ліцензії</h1></div>
    </div>
    <div class="license-grid">
      ${state.licenses.length ? state.licenses.map(item => `
        <article class="license-card">
          <div class="license-banner"><h3>${item.name}</h3></div>
          <div class="license-body">
            <p>Власник</p><strong>${item.holder}</strong>
            <p>Номер ліцензії</p><strong>${item.number}</strong>
            <p>Дійсна до</p><strong>${formatDate(item.expires)}</strong>
            <p><span class="status active">Дійсна</span></p>
          </div>
        </article>`).join("") : '<div class="item"><div></div><div class="item-name"><strong>Ліцензії не знайдено</strong><small>Додайте записи до data/licenses.json</small></div></div>'}
    </div>`;
}

function renderVehicles() {
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">Emergency Hamburg</p><h1>Мої автомобілі</h1></div>
      <button class="pay-button" type="button" id="registerVehicleButton">+ Зареєструвати авто</button>
    </div>
    ${state.registeredVehicles.length ? `
      <h2 class="section-title">Зареєстрований транспорт</h2>
      <div class="registered-grid">${state.registeredVehicles.map((item, index) => `
        <article class="registered-card">
          <strong>${item.model}</strong>
          <small>Номер: ${item.plate}</small>
        </article>`).join("")}</div>` : ""}
    <h2 class="section-title">Транспорт Emergency Hamburg</h2>
    <div class="vehicle-grid">
      ${state.vehicles.map(item => `
        <article class="vehicle-card">
          <div>
            <span class="vehicle-icon">${icons.license}</span>
            <h3>${item.name}</h3>
            <p>${item.category}${item.gamepass ? " · Потрібен Gamepass" : ""}</p>
          </div>
          <strong>${item.price}</strong>
        </article>`).join("")}
    </div>`;

  document.getElementById("registerVehicleButton").onclick = openVehicleRegistration;
}

function renderRegistry() {
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">${hasRole("all") ? "Адміністрування бази" : "Закритий реєстр"}</p><h1>Зареєстровані гравці</h1></div>
      <input class="search" id="registrySearch" type="search" placeholder="Пошук за ім’ям або Roblox">
    </div>
    <div class="registry-list" id="registryList"></div>`;

  const draw = () => {
    const query = document.getElementById("registrySearch").value.trim().toLowerCase();
    const players = state.players.filter(player =>
      `${player.roblox} ${player.displayName}`.toLowerCase().includes(query)
    );
    document.getElementById("registryList").innerHTML = players.length ? players.map(player => {
      const role = state.roles.find(item => item.id === player.role);
      const licenses = state.licenses.filter(item =>
        item.roblox === player.roblox || item.holder === player.displayName
      );
      const vehicles = state.registeredVehicles.filter(item => item.roblox === player.roblox);
      return `
        <article class="registry-card">
          <div class="registry-player">
            <div class="avatar">${initialsFor(player.displayName || player.roblox)}</div>
            <div><strong>${player.displayName || player.roblox}</strong><small>@${player.roblox} · РП-вік: ${player.rpAge}</small></div>
            <span class="status active">${role?.name || "Громадянин"}</span>
          </div>
          <div class="registry-details">
            <div><small>Ліцензії (${licenses.length})</small><strong>${licenses.length ? licenses.map(item => item.name).join(", ") : "Немає"}</strong></div>
            <div><small>Автомобілі (${vehicles.length})</small><strong>${vehicles.length ? vehicles.map(item => `${item.model} · ${item.plate}`).join("<br>") : "Немає"}</strong></div>
          </div>
        </article>`;
    }).join("") : '<div class="empty-state">Гравців не знайдено</div>';
  };
  document.getElementById("registrySearch").addEventListener("input", draw);
  draw();
}

function renderPaymentRequests() {
  const localRequests = JSON.parse(localStorage.getItem("hiya-payment-requests") || "null");
  if (Array.isArray(localRequests)) {
    localRequests.forEach(request => {
      if (!state.paymentRequests.some(item => item.id === request.id)) {
        state.paymentRequests.push(request);
      }
    });
  }
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">НПУ · Підтвердження</p><h1>Заявки на оплату штрафів</h1></div>
    </div>
    <div class="registry-list" id="paymentRequestList"></div>`;

  const requests = state.paymentRequests.filter(item => item.status === "pending");
  document.getElementById("paymentRequestList").innerHTML = requests.length ? requests.map(request => {
    const fine = state.fines.find(item => item.id === request.fineId);
    const player = state.players.find(item => item.roblox.toLowerCase() === request.roblox.toLowerCase());
    return `
      <article class="registry-card">
        <div class="registry-player">
          <div class="avatar">${initialsFor(player?.displayName || request.roblox)}</div>
          <div><strong>${player?.displayName || request.roblox}</strong><small>@${request.roblox} · ${fine?.number || request.fineNumber}</small></div>
          <span class="status">${money(request.amount)}</span>
        </div>
        <div class="modal-actions" style="margin-top:14px">
          <button class="secondary" type="button" data-reject-payment="${request.id}">Відхилити</button>
          <button class="primary" type="button" data-confirm-payment="${request.id}">Оплату отримано</button>
        </div>
      </article>`;
  }).join("") : '<div class="empty-state">Немає заявок для підтвердження</div>';

  document.querySelectorAll("[data-confirm-payment]").forEach(button => {
    button.onclick = () => confirmPaymentRequest(button.dataset.confirmPayment);
  });
  document.querySelectorAll("[data-reject-payment]").forEach(button => {
    button.onclick = () => rejectPaymentRequest(button.dataset.rejectPayment);
  });
  updateBadges();
}

function confirmPaymentRequest(requestId) {
  fetch("/api/payment-confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId, confirmer: state.user?.roblox || "" })
  }).then(response => response.json()).then(result => {
    state.paymentRequests = result.requests;
    state.fines = result.fines;
    renderPaymentRequests();
    showToast("Оплату підтверджено");
  }).catch(() => showToast("Не вдалося підтвердити оплату"));
}

function rejectPaymentRequest(requestId) {
  const request = state.paymentRequests.find(item => item.id === requestId);
  if (!request) return;
  request.status = "cancelled";
  const fine = state.fines.find(item => item.id === request.fineId);
  if (fine) fine.status = "unpaid";
  localStorage.setItem("hiya-payment-requests", JSON.stringify(state.paymentRequests));
  renderPaymentRequests();
  showToast("Заявку відхилено");
}

function initialsFor(name) {
  return name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase();
}

function exportPlayersJson() {
  const content = JSON.stringify(state.players, null, 2) + "\n";
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "players.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Завантажено оновлений players.json");
}

function renderAdmin() {
  app.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">Адміністратор</p><h1>Керування ролями</h1></div>
      <button class="pay-button" type="button" id="exportPlayersButton">Експорт players.json</button>
    </div>
    <div class="admin-list">
      ${state.players.map(player => `
        <article class="admin-row">
          <div><strong>${player.displayName || player.roblox}</strong><small>@${player.roblox}</small></div>
          <select class="filter role-select" data-role-roblox="${player.roblox}">
            ${state.roles.map(role => `<option value="${role.id}" ${player.role === role.id ? "selected" : ""}>${role.name}</option>`).join("")}
          </select>
        </article>`).join("") || '<div class="empty-state">Додайте гравців у data/players.json або через реєстрацію</div>'}
    </div>`;

  document.getElementById("exportPlayersButton").onclick = exportPlayersJson;
  document.querySelectorAll(".role-select").forEach(select => {
    select.onchange = () => {
      fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roblox: select.dataset.roleRoblox, role: select.value })
      }).then(response => response.json()).then(result => {
        state.players = result.players;
        if (state.user?.roblox === select.dataset.roleRoblox) {
          state.user.role = select.value;
          localStorage.setItem("hiya-user", JSON.stringify(state.user));
          updateProfile();
          updateRoleNavigation();
        }
        showToast("Роль оновлено у players.json");
      }).catch(() => {
        const player = state.players.find(item => item.roblox === select.dataset.roleRoblox);
        if (player) player.role = select.value;
        localStorage.setItem("hiya-local-players", JSON.stringify(state.players));
        if (state.user?.roblox === select.dataset.roleRoblox) {
          state.user.role = select.value;
          localStorage.setItem("hiya-user", JSON.stringify(state.user));
          updateProfile();
          updateRoleNavigation();
        }
        showToast("Роль збережено локально");
      });
    };
  });
}

function openVehicleRegistration() {
  modalContent.innerHTML = `
    <p class="eyebrow">Emergency Hamburg</p>
    <h2 id="modalTitle">Реєстрація автомобіля</h2>
    <p>Транспорт можна реєструвати лише з гри Emergency Hamburg у Roblox.</p>
    <form id="vehicleForm" class="auth-form">
      <label>Модель автомобіля
        <select class="filter" name="model" required>
          <option value="">Оберіть модель</option>
          ${state.vehicles.map(item => `<option value="${item.name}">${item.name}</option>`).join("")}
        </select>
      </label>
      <label>Реєстраційний номер<input name="plate" placeholder="HH-RP 1024" maxlength="15" required></label>
      <div class="modal-actions">
        <button class="secondary" type="button" id="cancelVehicle">Скасувати</button>
        <button class="primary" type="submit">Зареєструвати</button>
      </div>
    </form>`;
  backdrop.hidden = false;
  document.getElementById("cancelVehicle").onclick = closeModal;
  document.getElementById("vehicleForm").onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const model = data.get("model").trim();
    const plate = data.get("plate").trim().toUpperCase();
    if (!model || !plate) return;
    fetch("/api/vehicles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roblox: state.user?.roblox || "", model, plate, game: "Emergency Hamburg" })
    }).then(response => response.json()).then(result => {
      state.registeredVehicles = result.registered;
      closeModal();
      renderVehicles();
      showToast("Автомобіль зареєстровано в vehicles.json");
    }).catch(() => {
      const vehicleData = JSON.parse(localStorage.getItem("hiya-vehicles-data") || "null");
      const fallback = vehicleData || { catalog: state.vehicles, registered: state.registeredVehicles };
      fallback.registered = [...(fallback.registered || []), {
        roblox: state.user?.roblox || "",
        model,
        plate,
        game: "Emergency Hamburg",
        registeredAt: new Date().toISOString().slice(0, 10)
      }];
      localStorage.setItem("hiya-vehicles-data", JSON.stringify(fallback));
      state.registeredVehicles = fallback.registered;
      closeModal();
      renderVehicles();
      showToast("Автомобіль збережено локально; для JSON використовуйте сервер");
    });
  };
}

function setupAuth() {
  const authScreen = document.getElementById("authScreen");
  document.querySelectorAll("[data-auth-tab]").forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll("[data-auth-tab]").forEach(x => x.classList.toggle("active", x === tab));
      document.getElementById("loginForm").hidden = tab.dataset.authTab !== "login";
      document.getElementById("registerForm").hidden = tab.dataset.authTab !== "register";
    };
  });

  document.getElementById("loginForm").onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const roblox = data.get("roblox").trim();
    const password = data.get("password");
    if (!roblox || password.length < 8) return;
    if (location.hostname.includes("github.io")) {
      showToast("Вхід доступний лише на захищеному локальному сервері");
      return;
    }
    fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ roblox, password })
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Помилка входу");
      state.user = result.user;
      localStorage.setItem("hiya-user", JSON.stringify(state.user));
      authScreen.classList.add("hidden");
      updateProfile();
      updateRoleNavigation();
      renderLocation();
      showToast("Вхід виконано");
    }).catch(error => showToast(error.message || "Невірні дані входу"));
  };

  document.getElementById("registerForm").onsubmit = event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const roblox = data.get("roblox").trim();
    const displayName = data.get("displayName").trim();
    const rpAge = Number(data.get("rpAge"));
    const password = data.get("password");
    if (!/^[A-Za-z0-9_]{3,20}$/.test(roblox) || displayName.length < 2 || rpAge < 16 || password.length < 8) return;
    if (location.hostname.includes("github.io")) {
      showToast("Реєстрація доступна лише на захищеному сервері");
      return;
    }
    state.user = { roblox, displayName, rpAge, role: "citizen", password, createdAt: new Date().toISOString().slice(0, 10) };
    fetch("/api/players", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.user)
    }).then(async response => {
      if (!response.ok) throw new Error("local-api-unavailable");
      return response.json();
    }).then(result => {
      state.players = result.players;
      localStorage.setItem("hiya-user", JSON.stringify(state.user));
      authScreen.classList.add("hidden");
      updateProfile();
      updateRoleNavigation();
      renderLocation();
      showToast("Гравця додано до players.json");
    }).catch(error => showToast(error.message || "Не вдалося зареєструвати гравця"));
  };

  if (location.hostname.includes("github.io")) {
    state.user = null;
    localStorage.removeItem("hiya-user");
  } else {
    fetch("/api/session", { credentials: "same-origin" })
      .then(response => response.json())
      .then(result => {
        if (result.user) {
          state.user = result.user;
          localStorage.setItem("hiya-user", JSON.stringify(state.user));
          authScreen.classList.add("hidden");
          updateProfile();
          updateRoleNavigation();
          renderLocation();
        } else {
          state.user = null;
          localStorage.removeItem("hiya-user");
        }
      })
      .catch(() => {});
  }
}

function updateProfile() {
  if (!state.user) return;
  const initials = state.user.displayName
    ? state.user.displayName.split(" ").map(x => x[0]).join("").slice(0, 2).toUpperCase()
    : state.user.roblox.slice(0, 2).toUpperCase();
  document.getElementById("profileAvatar").textContent = initials;
  document.getElementById("profileName").textContent = state.user.displayName || state.user.roblox;
  const role = state.roles.find(x => x.id === state.user.role);
  document.getElementById("profileRole").textContent = role?.name || "Громадянин RP";
}

function applyTheme() {
  const dark = localStorage.getItem("hiya-theme") === "dark";
  document.body.classList.toggle("dark", dark);
}

function formatDate(date) {
  return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" }).format(new Date(date));
}

function openPayment(id, type) {
  const items = type === "fines" ? state.fines : state.debts;
  const item = items.find(x => x.id === id);
  if (!item) return;
  const fineFlow = type === "fines";
  modalContent.innerHTML = `
    <p class="eyebrow">${fineFlow ? "Оплата в Emergency Hamburg" : "Оплата"}</p>
    <h2 id="modalTitle">${item.title}</h2>
    <p>Рахунок ${item.number}</p>
    ${fineFlow ? '<p>Спочатку сплатіть точну суму працівнику НПУ в грі. Після отримання коштів працівник підтвердить оплату на сайті.</p>' : ""}
    <div class="modal-summary"><span>До сплати</span><strong>${money(item.amount)}</strong></div>
    <div class="modal-actions">
      <button class="secondary" type="button" id="cancelPayment">Скасувати</button>
      <button class="primary" type="button" id="confirmPayment">${fineFlow ? "Створити заяву" : "Сплатити"}</button>
    </div>`;
  backdrop.hidden = false;
  document.getElementById("cancelPayment").onclick = closeModal;
  document.getElementById("confirmPayment").onclick = () => {
    if (fineFlow) {
      if (!state.user) {
        showToast("Для заявки потрібно увійти");
        return;
      }
      fetch("/api/payment-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fineId: item.id, roblox: state.user.roblox })
      }).then(response => response.json()).then(result => {
        state.paymentRequests = result.requests;
        item.status = "pending";
        closeModal();
        navTo("fines");
        showToast("Заяву очікує підтвердження працівника НПУ");
      }).catch(() => {
        state.paymentRequests.push({
          id: `pay-${Date.now()}`,
          fineId: item.id,
          fineNumber: item.number,
          roblox: state.user.roblox,
          amount: item.amount,
          status: "pending",
          createdAt: new Date().toISOString().slice(0, 10)
        });
        localStorage.setItem("hiya-payment-requests", JSON.stringify(state.paymentRequests));
        item.status = "pending";
        closeModal();
        navTo("fines");
        showToast("Заявка збережена локально");
      });
      return;
    }
    item.status = "paid";
    localStorage.setItem(type === "fines" ? "rp-fines" : "rp-debt", JSON.stringify(items));
    closeModal();
    navTo(type);
    showToast("Оплату успішно проведено");
  };
}

function closeModal() { backdrop.hidden = true; }
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

document.addEventListener("click", event => {
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) {
    event.preventDefault();
    setView(viewButton.dataset.view);
  }
  const payButton = event.target.closest("[data-pay]");
  if (payButton) openPayment(payButton.dataset.pay, payButton.dataset.type);
});
window.addEventListener("hashchange", renderLocation);
document.getElementById("modalClose").addEventListener("click", closeModal);
backdrop.addEventListener("click", event => { if (event.target === backdrop) closeModal(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeModal(); });

document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("hiya-theme", document.body.classList.contains("dark") ? "dark" : "light");
});

document.getElementById("profileButton").addEventListener("click", () => {
  showToast(state.user ? `${state.user.roblox} · РП-вік: ${state.user.rpAge || "не вказано"}` : "Увійдіть до HIYA");
});

loadLicenses();
