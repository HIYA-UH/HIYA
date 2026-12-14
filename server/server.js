const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const port = Number(process.env.PORT || 4173);
const sessions = new Map();
const sessionSecret = process.env.HIYA_SESSION_SECRET || crypto.randomBytes(32).toString("hex");

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, account) {
  if (!account?.salt || !account?.passwordHash) return false;
  const candidate = crypto.pbkdf2Sync(password, account.salt, 120000, 32, "sha256").toString("hex");
  return crypto.timingSafeEqual(Buffer.from(candidate, "hex"), Buffer.from(account.passwordHash, "hex"));
}

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie || "").split(";").map(part => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function getSession(request) {
  const sessionId = parseCookies(request).hiya_session;
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return session;
}

function requireRole(request, roles) {
  const session = getSession(request);
  if (!session) return null;
  if (!roles.includes(session.role)) return null;
  return session;
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'"
  });
  response.end(JSON.stringify(value));
}

function readJson(fileName) {
  return JSON.parse(fs.readFileSync(path.join(dataRoot, fileName), "utf8"));
}

function writeJson(fileName, value) {
  fs.writeFileSync(path.join(dataRoot, fileName), JSON.stringify(value, null, 2) + "\n", "utf8");
}

const authFile = path.join(root, "auth.json");

function readAuth() {
  if (!fs.existsSync(authFile)) return {};
  return JSON.parse(fs.readFileSync(authFile, "utf8"));
}

function writeAuth(value) {
  fs.writeFileSync(authFile, JSON.stringify(value, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) reject(new Error("Payload too large"));
    });
    request.on("end", () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch (error) { reject(error); }
    });
  });
}

