const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const fs = require("fs");

const { MongoClient } = require("mongodb");
const MONGODB_URI = String(process.env.MONGODB_URI || "").trim();
const MONGODB_DB = String(process.env.MONGODB_DB || "badnaam_pos").trim();
let mongoCollection = null;
let mongoSaveTimer = null;

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);

app.disable("x-powered-by");

const PORT = Number(process.env.PORT) || 5000;
const DEFAULT_OWNER_PIN = String(process.env.OWNER_PIN || "1234").trim();
const DEFAULT_WAITER_PIN = String(process.env.WAITER_PIN || "1111").trim();
const DEFAULT_DEVELOPER_PIN = String(process.env.DEVELOPER_PIN || "9999").trim();

const configuredOrigins = String(process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (configuredOrigins.length > 0) {
    return configuredOrigins.includes(origin);
  }
  return true;
}

const io = new Server(server, {
  cors: {
    origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    methods: ["GET", "POST", "PATCH", "DELETE"]
  }
});

app.use(
  helmet({
    crossOriginOpenerPolicy: false,
    crossOriginEmbedderPolicy: false,
    originAgentCluster: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https://api.qrserver.com"],
        connectSrc: ["'self'", "ws:", "wss:", "http:", "https:"],
        upgradeInsecureRequests: null
      }
    }
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      if (isOriginAllowed(origin)) return cb(null, true);
      return cb(new Error("CORS origin not allowed"));
    }
  })
);

app.use(express.json({ limit: "64kb" }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Please wait a moment." }
});

const orderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many order attempts. Please wait a minute." }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again later." }
});

app.use("/api", apiLimiter);

app.use((req, res, next) => {
  if (req.path.includes("store-data") || req.path.startsWith("/server")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  next();
});

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

app.get("/api/network-info", (req, res) => {
  const lanIp = getLocalLanIp();
  res.json({
    port: PORT,
    lanIp,
    suggestedBaseUrl: lanIp ? `http://${lanIp}:${PORT}` : `http://localhost:${PORT}`
  });
});

const DATA_FILE = path.join(__dirname, "store-data.json");
const DEFAULT_TABLE_COUNT = 6;

const defaultCategories = ["Starter", "Main Course", "Breads", "Rice", "Beverages"];

const defaultMenu = [
  { id: 1, name: "Paneer Tikka", foodType: "veg", hasHalf: true, halfPrice: 100, hasMedium: false, mediumPrice: null, fullPrice: 180, category: "Starter", available: true },
  { id: 2, name: "Chicken Tikka", foodType: "nonveg", hasHalf: true, halfPrice: 130, hasMedium: false, mediumPrice: null, fullPrice: 230, category: "Starter", available: true },
  { id: 3, name: "Crispy Corn", foodType: "veg", hasHalf: true, halfPrice: 80, hasMedium: true, mediumPrice: 110, fullPrice: 140, category: "Starter", available: true },
  { id: 4, name: "Dal Makhani", foodType: "veg", hasHalf: true, halfPrice: 100, hasMedium: false, mediumPrice: null, fullPrice: 160, category: "Main Course", available: true },
  { id: 5, name: "Kadhai Paneer", foodType: "veg", hasHalf: true, halfPrice: 120, hasMedium: true, mediumPrice: 165, fullPrice: 210, category: "Main Course", available: true },
  { id: 6, name: "Butter Chicken", foodType: "nonveg", hasHalf: true, halfPrice: 150, hasMedium: true, mediumPrice: 210, fullPrice: 270, category: "Main Course", available: true },
  { id: 7, name: "Butter Naan", foodType: "veg", hasHalf: false, halfPrice: null, hasMedium: false, mediumPrice: null, fullPrice: 40, category: "Breads", available: true },
  { id: 8, name: "Tandoori Roti", foodType: "veg", hasHalf: false, halfPrice: null, hasMedium: false, mediumPrice: null, fullPrice: 20, category: "Breads", available: true },
  { id: 9, name: "Veg Biryani", foodType: "veg", hasHalf: true, halfPrice: 100, hasMedium: true, mediumPrice: 135, fullPrice: 170, category: "Rice", available: true },
  { id: 10, name: "Chicken Biryani", foodType: "nonveg", hasHalf: true, halfPrice: 120, hasMedium: true, mediumPrice: 160, fullPrice: 210, category: "Rice", available: true },
  { id: 11, name: "Cold Drink", foodType: "veg", hasHalf: false, halfPrice: null, hasMedium: false, mediumPrice: null, fullPrice: 45, category: "Beverages", available: true },
  { id: 12, name: "Masala Chaas", foodType: "veg", hasHalf: false, halfPrice: null, hasMedium: false, mediumPrice: null, fullPrice: 50, category: "Beverages", available: true }
];

function getTodayDateStr() {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffset);
  return ist.toISOString().slice(0, 10);
}

function cleanText(val, maxLen = 80) {
  return String(val || "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .trim()
    .slice(0, maxLen);
}

function positiveInt(val, max = 100000) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0 || n > max) return null;
  return Math.round(n);
}

function inferFoodTypeFromName(name) {
  const lower = String(name || "").toLowerCase();
  const nonVegKeywords = ["chicken", "mutton", "fish", "prawn", "shrimp", "egg", "keema", "kebab", "seekh", "rogan"];
  return nonVegKeywords.some((kw) => lower.includes(kw)) ? "nonveg" : "veg";
}

function normalizeFoodType(rawType, dishName = "") {
  const val = String(rawType || "").toLowerCase().trim();
  if (val === "nonveg" || val === "non-veg" || val === "non veg") return "nonveg";
  if (val === "veg" || val === "vegetarian") return "veg";
  return inferFoodTypeFromName(dishName);
}

function normalizeMenuItem(raw) {
  const hasHalf = typeof raw.hasHalf === "boolean" ? raw.hasHalf : raw.portionMode === "half_full";
  const hasMedium = typeof raw.hasMedium === "boolean" ? raw.hasMedium : false;
  const fullPrice = Number(raw.fullPrice ?? raw.price ?? 0);
  const rawHalf = raw.halfPrice !== undefined && raw.halfPrice !== null && raw.halfPrice !== "" ? Number(raw.halfPrice) : null;
  const rawMedium = raw.mediumPrice !== undefined && raw.mediumPrice !== null && raw.mediumPrice !== "" ? Number(raw.mediumPrice) : null;
  const halfPrice = hasHalf && rawHalf && rawHalf > 0 ? Math.round(rawHalf) : null;
  const mediumPrice = hasMedium && rawMedium && rawMedium > 0 ? Math.round(rawMedium) : null;
  const dishName = cleanText(raw.name, 80);

  return {
    id: Number(raw.id) || Date.now(),
    name: dishName,
    foodType: normalizeFoodType(raw.foodType, dishName),
    hasHalf: Boolean(hasHalf && halfPrice),
    halfPrice,
    hasMedium: Boolean(hasMedium && mediumPrice),
    mediumPrice,
    fullPrice: Math.round(fullPrice),
    category: cleanText(raw.category || "General", 40) || "General",
    available: typeof raw.available === "boolean" ? raw.available : true
  };
}

