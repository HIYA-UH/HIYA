const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const port = Number(process.env.PORT || 4173);

function sendJson(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(value));
}

function readJson(fileName) {
  return JSON.parse(fs.readFileSync(path.join(dataRoot, fileName), "utf8"));
}

function writeJson(fileName, value) {
  fs.writeFileSync(path.join(dataRoot, fileName), JSON.stringify(value, null, 2) + "\n", "utf8");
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
  if (request.method === "POST" && pathname === "/api/players") {
    const player = await readBody(request);
    if (!player.roblox || !player.displayName) return sendJson(response, 400, { error: "Потрібні roblox та displayName" });
    const players = readJson("players.json");
    const exists = players.some(item => item.roblox.toLowerCase() === player.roblox.toLowerCase());
    if (!exists) {
      players.push({
        roblox: player.roblox.trim(),
        displayName: player.displayName.trim(),
        rpAge: Number(player.rpAge),
        role: "citizen",
        createdAt: player.createdAt || new Date().toISOString().slice(0, 10)
      });
      writeJson("players.json", players);
    }
    return sendJson(response, 200, { players });
  }

  if (request.method === "POST" && pathname === "/api/vehicles") {
    const vehicle = await readBody(request);
    if (!vehicle.model || !vehicle.plate) return sendJson(response, 400, { error: "Потрібні модель і номер" });
    const data = readJson("vehicles.json");
    data.registered = data.registered || [];
    data.registered.push({
      roblox: String(vehicle.roblox || "").trim(),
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
    if (!payment.fineId || !payment.roblox) {
      return sendJson(response, 400, { error: "Потрібні fineId та roblox" });
    }
    const fines = readJson("fines.json");
    const fine = fines.find(item => item.id === payment.fineId);
    if (!fine) return sendJson(response, 404, { error: "Штраф не знайдено" });
    if (fine.status === "paid") return sendJson(response, 400, { error: "Штраф уже сплачено" });

    const requests = readJson("payment_requests.json");
    const existing = requests.find(item =>
      item.fineId === payment.fineId &&
      item.roblox.toLowerCase() === payment.roblox.toLowerCase() &&
      item.status === "pending"
    );
    if (existing) return sendJson(response, 200, { requests });

    fine.status = "pending";
    const newRequest = {
      id: `pay-${Date.now()}`,
      fineId: fine.id,
      fineNumber: fine.number,
      roblox: payment.roblox.trim(),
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
    if (!confirmation.requestId || !confirmation.confirmer) {
      return sendJson(response, 400, { error: "Потрібні requestId та confirmer" });
    }
    const requests = readJson("payment_requests.json");
    const paymentRequest = requests.find(item => item.id === confirmation.requestId);
    if (!paymentRequest) return sendJson(response, 404, { error: "Заявку не знайдено" });
    if (paymentRequest.status !== "pending") return sendJson(response, 400, { error: "Заявка вже опрацьована" });

    paymentRequest.status = "confirmed";
    paymentRequest.confirmedBy = confirmation.confirmer.trim();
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
    response.writeHead(200, { "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream" });
    response.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`HIYA available at http://127.0.0.1:${port}`);
});