async function handleApi(request, response, pathname) {
  const origin = request.headers.origin;
  if (origin) {
    const allowedOrigin = `http://127.0.0.1:${port}`;
    if (origin !== allowedOrigin && origin !== `http://localhost:${port}`) {
      return sendJson(response, 403, { error: "Forbidden origin" });
    }
  }

  if (request.method === "GET" && pathname === "/api/session") {
    const session = getSession(request);
    return sendJson(response, 200, {
      user: session ? { roblox: session.roblox, displayName: session.displayName, role: session.role } : null
    });
  }

  if (request.method === "POST" && pathname === "/api/logout") {
    const cookies = parseCookies(request);
    if (cookies.hiya_session) sessions.delete(cookies.hiya_session);
    response.writeHead(200, {
      "Set-Cookie": "hiya_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    return response.end(JSON.stringify({ ok: true }));
  }

  if (request.method === "POST" && pathname === "/api/login") {
    const login = await readBody(request);
    const roblox = typeof login.roblox === "string" ? login.roblox.trim() : "";
    const password = typeof login.password === "string" ? login.password : "";
    if (!roblox || password.length < 8) return sendJson(response, 400, { error: "Некоректні дані входу" });
    const players = readJson("players.json");
    const player = players.find(item => item.roblox.toLowerCase() === roblox.toLowerCase());
    const auth = readAuth();
    let authenticated = player && verifyPassword(password, auth[roblox.toLowerCase()]?.account);
    if (!authenticated && player?.role === "npu" && process.env.HIYA_NPU_USERNAME?.toLowerCase() === roblox.toLowerCase()) {
      authenticated = password === process.env.HIYA_NPU_PASSWORD;
    }
    if (!authenticated && player?.role === "admin" && process.env.HIYA_ADMIN_USERNAME?.toLowerCase() === roblox.toLowerCase()) {
      authenticated = password === process.env.HIYA_ADMIN_PASSWORD;
    }
    if (!authenticated) return sendJson(response, 401, { error: "Невірні дані входу" });
    const sessionId = crypto.randomBytes(32).toString("hex");
    sessions.set(sessionId, {
      roblox: player.roblox,
      displayName: player.displayName,
      role: player.role,
      expiresAt: Date.now() + 8 * 60 * 60 * 1000
    });
    response.writeHead(200, {
      "Set-Cookie": `hiya_session=${sessionId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    return response.end(JSON.stringify({ user: { roblox: player.roblox, displayName: player.displayName, role: player.role } }));
  }

  if (request.method === "POST" && pathname === "/api/players") {
    const player = await readBody(request);
    if (typeof player.roblox !== "string" || !/^[A-Za-z0-9_]{3,20}$/.test(player.roblox.trim())) {
      return sendJson(response, 400, { error: "Некоректний Roblox username" });
    }
    if (typeof player.displayName !== "string" || player.displayName.trim().length < 2 || player.displayName.trim().length > 60 || /[<>]/.test(player.displayName)) {
      return sendJson(response, 400, { error: "Некоректне ім’я" });
    }
    if (typeof player.password !== "string" || player.password.length < 8 || player.password.length > 128) {
      return sendJson(response, 400, { error: "Пароль має містити 8-128 символів" });
    }
    const rpAge = Number(player.rpAge);
    if (!Number.isInteger(rpAge) || rpAge < 16 || rpAge > 100) {
      return sendJson(response, 400, { error: "Некоректний РП-вік" });
    }
    const players = readJson("players.json");
    const exists = players.some(item => item.roblox.toLowerCase() === player.roblox.toLowerCase());
    if (!exists) {
      const passwordData = hashPassword(player.password);
      players.push({
        roblox: player.roblox.trim(),
        displayName: player.displayName.trim(),
        rpAge,
        role: "citizen",
        createdAt: new Date().toISOString().slice(0, 10)
      });
      writeJson("players.json", players);
      const auth = readAuth();
      auth[player.roblox.toLowerCase()] = {
        account: {
          salt: passwordData.salt,
          passwordHash: passwordData.hash
        }
      };
      writeAuth(auth);
    }
    return sendJson(response, 200, { players });
  }

  if (request.method === "POST" && pathname === "/api/vehicles") {
    const vehicle = await readBody(request);
    const session = getSession(request);
    if (!session) return sendJson(response, 401, { error: "Потрібен вхід" });
    if (typeof vehicle.model !== "string" || vehicle.model.length > 100 ||
      typeof vehicle.plate !== "string" || !/^[A-Z0-9 -]{4,15}$/i.test(vehicle.plate.trim())) {
      return sendJson(response, 400, { error: "Потрібні коректні модель і номер" });
    }
    const data = readJson("vehicles.json");
    data.registered = data.registered || [];
    data.registered.push({
      roblox: session.roblox,
      model: vehicle.model.trim(),
      plate: vehicle.plate.trim().toUpperCase(),
      game: "Emergency Hamburg",
      registeredAt: new Date().toISOString().slice(0, 10)
    });
    writeJson("vehicles.json", data);
    return sendJson(response, 200, { registered: data.registered });
  }

  if (request.method === "POST" && pathname === "/api/roles") {
    const update = await readBody(request);
    if (!requireRole(request, ["admin"])) return sendJson(response, 403, { error: "Потрібна роль адміна" });
    if (!update.roblox || !["citizen", "npu", "sbu", "admin"].includes(update.role)) {
      return sendJson(response, 400, { error: "Некоректна роль або гравець" });
    }
    const players = readJson("players.json");
    const player = players.find(item => item.roblox.toLowerCase() === update.roblox.toLowerCase());
    if (!player) return sendJson(response, 404, { error: "Гравця не знайдено" });
    player.role = update.role;
    writeJson("players.json", players);
    return sendJson(response, 200, { players });
  }

  if (request.method === "POST" && pathname === "/api/payment-requests") {
    const payment = await readBody(request);
    const session = getSession(request);
    if (!session) return sendJson(response, 401, { error: "Потрібен вхід" });
    if (!payment.fineId) return sendJson(response, 400, { error: "Потрібен fineId" });
    const fines = readJson("fines.json");
    const fine = fines.find(item => item.id === payment.fineId);
    if (!fine) return sendJson(response, 404, { error: "Штраф не знайдено" });
    if (fine.status === "paid") return sendJson(response, 400, { error: "Штраф уже сплачено" });

    const requests = readJson("payment_requests.json");
    const existing = requests.find(item =>
      item.fineId === payment.fineId &&
      item.roblox.toLowerCase() === session.roblox.toLowerCase() &&
      item.status === "pending"
    );
    if (existing) return sendJson(response, 200, { requests });

    fine.status = "pending";
    const newRequest = {
      id: `pay-${Date.now()}`,
      fineId: fine.id,
      fineNumber: fine.number,
      roblox: session.roblox,
      amount: fine.amount,
      status: "pending",
      createdAt: new Date().toISOString().slice(0, 10),
      confirmedBy: null,
      confirmedAt: null
    };
    requests.push(newRequest);
    writeJson("fines.json", fines);
    writeJson("payment_requests.json", requests);
    return sendJson(response, 200, { requests });
  }

  if (request.method === "POST" && pathname === "/api/payment-confirm") {
    const confirmation = await readBody(request);
    const session = requireRole(request, ["npu", "admin"]);
    if (!session) return sendJson(response, 403, { error: "Потрібна роль НПУ або адміна" });
    if (!confirmation.requestId) {
      return sendJson(response, 400, { error: "Потрібен requestId" });
    }
    const requests = readJson("payment_requests.json");
    const paymentRequest = requests.find(item => item.id === confirmation.requestId);
    if (!paymentRequest) return sendJson(response, 404, { error: "Заявку не знайдено" });
    if (paymentRequest.status !== "pending") return sendJson(response, 400, { error: "Заявка вже опрацьована" });

    paymentRequest.status = "confirmed";
    paymentRequest.confirmedBy = session.roblox;
    paymentRequest.confirmedAt = new Date().toISOString();
    const fines = readJson("fines.json");
    const fine = fines.find(item => item.id === paymentRequest.fineId);
    if (fine) {
      fine.status = "paid";
      fine.paidAt = paymentRequest.confirmedAt;
      fine.confirmedBy = paymentRequest.confirmedBy;
    }
    writeJson("payment_requests.json", requests);
    writeJson("fines.json", fines);
    return sendJson(response, 200, { requests, fines });
  }

  return sendJson(response, 404, { error: "API endpoint не знайдено" });
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    try { await handleApi(request, response, url.pathname); }
    catch (error) { sendJson(response, 500, { error: "Помилка сервера", detail: error.message }); }
    return;
  }

  const requestedPath = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
  const filePath = path.resolve(root, requestedPath);
  if (!filePath.startsWith(root + path.sep)) {
    response.writeHead(403).end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500).end(error.code === "ENOENT" ? "Not found" : "Server error");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'"
    });
    response.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`HIYA available at http://127.0.0.1:${port}`);
});