function generatePin() {
  return String(crypto.randomInt(1000, 10000));
}

function generateSessionId() {
  return "SES-" + crypto.randomBytes(8).toString("hex");
}

function makeFreshTable(tableNo, timedOutDevices = []) {
  return {
    tableNo,
    status: "free",
    bookedBy: null,
    pinActive: false,
    pin: null,
    sessionId: null,
    activeDeviceToken: null,
    timedOutDevices,
    orders: [],
    total: 0
  };
}

function createDefaultState() {
  const tables = {};
  for (let i = 1; i <= DEFAULT_TABLE_COUNT; i++) {
    tables[i] = makeFreshTable(i, []);
  }
  return {
    tableCount: DEFAULT_TABLE_COUNT,
    security: {
      ownerPin: DEFAULT_OWNER_PIN,
      developerPin: DEFAULT_DEVELOPER_PIN,
      waiterSessions: []
    },
    geoSettings: { enabled: true, lat: null, lng: null, maxDistanceMeters: 50 },
    tables,
    categories: [...defaultCategories],
    menu: defaultMenu,
    history: [],
    expenses: []
  };
}

function loadState() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
      if (parsed && parsed.tables && Array.isArray(parsed.menu)) {
        const existingKeys = Object.keys(parsed.tables).map(Number).filter((n) => n >= 1);
        const maxExisting = existingKeys.length > 0 ? Math.max(...existingKeys) : DEFAULT_TABLE_COUNT;
        const resolvedCount = Math.max(DEFAULT_TABLE_COUNT, Number(parsed.tableCount) || maxExisting);
        const cleanTables = {};
        for (let i = 1; i <= resolvedCount; i++) {
          if (!parsed.tables[i]) {
            cleanTables[i] = makeFreshTable(i, []);
          } else {
            const t = parsed.tables[i];
            if (typeof t.pinActive !== "boolean") t.pinActive = Boolean(t.pin);
            if (!Array.isArray(t.timedOutDevices)) t.timedOutDevices = [];
            if (!("activeDeviceToken" in t)) t.activeDeviceToken = null;
            if (!("bookedBy" in t)) t.bookedBy = null;
            t.tableNo = i;
            cleanTables[i] = t;
          }
        }
        const normalizedMenu = parsed.menu.map(normalizeMenuItem);
        const catSet = new Set([
          ...(Array.isArray(parsed.categories) ? parsed.categories.map((c) => cleanText(c, 40)).filter(Boolean) : defaultCategories),
          ...normalizedMenu.map((m) => m.category).filter(Boolean)
        ]);
        const sec = parsed.security || {};
        return {
          tableCount: resolvedCount,
          security: {
            ownerPin: cleanText(sec.ownerPin, 20) || DEFAULT_OWNER_PIN,
            developerPin: cleanText(sec.developerPin, 20) || DEFAULT_DEVELOPER_PIN,
            waiterSessions: Array.isArray(sec.waiterSessions) ? sec.waiterSessions : []
          },
          geoSettings: parsed.geoSettings || { enabled: true, lat: null, lng: null, maxDistanceMeters: 50 },
          tables: cleanTables,
          categories: [...catSet],
          menu: normalizedMenu,
          history: Array.isArray(parsed.history) ? parsed.history : [],
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : []
        };
      }
    }
  } catch (err) {
    console.error("Failed to read store-data.json, starting fresh:", err.message);
  }
  return createDefaultState();
}

let state = loadState();

let saveState = function() {
  try {
    const tmpFile = DATA_FILE + ".tmp";
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf-8");
    fs.renameSync(tmpFile, DATA_FILE);
  } catch (err) {
    console.error("Failed to save store-data.json:", err.message);
  }
}

const ownerTokens = new Set();
// Map<token, { sessionId: string, deviceId: string }>
const waiterTokens = new Map();

function isValidOwnerToken(token) {
  return typeof token === "string" && token.length >= 24 && ownerTokens.has(token);
}

function isValidStaffToken(token) {
  if (typeof token !== "string" || token.length < 24) return false;
  if (ownerTokens.has(token)) return true;
  const meta = waiterTokens.get(token);
  if (!meta) return false;
  // Ensure the waiter's session still exists in active waiterSessions
  const stillActive = getWaiterSessions().some((s) => s.id === meta.sessionId);
  if (!stillActive) {
    waiterTokens.delete(token);
    return false;
  }
  return true;
}

function revokeWaiterTokensForSession(sessionId, deviceId = "") {
  for (const [tok, meta] of waiterTokens.entries()) {
    if ((sessionId && meta.sessionId === sessionId) || (deviceId && meta.deviceId === deviceId)) {
      waiterTokens.delete(tok);
    }
  }
}

function getRequestToken(req) {
  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const ownerHeader = String(req.headers["x-owner-token"] || "").trim();
  const staffHeader = String(req.headers["x-staff-token"] || "").trim();
  return bearerToken || ownerHeader || staffHeader;
}

function requireOwnerAuth(req, res, next) {
  const token = getRequestToken(req);
  if (!isValidOwnerToken(token)) {
    return res.status(401).json({ error: "Owner authentication required", requireOwnerLogin: true });
  }
  return next();
}

function requireStaffAuth(req, res, next) {
  const token = getRequestToken(req);
  if (!isValidStaffToken(token)) {
    return res.status(401).json({ error: "Staff authentication required", requireStaffLogin: true });
  }
  return next();
}

function getOwnerPin() {
  return String(state.security?.ownerPin || DEFAULT_OWNER_PIN).trim();
}
function getDeveloperPin() {
  return String(state.security?.developerPin || DEFAULT_DEVELOPER_PIN).trim();
}
function getWaiterSessions() {
  if (!Array.isArray(state.security.waiterSessions)) {
    state.security.waiterSessions = [];
  waiterTokens.clear();
  io.emit("waiterSessionRemoved", { all: true, reason: "System reset ho gaya hai. Dobara QR scan karein." });
  }
  return state.security.waiterSessions;
}

function generateUniqueWaiterPin() {
  const existingPins = new Set(getWaiterSessions().map((s) => s.pin));
  existingPins.add(getOwnerPin());
  existingPins.add(getDeveloperPin());
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = generatePin();
    if (!existingPins.has(candidate)) return candidate;
  }
  return generatePin();
}

function createOrRefreshWaiterSession({ deviceId = "", waiterName = "" } = {}) {
  const sessions = getWaiterSessions();
  const cleanDev = cleanText(deviceId, 80);
  const cleanName = cleanText(waiterName, 40);
  const nowStr = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const newPin = generateUniqueWaiterPin();

  if (cleanDev) {
    const existing = sessions.find((s) => s.deviceId === cleanDev);
    if (existing) {
      existing.pin = newPin;
      if (cleanName) existing.label = cleanName;
      existing.generatedAt = nowStr;
      existing.verified = false;
      saveState();
      io.emit("waiterSessionsUpdated", sessions);
      return existing;
    }
  }

  const nextNum = sessions.length + 1;
  const entry = {
    id: "WTR-SES-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    deviceId: cleanDev || ("DEV-" + crypto.randomBytes(4).toString("hex")),
    label: cleanName || `Waiter #${nextNum}`,
    pin: newPin,
    generatedAt: nowStr,
    verified: false
  };
  sessions.unshift(entry);
  if (sessions.length > 30) sessions.pop();
  saveState();
  io.emit("waiterSessionsUpdated", sessions);
  return entry;
}

// Called whenever a waiter scans the Waiter QR code (?view=waiter&scan=1)
// Generates a separate unique PIN for THAT waiter without disturbing other waiters!
app.post("/api/waiter/qr-scan", authLimiter, (req, res) => {
  const deviceId = cleanText(req.body?.deviceId, 80);
  const waiterName = cleanText(req.body?.waiterName, 40);
  const session = createOrRefreshWaiterSession({ deviceId, waiterName });
  return res.json({
    success: true,
    sessionId: session.id,
    label: session.label,
    generatedAt: session.generatedAt,
    message: `${session.label} ke liye naya PIN generate ho gaya hai. Owner se apna PIN pooch kar dalein.`
  });
});

// Owner views all active waiter PINs
app.get("/api/owner/waiter-sessions", requireOwnerAuth, (req, res) => {
  res.json(getWaiterSessions());
});

// Owner manually generates a new PIN for a new waiter or refreshes an existing waiter's PIN
app.post("/api/owner/waiter-sessions", requireOwnerAuth, (req, res) => {
  const sessionId = cleanText(req.body?.sessionId, 40);
  const waiterName = cleanText(req.body?.waiterName, 40);
  const sessions = getWaiterSessions();

  if (sessionId) {
    const existing = sessions.find((s) => s.id === sessionId);
    if (existing) {
      existing.pin = generateUniqueWaiterPin();
      existing.generatedAt = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      existing.verified = false;
      revokeWaiterTokensForSession(existing.id, existing.deviceId);
      saveState();
      io.emit("waiterSessionsUpdated", sessions);
      io.emit("waiterSessionRemoved", {
        sessionId: existing.id,
        deviceId: existing.deviceId,
        reason: "Aapka PIN reset kiya gaya hai. Owner se naya PIN lein."
      });
      return res.json({ success: true, session: existing, sessions });
    }
  }

  const created = createOrRefreshWaiterSession({ waiterName });
  return res.json({ success: true, session: created, sessions: getWaiterSessions() });
});

// Owner deletes/revokes a waiter PIN -> immediate logout / timeout on that waiter's mobile
app.delete("/api/owner/waiter-sessions/:id", requireOwnerAuth, (req, res) => {
  const id = cleanText(req.params.id, 40);
  const target = getWaiterSessions().find((s) => s.id === id);
  state.security.waiterSessions = getWaiterSessions().filter((s) => s.id !== id);
  revokeWaiterTokensForSession(id, target?.deviceId || "");
  saveState();
  io.emit("waiterSessionsUpdated", state.security.waiterSessions);
  io.emit("waiterSessionRemoved", {
    sessionId: id,
    deviceId: target?.deviceId || "",
    reason: "Owner ne aapka session remove kar diya hai. Dobara QR scan karke naya PIN lein."
  });
  res.json({ success: true, sessions: state.security.waiterSessions });
});

app.post("/api/owner/login", authLimiter, (req, res) => {
  const pin = String(req.body?.pin || "").trim();
  if (!pin || pin !== getOwnerPin()) {
    return res.status(401).json({ error: "Invalid Owner PIN" });
  }
  const token = crypto.randomBytes(24).toString("hex");
  ownerTokens.add(token);
  if (ownerTokens.size > 50) {
    const first = ownerTokens.values().next().value;
    ownerTokens.delete(first);
  }
  return res.json({ authenticated: true, role: "owner", token });
});

app.get("/api/owner/verify", (req, res) => {
  const token = getRequestToken(req);
  res.json({ authenticated: isValidOwnerToken(token) });
});

app.post("/api/staff/login", authLimiter, (req, res) => {
  const pin = String(req.body?.pin || "").trim();
  if (!pin) {
    return res.status(401).json({ error: "PIN required" });
  }
  if (pin === getOwnerPin()) {
    const token = crypto.randomBytes(24).toString("hex");
    ownerTokens.add(token);
    if (ownerTokens.size > 50) ownerTokens.delete(ownerTokens.values().next().value);
    return res.json({ authenticated: true, role: "owner", token });
  }
  const cleanDev = cleanText(req.body?.deviceId, 80);
  const cleanName = cleanText(req.body?.waiterName, 40);
  const sessions = getWaiterSessions();
  const matched = sessions.find((s) => s.pin === pin);
  if (matched) {
    if (cleanDev) matched.deviceId = cleanDev;
    if (cleanName) matched.label = cleanName;
    matched.verified = true;
    saveState();
    io.emit("waiterSessionsUpdated", sessions);

    revokeWaiterTokensForSession(matched.id, matched.deviceId);
    const token = crypto.randomBytes(24).toString("hex");
    waiterTokens.set(token, { sessionId: matched.id, deviceId: matched.deviceId || cleanDev || "" });
    if (waiterTokens.size > 50) waiterTokens.delete(waiterTokens.keys().next().value);
    return res.json({ authenticated: true, role: "waiter", token, sessionId: matched.id, waiterLabel: matched.label });
  }
  return res.status(401).json({ error: "Galat Waiter PIN! Owner ke panel par aapke naam/number ka PIN check karein." });
});

app.get("/api/staff/verify", (req, res) => {
  const token = getRequestToken(req);
  if (isValidOwnerToken(token)) return res.json({ authenticated: true, role: "owner" });
  if (isValidStaffToken(token)) {
    const meta = waiterTokens.get(token) || {};
    return res.json({ authenticated: true, role: "waiter", sessionId: meta.sessionId || "", deviceId: meta.deviceId || "" });
  }
  return res.json({ authenticated: false });
});

function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function recalculateTable(table) {
  const activeOrders = table.orders.filter((o) => o.status !== "rejected");
  const sum = activeOrders.reduce((acc, o) => acc + Number(o.amount || 0), 0);
  table.total = Math.max(0, Math.round(sum));
  table.status = activeOrders.length > 0 ? "occupied" : "free";
  if (table.status === "free" && !table.pinActive) {
    table.bookedBy = null;
  }
}

function sanitizeTableForCustomer(table) {
  return {
    tableNo: table.tableNo,
    status: table.status,
    pinActive: table.pinActive,
    pin: table.pin,
    sessionId: table.sessionId,
    orders: table.orders,
    total: table.total
  };
}

function isDeviceTimedOut(table, deviceToken) {
  if (!deviceToken || !Array.isArray(table.timedOutDevices)) return false;
  return table.timedOutDevices.includes(deviceToken);
}

app.get("/api/categories", (req, res) => res.json(state.categories));

app.post("/api/categories", requireOwnerAuth, (req, res) => {
  const name = cleanText(req.body?.name, 40);
  if (!name) return res.status(400).json({ error: "Category name required" });
  const exists = state.categories.some((c) => c.toLowerCase() === name.toLowerCase());
  if (!exists) {
    state.categories.push(name);
    saveState();
  }
  io.emit("categoriesUpdated", state.categories);
  res.json({ category: name, categories: state.categories });
});

app.get("/api/geo", (req, res) => {
  res.json({
    enabled: Boolean(state.geoSettings.enabled),
    configured: typeof state.geoSettings.lat === "number" && typeof state.geoSettings.lng === "number",
    maxDistanceMeters: Number(state.geoSettings.maxDistanceMeters || 50)
  });
});

app.patch("/api/geo", requireOwnerAuth, (req, res) => {
  if (typeof req.body?.enabled === "boolean") state.geoSettings.enabled = req.body.enabled;
  if (req.body?.lat !== undefined && req.body?.lng !== undefined) {
    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      state.geoSettings.lat = lat;
      state.geoSettings.lng = lng;
    }
  }
  if (req.body?.maxDistanceMeters !== undefined) {
    const dist = Number(req.body.maxDistanceMeters);
    if (Number.isFinite(dist) && dist >= 10 && dist <= 5000) {
      state.geoSettings.maxDistanceMeters = Math.round(dist);
    }
  }
  saveState();
  const publicGeo = {
    enabled: Boolean(state.geoSettings.enabled),
    configured: typeof state.geoSettings.lat === "number" && typeof state.geoSettings.lng === "number",
    maxDistanceMeters: Number(state.geoSettings.maxDistanceMeters || 50)
  };
  io.emit("geoUpdated", publicGeo);
  res.json(publicGeo);
});

app.get("/api/menu", (req, res) => res.json(state.menu));

app.post("/api/menu", requireOwnerAuth, (req, res) => {
  const body = req.body || {};
  const cleanName = cleanText(body.name, 80);
  const resolvedFull = positiveInt(body.fullPrice ?? body.price);
  if (!cleanName || !resolvedFull) {
    return res.status(400).json({ error: "Valid dish name and price required" });
  }
  const enableHalf = Boolean(body.hasHalf);
  const resolvedHalf = enableHalf ? positiveInt(body.halfPrice) : null;
  if (enableHalf && !resolvedHalf) return res.status(400).json({ error: "Valid Half price required" });

  const enableMedium = Boolean(body.hasMedium);
  const resolvedMedium = enableMedium ? positiveInt(body.mediumPrice) : null;
  if (enableMedium && !resolvedMedium) return res.status(400).json({ error: "Valid Medium price required" });

  const catName = cleanText(body.category || "General", 40) || "General";
  if (!state.categories.some((c) => c.toLowerCase() === catName.toLowerCase())) {
    state.categories.push(catName);
    io.emit("categoriesUpdated", state.categories);
  }

  const item = normalizeMenuItem({
    id: Date.now(),
    name: cleanName,
    foodType: normalizeFoodType(body.foodType, cleanName),
    hasHalf: enableHalf,
    halfPrice: resolvedHalf,
    hasMedium: enableMedium,
    mediumPrice: resolvedMedium,
    fullPrice: resolvedFull,
    category: catName,
    available: true
  });

  state.menu.push(item);
  saveState();
  io.emit("menuUpdated", state.menu);
  res.json(item);
});

app.patch("/api/menu/:id", requireOwnerAuth, (req, res) => {
  const id = Number(req.params.id);
  const idx = state.menu.findIndex((m) => m.id === id);
  if (idx === -1) return res.status(404).json({ error: "Item not found" });

  const current = state.menu[idx];
  const body = req.body || {};
  const merged = { ...current, ...body, id: current.id };

  if (body.name !== undefined) merged.name = cleanText(body.name, 80);
  if (body.foodType !== undefined) merged.foodType = normalizeFoodType(body.foodType, merged.name);
  if (body.category !== undefined) merged.category = cleanText(body.category, 40) || "General";
  if (body.hasHalf === false) merged.halfPrice = null;
  if (body.hasMedium === false) merged.mediumPrice = null;

  const updated = normalizeMenuItem(merged);
  if (!updated.name || updated.fullPrice <= 0) return res.status(400).json({ error: "Valid dish name and price required" });
  if (updated.hasHalf && (!updated.halfPrice || updated.halfPrice <= 0)) return res.status(400).json({ error: "Valid Half price required" });
  if (updated.hasMedium && (!updated.mediumPrice || updated.mediumPrice <= 0)) return res.status(400).json({ error: "Valid Medium price required" });

  if (updated.category && !state.categories.some((c) => c.toLowerCase() === updated.category.toLowerCase())) {
    state.categories.push(updated.category);
    io.emit("categoriesUpdated", state.categories);
  }

  state.menu[idx] = updated;
  saveState();
  io.emit("menuUpdated", state.menu);
  res.json(updated);
});

app.delete("/api/menu/:id", requireOwnerAuth, (req, res) => {
  const id = Number(req.params.id);
  state.menu = state.menu.filter((m) => m.id !== id);
  saveState();
  io.emit("menuUpdated", state.menu);
  res.json({ success: true });
});

app.get("/api/table-count", (req, res) => {
  res.json({ tableCount: Number(state.tableCount) || DEFAULT_TABLE_COUNT });
});

app.get("/api/tables", requireStaffAuth, (req, res) => {
  const list = [];
  const count = Number(state.tableCount) || DEFAULT_TABLE_COUNT;
  for (let i = 1; i <= count; i++) {
    if (state.tables[i]) list.push(state.tables[i]);
  }
  res.json(list);
});

app.post("/api/tables/:tableNo/access", authLimiter, (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Invalid table number" });

  const { pin, sessionId, deviceToken, fromQrScan } = req.body || {};
  const cleanDevice = cleanText(deviceToken, 80);
  const cleanSession = cleanText(sessionId, 80);

  if (isDeviceTimedOut(table, cleanDevice) && !fromQrScan) {
    return res.status(440).json({ verified: false, sessionTimedOut: true, error: "Thank you for visiting! Please scan the table QR code again to place a new order." });
  }

  if (fromQrScan && cleanDevice && Array.isArray(table.timedOutDevices)) {
    table.timedOutDevices = table.timedOutDevices.filter((t) => t !== cleanDevice);
    saveState();
  }

  if (!table.pinActive) {
    table.pinActive = true;
    table.pin = generatePin();
    table.sessionId = generateSessionId();
    table.activeDeviceToken = cleanDevice || null;
    if (!table.bookedBy) table.bookedBy = "qr";
    saveState();
    io.emit("tableUpdated", table);
    return res.json({ verified: true, isFirstScanner: true, pin: table.pin, sessionId: table.sessionId, table: sanitizeTableForCustomer(table) });
  }

  const isSameSession =
    (cleanSession && cleanSession === table.sessionId) ||
    (cleanDevice && table.activeDeviceToken && cleanDevice === table.activeDeviceToken);

  if (isSameSession) {
    return res.json({ verified: true, isFirstScanner: false, pin: table.pin, sessionId: table.sessionId, table: sanitizeTableForCustomer(table) });
  }

  const cleanPin = String(pin || "").trim();
  if (cleanPin && /^\d{4}$/.test(cleanPin) && cleanPin === table.pin) {
    return res.json({ verified: true, isFirstScanner: false, pin: table.pin, sessionId: table.sessionId, table: sanitizeTableForCustomer(table) });
  }

  return res.status(401).json({ verified: false, requirePin: true, error: cleanPin ? "Galat PIN!" : "4-digit Table PIN dalein." });
});

app.get("/api/tables/:tableNo", (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Invalid table number" });

  const clientSession = cleanText(req.headers["x-session-id"] || req.query.sessionId, 80);
  const clientDevice = cleanText(req.headers["x-device-token"] || req.query.deviceToken, 80);

  if (isDeviceTimedOut(table, clientDevice)) return res.status(440).json({ error: "Thank you for visiting! Please scan the table QR code again to place a new order.", sessionTimedOut: true });
  if (!table.pinActive || !clientSession || clientSession !== table.sessionId) return res.status(401).json({ error: "Session expired.", sessionExpired: true });

  res.json(sanitizeTableForCustomer(table));
});

function buildVerifiedOrderItems(items) {
  let orderTotal = 0;
  const verifiedItems = items
    .map((ci) => {
      if (!ci || typeof ci !== "object") return null;
      const m = state.menu.find((x) => x.id === Number(ci.id) && x.available);
      const qty = Math.min(50, Math.max(1, parseInt(ci.qty || 1, 10) || 1));
      if (!m) return null;

      let portion = "Single";
      let unitPrice = m.fullPrice;
      if (ci.portion === "half" && m.hasHalf && m.halfPrice) {
        portion = "Half";
        unitPrice = m.halfPrice;
      } else if (ci.portion === "medium" && m.hasMedium && m.mediumPrice) {
        portion = "Medium";
        unitPrice = m.mediumPrice;
      } else if (m.hasHalf || m.hasMedium) {
        portion = "Full";
        unitPrice = m.fullPrice;
      } else {
        portion = "Single";
        unitPrice = m.fullPrice;
      }

      orderTotal += unitPrice * qty;
      return { id: m.id, name: m.name, portion, price: unitPrice, qty };
    })
    .filter(Boolean);

  return { verifiedItems, orderTotal };
}

// Customer QR Order Endpoint
app.post("/api/order", orderLimiter, (req, res) => {
  const { tableNo, items, sessionId, deviceToken, location } = req.body || {};
  const tNo = Number(tableNo);
  const table = state.tables[tNo];
  if (!table || !Array.isArray(items) || items.length === 0 || items.length > 50) {
    return res.status(400).json({ error: "Invalid table or items" });
  }

  const cleanSession = cleanText(sessionId, 80);
  const cleanDevice = cleanText(deviceToken, 80);

  if (isDeviceTimedOut(table, cleanDevice) || !cleanSession || !table.pinActive || cleanSession !== table.sessionId) {
    return res.status(440).json({ error: "Thank you for visiting! Please scan the table QR code again to place a new order.", sessionTimedOut: true });
  }

  if (state.geoSettings.enabled && typeof state.geoSettings.lat === "number" && typeof state.geoSettings.lng === "number") {
    const maxDist = Number(state.geoSettings.maxDistanceMeters || 50);
    if (!location || typeof location.lat !== "number" || typeof location.lng !== "number" || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
      return res.status(403).json({ error: "Location permission allow karein." });
    }
    const distance = getDistanceMeters(state.geoSettings.lat, state.geoSettings.lng, location.lat, location.lng);
    if (distance > maxDist) {
      return res.status(403).json({ error: `Aap restaurant se ${distance}m door hain (${maxDist}m allowed).`, distanceMeters: distance, maxDistanceMeters: maxDist });
    }
  }

  const { verifiedItems, orderTotal } = buildVerifiedOrderItems(items);
  if (verifiedItems.length === 0) return res.status(400).json({ error: "Selected items are unavailable" });

  const newOrder = {
    orderId: "ORD-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    tableNo: tNo,
    items: verifiedItems,
    amount: orderTotal,
    status: "pending",
    source: "qr",
    createdAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  };

  table.orders.push(newOrder);
  recalculateTable(table);
  saveState();

  io.emit("newOrder", { order: newOrder, table });
  res.json({ success: true, order: newOrder, tableTotal: table.total });
});

// Waiter / Staff Manual Order Endpoint (Books table automatically if free!)
app.post("/api/staff/order", requireStaffAuth, orderLimiter, (req, res) => {
  const { tableNo, items } = req.body || {};
  const tNo = Number(tableNo);
  const table = state.tables[tNo];
  if (!table || !Array.isArray(items) || items.length === 0 || items.length > 50) {
    return res.status(400).json({ error: "Select valid table and items" });
  }

  const { verifiedItems, orderTotal } = buildVerifiedOrderItems(items);
  if (verifiedItems.length === 0) return res.status(400).json({ error: "Selected items are unavailable" });

  // Book table automatically if not yet active
  if (!table.pinActive) {
    table.pinActive = true;
    table.pin = generatePin();
    table.sessionId = generateSessionId();
  }
  table.bookedBy = "waiter";

  const newOrder = {
    orderId: "WTR-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    tableNo: tNo,
    items: verifiedItems,
    amount: orderTotal,
    status: "preparing",
    source: "waiter",
    createdAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  };

  table.orders.push(newOrder);
  recalculateTable(table);
  saveState();

  io.emit("newOrder", { order: newOrder, table });
  io.emit("tableUpdated", table);
  res.json({ success: true, order: newOrder, table });
});

// Manual Bill Adjustment / Custom Item / Discount by Owner or Waiter
app.post("/api/table/:tableNo/manual-bill", requireStaffAuth, (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Table not found" });

  const label = cleanText(req.body?.label, 60) || "Manual Bill Update";
  const rawAmount = Number(req.body?.amount);
  if (!Number.isFinite(rawAmount) || rawAmount === 0 || Math.abs(rawAmount) > 100000) {
    return res.status(400).json({ error: "Valid non-zero amount required (use negative for discount)" });
  }
  const amount = Math.round(rawAmount);

  if (!table.pinActive) {
    table.pinActive = true;
    table.pin = generatePin();
    table.sessionId = generateSessionId();
    table.bookedBy = "manual";
  }

  const adjOrder = {
    orderId: "MAN-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    tableNo: tNo,
    items: [{ id: 0, name: label, portion: "Single", price: amount, qty: 1 }],
    amount,
    status: "served",
    source: "manual",
    createdAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  };

  table.orders.push(adjOrder);
  recalculateTable(table);
  saveState();

  io.emit("tableUpdated", table);
  res.json({ success: true, order: adjOrder, table });
});

app.patch("/api/order/:tableNo/:orderId", requireStaffAuth, (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Table not found" });

  const order = table.orders.find((o) => o.orderId === req.params.orderId);
  if (!order) return res.status(404).json({ error: "Order not found" });

  const allowed = ["pending", "preparing", "served", "rejected"];
  if (req.body?.status && allowed.includes(req.body.status)) order.status = req.body.status;

  recalculateTable(table);
  saveState();
  io.emit("tableUpdated", table);
  res.json({ order, table });
});

// Reject or reduce quantity for a single item across active orders on a table
app.post("/api/table/:tableNo/reject-item", requireStaffAuth, (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Table not found" });

  const targetName = cleanText(req.body?.name, 80);
  const targetPortion = cleanText(req.body?.portion, 30) || "Single";
  const targetPrice = Number(req.body?.price);
  const rejectAll = Boolean(req.body?.rejectAll);
  const rawQty = Number(req.body?.rejectQty);
  const qtyToRemove = rejectAll ? 999999 : Math.max(1, Math.round(Number.isFinite(rawQty) ? rawQty : 1));

  if (!targetName || !Number.isFinite(targetPrice)) {
    return res.status(400).json({ error: "Valid item name and rate required" });
  }

  let remaining = qtyToRemove;
  // Remove from newest active orders first so recent additions get cancelled first
  for (let idx = table.orders.length - 1; idx >= 0 && remaining > 0; idx--) {
    const ord = table.orders[idx];
    if (ord.status === "rejected") continue;

    for (let j = ord.items.length - 1; j >= 0 && remaining > 0; j--) {
      const it = ord.items[j];
      const itPortion = it.portion || "Single";
      if (it.name === targetName && itPortion === targetPortion && Number(it.price) === targetPrice) {
        const take = Math.min(Number(it.qty || 1), remaining);
        it.qty = Number(it.qty || 1) - take;
        remaining -= take;
        if (it.qty <= 0) {
          ord.items.splice(j, 1);
        }
      }
    }

    if (ord.items.length === 0) {
      ord.amount = 0;
      ord.status = "rejected";
    } else {
      ord.amount = ord.items.reduce((sum, x) => sum + Number(x.price || 0) * Number(x.qty || 1), 0);
    }
  }

  recalculateTable(table);
  saveState();
  io.emit("tableUpdated", table);
  res.json({ success: true, table });
});

app.post("/api/table/:tableNo/settle", requireOwnerAuth, (req, res) => {
  const tNo = Number(req.params.tableNo);
  const table = state.tables[tNo];
  if (!table) return res.status(404).json({ error: "Table not found" });

  const expiredSessionId = table.sessionId;
  const expiredDeviceToken = table.activeDeviceToken;
  const timedOutList = Array.isArray(table.timedOutDevices) ? [...table.timedOutDevices] : [];
  if (expiredDeviceToken && !timedOutList.includes(expiredDeviceToken)) {
    timedOutList.push(expiredDeviceToken);
    if (timedOutList.length > 50) timedOutList.shift();
  }

  const validOrders = table.orders.filter((o) => o.status !== "rejected");

  // Support custom edited items, rate changes, and discount from Final Bill Modal
  const customItemsInput = Array.isArray(req.body?.items) ? req.body.items : null;
  let billItems = [];

  if (customItemsInput && customItemsInput.length > 0) {
    billItems = customItemsInput
      .map((it) => {
        const name = cleanText(it?.name, 80);
        const portion = cleanText(it?.portion, 30) || "Single";
        const rate = Math.max(0, Math.round(Number(it?.rate ?? it?.price ?? 0)));
        const qty = Math.max(0, Math.round(Number(it?.qty ?? 0)));
        return { name, portion, rate, qty, amount: rate * qty };
      })
      .filter((it) => it.name && it.qty > 0);
  } else {
    const grouped = new Map();
    for (const o of validOrders) {
      for (const it of o.items) {
        const portion = it.portion || "Single";
        const rate = Math.round(Number(it.price || 0));
        const key = `${it.name}__${portion}__${rate}`;
        const prev = grouped.get(key);
        if (prev) {
          prev.qty += Number(it.qty || 1);
          prev.amount = prev.rate * prev.qty;
        } else {
          const q = Number(it.qty || 1);
          grouped.set(key, { name: it.name, portion, rate, qty: q, amount: rate * q });
        }
      }
    }
    billItems = Array.from(grouped.values());
  }

  const subtotal = billItems.reduce((sum, it) => sum + it.amount, 0);
  const discountType = req.body?.discountType === "percent" ? "percent" : "flat";
  const rawDiscountVal = Math.max(0, Number(req.body?.discountValue || 0));
  const discountAmount =
    discountType === "percent"
      ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDiscountVal)) / 100))
      : Math.min(subtotal, Math.round(rawDiscountVal));
  const finalTotal = Math.max(0, subtotal - discountAmount);
  const paymentMode = cleanText(req.body?.paymentMode, 20) || "Cash";

  const itemsSummaryBase = billItems
    .map((i) => {
      const showPortion = i.portion && i.portion !== "Single" && i.portion !== "Regular";
      return `${i.name}${showPortion ? ` (${i.portion})` : ""} x${i.qty}`;
    })
    .join(", ");
  const itemsSummary =
    discountAmount > 0 ? `${itemsSummaryBase} [Disc: -₹${discountAmount}]` : itemsSummaryBase;

  const finalBill = {
    billId: "BILL-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    tableNo: tNo,
    items: billItems,
    subtotal,
    discountType,
    discountValue: rawDiscountVal,
    discountAmount,
    paymentMode,
    total: finalTotal,
    ordersCount: validOrders.length,
    itemsSummary: itemsSummary.slice(0, 240),
    settledDate: getTodayDateStr(),
    settledAt: new Date().toISOString()
  };

  if (finalTotal > 0) {
    state.history.unshift(finalBill);
    if (state.history.length > 1000) state.history.pop();
  }

  state.tables[tNo] = makeFreshTable(tNo, timedOutList);
  saveState();

  io.emit("sessionTimedOut", { tableNo: tNo, expiredSessionId, expiredDeviceToken, billTotal: finalBill.total });
  io.emit("tableSettled", finalBill);
  io.emit("tableUpdated", state.tables[tNo]);
  res.json({ success: true, bill: finalBill, table: state.tables[tNo] });
});

// Expenses & Salary Endpoints (Owner only)
app.get("/api/expenses", requireOwnerAuth, (req, res) => {
  res.json(state.expenses);
});

app.post("/api/expenses", requireOwnerAuth, (req, res) => {
  const type = req.body?.type === "salary" ? "salary" : "expense";
  const category = cleanText(req.body?.category, 40) || (type === "salary" ? "Staff Salary" : "General Expense");
  const title = cleanText(req.body?.title, 80);
  const amount = positiveInt(req.body?.amount, 1000000);
  const dateStr = cleanText(req.body?.date, 20) || getTodayDateStr();

  if (!title || !amount) {
    return res.status(400).json({ error: "Valid title/person name and amount required" });
  }

  const entry = {
    id: "EXP-" + crypto.randomBytes(3).toString("hex").toUpperCase(),
    type,
    category,
    title,
    amount,
    date: dateStr,
    createdAt: new Date().toISOString()
  };

  state.expenses.unshift(entry);
  if (state.expenses.length > 1000) state.expenses.pop();
  saveState();

  io.emit("accountsUpdated");
  io.emit("waiterSessionsUpdated", state.security.waiterSessions);
  res.json({ success: true, entry });
});

app.delete("/api/expenses/:id", requireOwnerAuth, (req, res) => {
  const id = cleanText(req.params.id, 30);
  state.expenses = state.expenses.filter((e) => e.id !== id);
  saveState();
  io.emit("accountsUpdated");
  res.json({ success: true });
});

// Full Sales, Expenses, Salary & Profit/Loss Summary
app.get("/api/accounts", requireOwnerAuth, (req, res) => {
  const selectedDate = cleanText(req.query.date, 20) || getTodayDateStr();
  const todayStr = getTodayDateStr();

  const runningTotal = Object.values(state.tables).reduce((sum, t) => sum + Number(t.total || 0), 0);

  const dateBills = state.history.filter((b) => (b.settledDate || String(b.settledAt || "").slice(0, 10)) === selectedDate);
  const dateSettledSales = dateBills.reduce((sum, b) => sum + Number(b.total || 0), 0);
  const dateRevenue = dateSettledSales + (selectedDate === todayStr ? runningTotal : 0);

  const dateExpensesList = state.expenses.filter((e) => e.date === selectedDate);
  const dateSalaryTotal = dateExpensesList.filter((e) => e.type === "salary").reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const dateOtherExpenseTotal = dateExpensesList.filter((e) => e.type !== "salary").reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const dateTotalOutflow = dateSalaryTotal + dateOtherExpenseTotal;
  const dateNetProfit = dateRevenue - dateTotalOutflow;

  const allSettledSales = state.history.reduce((sum, b) => sum + Number(b.total || 0), 0);
  const allRevenue = allSettledSales + runningTotal;
  const allSalaryTotal = state.expenses.filter((e) => e.type === "salary").reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const allOtherExpenseTotal = state.expenses.filter((e) => e.type !== "salary").reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const allTotalOutflow = allSalaryTotal + allOtherExpenseTotal;
  const allNetProfit = allRevenue - allTotalOutflow;

  res.json({
    selectedDate,
    todayStr,
    runningTotal,
    dateStats: {
      settledSales: dateSettledSales,
      runningSales: selectedDate === todayStr ? runningTotal : 0,
      totalRevenue: dateRevenue,
      salaryTotal: dateSalaryTotal,
      expenseTotal: dateOtherExpenseTotal,
      totalOutflow: dateTotalOutflow,
      netProfit: dateNetProfit,
      bills: dateBills,
      expenses: dateExpensesList
    },
    overallStats: {
      settledSales: allSettledSales,
      runningSales: runningTotal,
      totalRevenue: allRevenue,
      salaryTotal: allSalaryTotal,
      expenseTotal: allOtherExpenseTotal,
      totalOutflow: allTotalOutflow,
      netProfit: allNetProfit
    },
    recentBills: state.history.slice(0, 50),
    allExpenses: state.expenses.slice(0, 100)
  });
});

const developerTokens = new Set();

function isValidDeveloperToken(token) {
  return typeof token === "string" && token.length >= 24 && developerTokens.has(token);
}

function requireDeveloperAuth(req, res, next) {
  const headerToken = String(req.headers["x-developer-token"] || "").trim();
  const bodyPin = String(req.body?.pin || "").trim();
  if (isValidDeveloperToken(headerToken) || (bodyPin && bodyPin === getDeveloperPin())) {
    return next();
  }
  return res.status(401).json({ error: "Developer authentication required" });
}

app.post("/api/developer/login", authLimiter, (req, res) => {
  const pin = String(req.body?.pin || "").trim();
  if (!pin || pin !== getDeveloperPin()) {
    return res.status(401).json({ error: "Galat Admin / Developer PIN!" });
  }
  const token = crypto.randomBytes(24).toString("hex");
  developerTokens.add(token);
  if (developerTokens.size > 30) {
    developerTokens.delete(developerTokens.values().next().value);
  }
  return res.json({ authenticated: true, token, tableCount: Number(state.tableCount) || DEFAULT_TABLE_COUNT });
});

// Change Owner PIN and/or Admin (Developer) PIN from Admin Panel
app.post("/api/developer/pins", requireDeveloperAuth, (req, res) => {
  const newOwnerPin = req.body?.newOwnerPin !== undefined ? String(req.body.newOwnerPin).trim() : "";
  const newAdminPin = req.body?.newAdminPin !== undefined ? String(req.body.newAdminPin).trim() : "";

  if (!newOwnerPin && !newAdminPin) {
    return res.status(400).json({ error: "Naya Owner PIN ya Admin Password dalein." });
  }

  if (newOwnerPin) {
    if (newOwnerPin.length < 4 || newOwnerPin.length > 16) {
      return res.status(400).json({ error: "Owner PIN 4 se 16 characters ke beech hona chahiye." });
    }
    state.security.ownerPin = newOwnerPin;
    ownerTokens.clear();
  }

  if (newAdminPin) {
    if (newAdminPin.length < 4 || newAdminPin.length > 16) {
      return res.status(400).json({ error: "Admin Password 4 se 16 characters ke beech hona chahiye." });
    }
    state.security.developerPin = newAdminPin;
    developerTokens.clear();
  }

  saveState();

  return res.json({
    success: true,
    adminChanged: Boolean(newAdminPin),
    ownerChanged: Boolean(newOwnerPin),
    message:
      newOwnerPin && newAdminPin
        ? "Owner PIN aur Admin Password dono update ho gaye!"
        : newOwnerPin
        ? "Owner PIN update ho gaya!"
        : "Admin Password update ho gaya! Naye password se login karein."
  });
});

app.get("/api/developer/verify", (req, res) => {
  const token = String(req.headers["x-developer-token"] || "").trim();
  res.json({
    authenticated: isValidDeveloperToken(token),
    tableCount: Number(state.tableCount) || DEFAULT_TABLE_COUNT
  });
});

// Developer Table Count Control (Increase or Set Total Tables)
app.post("/api/developer/tables", requireDeveloperAuth, (req, res) => {
  const action = String(req.body?.action || "add");
  const currentCount = Number(state.tableCount) || DEFAULT_TABLE_COUNT;
  let targetCount = currentCount;

  if (action === "add") {
    const addBy = Math.max(1, Math.min(20, parseInt(req.body?.addBy || "1", 10) || 1));
    targetCount = currentCount + addBy;
  } else if (action === "set") {
    targetCount = parseInt(req.body?.totalTables || String(currentCount), 10) || currentCount;
  }

  if (targetCount < 1 || targetCount > 100) {
    return res.status(400).json({ error: "Tables 1 se 100 ke beech hi rakh sakte hain." });
  }

  if (targetCount < currentCount) {
    for (let i = targetCount + 1; i <= currentCount; i++) {
      const t = state.tables[i];
      if (t && (t.status === "occupied" || t.pinActive || t.orders.length > 0)) {
        return res.status(400).json({ error: `Table #${i} abhi active/occupied hai. Pehle settle ya reset karein.` });
      }
    }
    for (let i = targetCount + 1; i <= currentCount; i++) {
      delete state.tables[i];
    }
  } else if (targetCount > currentCount) {
    for (let i = currentCount + 1; i <= targetCount; i++) {
      if (!state.tables[i]) {
        state.tables[i] = makeFreshTable(i, []);
      }
    }
  }

  state.tableCount = targetCount;
  saveState();

  io.emit("tableCountUpdated", { tableCount: targetCount });
  for (let i = 1; i <= targetCount; i++) {
    io.emit("tableUpdated", state.tables[i]);
  }

  return res.json({
    success: true,
    tableCount: targetCount,
    message: `Total tables ab ${targetCount} ho gayi hain!`
  });
});

// Developer Factory Reset Endpoint: resets all tables, sales history, expenses, salaries & profit/loss to 0
app.post("/api/developer/reset", authLimiter, requireDeveloperAuth, (req, res) => {
  const resetMenuToo = Boolean(req.body?.resetMenu);
  const resetTablesToSix = Boolean(req.body?.resetTables);

  const count = resetTablesToSix ? DEFAULT_TABLE_COUNT : (Number(state.tableCount) || DEFAULT_TABLE_COUNT);
  state.tableCount = count;
  state.tables = {};
  for (let i = 1; i <= count; i++) {
    state.tables[i] = makeFreshTable(i, []);
  }
  state.history = [];
  state.expenses = [];
  state.security.waiterSessions = [];

  if (resetMenuToo) {
    state.categories = [...defaultCategories];
    state.menu = defaultMenu.map(normalizeMenuItem);
  }

  saveState();

  io.emit("tableCountUpdated", { tableCount: count });
  for (let i = 1; i <= count; i++) {
    io.emit("tableUpdated", state.tables[i]);
  }
  io.emit("accountsUpdated");
  if (resetMenuToo) {
    io.emit("categoriesUpdated", state.categories);
    io.emit("menuUpdated", state.menu);
  }

  return res.json({
    success: true,
    tableCount: count,
    message: "Reset complete! Sab tables, sales, salary, expenses aur profit/loss 0 ho gaya."
  });
});

const distDir = path.join(__dirname, "../client/dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("*", (req, res) => {
    if (req.path.startsWith("/api")) return res.status(404).json({ error: "API route not found" });
    return res.sendFile(path.join(distDir, "index.html"));
  });
}

app.use((err, req, res, next) => {
  console.error("Server error:", err.message);
  res.status(err.status || 500).json({ error: "Internal server error" });
});

async function flushStateToMongo() {
  if (!mongoCollection) return;
  try {
    const snapshot = JSON.parse(JSON.stringify(state));
    await mongoCollection.updateOne(
      { _id: "main_state" },
      { $set: { data: snapshot, updatedAt: new Date() } },
      { upsert: true }
    );
  } catch (err) {
    console.error("MongoDB save error:", err.message);
  }
}

const origSaveState = saveState;
saveState = function () {
  origSaveState();
  if (mongoCollection) {
    if (mongoSaveTimer) clearTimeout(mongoSaveTimer);
    mongoSaveTimer = setTimeout(() => flushStateToMongo(), 250);
  }
};

async function initMongoPersistence() {
  if (!MONGODB_URI) {
    console.log("Storage Mode: Local JSON file (store-data.json)");
    return;
  }
  try {
    const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    mongoCollection = client.db(MONGODB_DB).collection("pos_store");
    const doc = await mongoCollection.findOne({ _id: "main_state" });
    if (doc && doc.data && doc.data.tables) {
      Object.assign(state, doc.data);
      origSaveState();
      console.log("Storage Mode: MongoDB Atlas connected & existing state loaded!");
    } else {
      await flushStateToMongo();
      console.log("Storage Mode: MongoDB Atlas connected & initial state seeded!");
    }
  } catch (err) {
    console.error("MongoDB connection failed (falling back to local JSON):", err.message);
  }
}

initMongoPersistence().then(() => {
  server.listen(PORT, "0.0.0.0", () => {
    const lanIp = getLocalLanIp();
    console.log(`Badnaam POS Server running on http://localhost:${PORT}`);
    if (lanIp) console.log(`LAN Access (for Mobile QR / Waiter): http://${lanIp}:${PORT}`);
  });
});
