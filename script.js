/* ==========================================================================
   PDV UNIFICADO — SCRIPT PRINCIPAL (ACESSO DIRETO AO CAIXA, ESTOQUE & PIX)
   ========================================================================== */

/* --------------------------------------------------------------------------
   1. CONFIGURAÇÃO DO FIREBASE AUTH & REALTIME DATABASE
   -------------------------------------------------------------------------- */
const firebaseConfig = {
  apiKey: "AIzaSyBpaCi1-ROLWXvP56F7qVn0KKh9IEbwQco",
  authDomain: "pdv-idealizarte.firebaseapp.com",
  databaseURL: "https://pdv-idealizarte-default-rtdb.firebaseio.com",
  projectId: "pdv-idealizarte",
  storageBucket: "pdv-idealizarte.firebasestorage.app",
  messagingSenderId: "774002903925",
  appId: "1:774002903925:web:9bcf472e36f79d85b2e13c",
  measurementId: "G-V5QCVZCEXJ"
};

const FIREBASE_AUTH_EMAIL = "jesbarcwei@gmail.com";
const FIREBASE_AUTH_PASSWORD_STORAGE_KEY = "pdv_unificado_fb_auth_pass_v1";

/* Caminho exato no Firebase Realtime Database */
const FIREBASE_PATHS = {
  STATE: "pdv_unificado/state"
};

const STORAGE_KEYS = {
  STATE: "pdv_unificado_state_v1",
  UI: "pdv_unificado_ui_v1",
  LEGACY_CARLOS_STATE: "pdv_carlos_state_v1",
  LEGACY_IDEALIZARTE_STATE: "pdv_idealizarte_state_v1"
};

const THEMES = [
  { id: "midnight", name: "Midnight", swatch: "#6366f1" },
  { id: "aurora", name: "Aurora", swatch: "#10b981" },
  { id: "velvet", name: "Velvet", swatch: "#c026d3" },
  { id: "solar", name: "Solar", swatch: "#f59e0b" },
  { id: "crimson", name: "Crimson", swatch: "#e11d48" },
  { id: "ocean", name: "Ocean", swatch: "#0284c7" },
  { id: "forest", name: "Forest", swatch: "#16a34a" },
  { id: "graphite", name: "Graphite", swatch: "#475569" },
  { id: "daylight", name: "Daylight", swatch: "#4f46e5" },
  { id: "sand", name: "Sand", swatch: "#b45309" }
];

const DEFAULT_CATEGORIES = [
  "Blusas",
  "Camisetas",
  "Conjuntos",
  "Personalizados/Serigrafia",
  "Sacolas",
  "Canecas",
  "Xícaras",
  "Brindes",
  "Acessórios",
  "Outros"
];

/* Lista vazia por padrão: nenhum item de exemplo será injetado automaticamente */
const DEFAULT_PRODUCTS = [];

function createDefaultState() {
  return {
    settings: {
      storeName: "PDV Unificado",
      slogan: "Gestão, Estoque & Frente de Caixa",
      phone: "",
      cnpj: "",
      pixKey: "",
      pixMerchant: "LOJA PDV",
      pixCity: "FORTALEZA",
      theme: "midnight",
      effectsEnabled: true
    },
    operatorName: "Caixa",
    isLocked: false,
    products: [],
    sales: [],
    movements: [],
    stockMovements: [],
    shift: {
      isOpen: false,
      operator: "Caixa",
      turn: "Tarde",
      openedAt: null,
      closedAt: null,
      openingCash: 0,
      closingExit: 0,
      suppliesTotal: 0,
      bleedsTotal: 0,
      observation: "",
      logs: []
    },
    customTabsOrder: ["pdv", "produtos", "dashboard", "movimentacao", "operador", "config"],
    updatedAt: 0
  };
}

let state = loadState();
let cart = [];
let activeCategory = "Todos";
let activePaymentMethod = "DINHEIRO";
let negotiatedSoldValue = null;
let selectedProductIds = new Set();
let pendingDeleteProductId = null;
let pendingDeleteRecord = null;
let pendingPixSaleData = null;
let activeReceiptSale = null;
let salesChartInstance = null;
let categoryChartInstance = null;

/* Controle de Firebase Auth & Realtime Database */
let firebaseApp = null;
let firebaseAnalytics = null;
let firebaseAuth = null;
let firebaseDb = null;
let firebaseConfigured = false;
let isFirebaseAuthenticated = false;
let firebaseInitialSyncDone = false;
let isApplyingRemoteUpdate = false;
let realtimeStateRef = null;
let realtimeStateListener = null;
let connectedRef = null;
let connectedListener = null;

/* ==========================================================================
   UTILITÁRIOS DE FORMATAÇÃO, PARSE E SANITIZAÇÃO
   ========================================================================== */

function formatBRL(value) {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function parseBRL(input) {
  if (typeof input === "number") return Number.isFinite(input) ? input : 0;
  if (!input) return 0;
  const digits = String(input).replace(/\D/g, "");
  if (!digits) return 0;
  return Number(digits) / 100;
}

function bindCurrencyInput(el, onChangeCallback) {
  if (!el) return;
  el.value = formatBRL(parseBRL(el.value));
  el.addEventListener("input", () => {
    const val = parseBRL(el.value);
    el.value = formatBRL(val);
    if (typeof onChangeCallback === "function") onChangeCallback(val);
  });
  el.addEventListener("focus", () => {
    setTimeout(() => el.select(), 0);
  });
}

function formatPhoneBR(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : "";
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatCPFBR(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function formatCNPJBR(value) {
  const digits = String(value || "").replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function sanitizeLettersOnly(value) {
  return String(value || "").replace(/[^A-Za-zÀ-ÖØ-öø-ÿ\s.-]/g, "");
}

function escapeHTML(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function nowISO() {
  return new Date().toISOString();
}

function formatDateTimeBR(isoString) {
  const d = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDateKey(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  const colorMap = {
    success: "bg-emerald-600/95 text-white border-emerald-400/50",
    error: "bg-rose-600/95 text-white border-rose-400/50",
    warning: "bg-amber-600/95 text-white border-amber-400/50",
    info: "bg-slate-900/95 text-white border-indigo-400/40"
  };
  toast.className = `px-4 py-3 rounded-2xl border text-xs sm:text-sm font-bold shadow-xl backdrop-blur-md transition-all duration-300 ${colorMap[type] || colorMap.info}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-8px)";
    setTimeout(() => toast.remove(), 300);
  }, 2800);
}

/* ==========================================================================
   PERSISTÊNCIA LOCAL + PROTEÇÃO DE DADOS + AUTH & REALTIME DATABASE
   ========================================================================== */

function normalizeArrayField(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (value && typeof value === "object") return Object.values(value).filter(Boolean);
  return [];
}

function isStateEffectivelyEmpty(targetState) {
  if (!targetState || typeof targetState !== "object") return true;
  const prods = normalizeArrayField(targetState.products);
  const sales = normalizeArrayField(targetState.sales);
  const movs = normalizeArrayField(targetState.movements);
  const stocks = normalizeArrayField(targetState.stockMovements);
  return prods.length === 0 && sales.length === 0 && movs.length === 0 && stocks.length === 0;
}

function mergeImportedData(raw, preserveLockState = false) {
  const base = createDefaultState();
  if (!raw || typeof raw !== "object") return base;

  const incomingSettings = { ...(raw.settings || {}) };
  delete incomingSettings.accessPassword;

  const settings = {
    ...base.settings,
    ...incomingSettings
  };

  return {
    settings,
    operatorName: String(raw.operatorName || raw.operator || base.operatorName).trim() || "Caixa",
    isLocked: false,
    products: normalizeArrayField(raw.products),
    sales: normalizeArrayField(raw.sales),
    movements: normalizeArrayField(raw.movements),
    stockMovements: normalizeArrayField(raw.stockMovements),
    shift: {
      ...base.shift,
      ...(raw.shift || {}),
      logs: normalizeArrayField(raw.shift?.logs)
    },
    customTabsOrder: Array.isArray(raw.customTabsOrder) && raw.customTabsOrder.length
      ? raw.customTabsOrder
      : base.customTabsOrder,
    updatedAt: Number(raw.updatedAt || Date.now())
  };
}

function loadState() {
  try {
    const rawMain = localStorage.getItem(STORAGE_KEYS.STATE);
    if (rawMain) {
      return mergeImportedData(JSON.parse(rawMain), false);
    }
    const rawCarlos = localStorage.getItem(STORAGE_KEYS.LEGACY_CARLOS_STATE);
    if (rawCarlos) {
      return mergeImportedData(JSON.parse(rawCarlos), false);
    }
    const rawIdealizarte = localStorage.getItem(STORAGE_KEYS.LEGACY_IDEALIZARTE_STATE);
    if (rawIdealizarte) {
      return mergeImportedData(JSON.parse(rawIdealizarte), false);
    }
  } catch (err) {
    console.warn("Erro ao carregar estado local:", err);
  }
  return createDefaultState();
}

function buildCloudSafePayload() {
  const cleanSettings = { ...state.settings };
  delete cleanSettings.accessPassword;

  return {
    settings: cleanSettings,
    operatorName: state.operatorName,
    products: normalizeArrayField(state.products),
    sales: normalizeArrayField(state.sales),
    movements: normalizeArrayField(state.movements),
    stockMovements: normalizeArrayField(state.stockMovements),
    shift: {
      ...state.shift,
      logs: normalizeArrayField(state.shift?.logs)
    },
    customTabsOrder: state.customTabsOrder,
    updatedAt: state.updatedAt || Date.now()
  };
}

function canWriteOrReadRealtimeDb() {
  return Boolean(
    firebaseConfigured &&
    firebaseDb &&
    firebaseAuth &&
    firebaseAuth.currentUser &&
    isFirebaseAuthenticated
  );
}

function saveState(shouldRenderAll = false, options = {}) {
  const { skipCloudPush = false } = options;
  state.isLocked = false;
  state.updatedAt = Date.now();

  try {
    localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
  } catch (err) {
    console.warn("Erro ao salvar estado local:", err);
    updateSyncStatus("error", "Erro Local");
    if (shouldRenderAll) renderAll();
    return;
  }

  if (firebaseConfigured && firebaseDb && !skipCloudPush && !isApplyingRemoteUpdate) {
    if (!navigator.onLine) {
      updateSyncStatus("offline", "Salvo Local");
    } else if (!canWriteOrReadRealtimeDb()) {
      updateSyncStatus("syncing", "Autenticando...");
    } else if (!firebaseInitialSyncDone) {
      updateSyncStatus("syncing", "Sincronizando...");
    } else {
      pushStateToFirebase();
    }
  } else if (!firebaseConfigured || !navigator.onLine) {
    updateSyncStatus("offline", "Salvo Local");
  }

  if (shouldRenderAll) {
    renderAll();
  }
}

function pushStateToFirebase() {
  if (!canWriteOrReadRealtimeDb()) return;
  const payload = buildCloudSafePayload();

  updateSyncStatus("syncing", "Sincronizando...");
  const stateRef = firebaseDb.ref(FIREBASE_PATHS.STATE);

  stateRef.once("value")
    .then((snap) => {
      if (!canWriteOrReadRealtimeDb()) return null;
      const remoteVal = snap.val();
      if (remoteVal && !isStateEffectivelyEmpty(remoteVal) && isStateEffectivelyEmpty(payload)) {
        console.warn("Bloqueada tentativa de sobrescrever nuvem com dados vazios.");
        updateSyncStatus("online", "Nuvem Protegida");
        return null;
      }
      return stateRef.set(payload);
    })
    .then((res) => {
      if (res !== null && canWriteOrReadRealtimeDb()) {
        updateSyncStatus("online", "Nuvem Online");
      }
    })
    .catch((err) => {
      console.warn("Falha ao enviar ao Firebase, mantido em Salvo Local:", err);
      updateSyncStatus("offline", "Salvo Local");
    });
}

function hasValidFirebaseConfig() {
  return Boolean(
    firebaseConfig &&
    typeof firebaseConfig.apiKey === "string" &&
    firebaseConfig.apiKey.trim() !== "" &&
    typeof firebaseConfig.databaseURL === "string" &&
    firebaseConfig.databaseURL.trim() !== ""
  );
}

function detachRealtimeDatabaseListeners() {
  if (realtimeStateRef && realtimeStateListener) {
    realtimeStateRef.off("value", realtimeStateListener);
  }
  realtimeStateRef = null;
  realtimeStateListener = null;

  if (connectedRef && connectedListener) {
    connectedRef.off("value", connectedListener);
  }
  connectedRef = null;
  connectedListener = null;
}

function attachRealtimeDatabaseListeners() {
  if (!canWriteOrReadRealtimeDb()) return;

  detachRealtimeDatabaseListeners();
  firebaseInitialSyncDone = false;

  realtimeStateRef = firebaseDb.ref(FIREBASE_PATHS.STATE);
  realtimeStateListener = (snap) => {
    if (!canWriteOrReadRealtimeDb()) return;

    const remoteData = snap.val();
    const firstSync = !firebaseInitialSyncDone;
    firebaseInitialSyncDone = true;

    if (!remoteData || isStateEffectivelyEmpty(remoteData)) {
      if (!isStateEffectivelyEmpty(state)) {
        pushStateToFirebase();
      } else {
        updateSyncStatus("online", "Nuvem Online");
      }
      return;
    }

    const localIsEmpty = isStateEffectivelyEmpty(state);
    const remoteUpdatedAt = Number(remoteData.updatedAt || 0);
    const localUpdatedAt = Number(state.updatedAt || 0);

    if (localIsEmpty || remoteUpdatedAt > localUpdatedAt || firstSync) {
      if (firstSync && !localIsEmpty && localUpdatedAt > remoteUpdatedAt) {
        pushStateToFirebase();
        return;
      }

      isApplyingRemoteUpdate = true;
      try {
        state = mergeImportedData(remoteData, false);
        state.isLocked = false;
        localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
        renderAll();
        updateSyncStatus("online", "Nuvem Online");
      } finally {
        isApplyingRemoteUpdate = false;
      }
    }
  };

  realtimeStateRef.on(
    "value",
    realtimeStateListener,
    (err) => {
      console.warn("Erro na sincronização em tempo real do Firebase:", err);
      firebaseInitialSyncDone = true;
      updateSyncStatus("offline", "Salvo Local");
    }
  );

  connectedRef = firebaseDb.ref(".info/connected");
  connectedListener = (snap) => {
    if (!canWriteOrReadRealtimeDb()) return;
    const isConnected = Boolean(snap.val());
    if (isConnected) {
      updateSyncStatus("online", "Nuvem Online");
    } else {
      updateSyncStatus("offline", "Salvo Local");
    }
  };
  connectedRef.on("value", connectedListener);
}

function getStoredAuthPassword() {
  try {
    return localStorage.getItem(FIREBASE_AUTH_PASSWORD_STORAGE_KEY) || "";
  } catch (_) {
    return "";
  }
}

function setStoredAuthPassword(pass) {
  try {
    if (pass) {
      localStorage.setItem(FIREBASE_AUTH_PASSWORD_STORAGE_KEY, pass);
    } else {
      localStorage.removeItem(FIREBASE_AUTH_PASSWORD_STORAGE_KEY);
    }
  } catch (_) {}
}

function signInFirebaseOperator(password) {
  if (!firebaseAuth) return Promise.reject(new Error("Auth indisponível"));
  const cleanPass = String(password || "");
  if (!cleanPass) {
    return Promise.reject(new Error("Senha do operador não informada"));
  }

  return firebaseAuth
    .signInWithEmailAndPassword(FIREBASE_AUTH_EMAIL, cleanPass)
    .then((cred) => {
      setStoredAuthPassword(cleanPass);
      return cred;
    });
}

function initFirebaseRealtimeSync() {
  state.isLocked = false;
  updateLockScreen();

  if (typeof firebase === "undefined" || !hasValidFirebaseConfig()) {
    firebaseConfigured = false;
    isFirebaseAuthenticated = false;
    firebaseInitialSyncDone = true;
    updateSyncStatus("offline", "Salvo Local");
    return;
  }

  try {
    firebaseApp = firebase.apps && firebase.apps.length
      ? firebase.app()
      : firebase.initializeApp(firebaseConfig);

    if (typeof firebase.analytics === "function") {
      try {
        firebaseAnalytics = firebase.analytics(firebaseApp);
      } catch (_) {
        firebaseAnalytics = null;
      }
    }

    firebaseAuth = typeof firebase.auth === "function"
      ? firebase.auth(firebaseApp)
      : null;

    firebaseDb = typeof firebase.database === "function"
      ? firebase.database(firebaseApp)
      : null;

    firebaseConfigured = Boolean(firebaseAuth && firebaseDb);

    if (!firebaseConfigured) {
      firebaseInitialSyncDone = true;
      updateSyncStatus("offline", "Salvo Local");
      return;
    }

    updateSyncStatus("syncing", "Autenticando...");

    firebaseAuth.onAuthStateChanged((user) => {
      if (user && user.email === FIREBASE_AUTH_EMAIL) {
        isFirebaseAuthenticated = true;
        updateSyncStatus("syncing", "Sincronizando...");
        attachRealtimeDatabaseListeners();
      } else {
        isFirebaseAuthenticated = false;
        firebaseInitialSyncDone = false;
        detachRealtimeDatabaseListeners();

        const savedPass = getStoredAuthPassword();
        if (savedPass) {
          updateSyncStatus("syncing", "Autenticando...");
          firebaseAuth
            .signInWithEmailAndPassword(FIREBASE_AUTH_EMAIL, savedPass)
            .catch(() => {
              updateSyncStatus("offline", "Salvo Local");
            });
        } else {
          updateSyncStatus("offline", "Salvo Local");
        }
      }
    });

    const initialPassword =
      document.getElementById("firebase-password-input")?.value ||
      getStoredAuthPassword();

    if (!firebaseAuth.currentUser && initialPassword) {
      signInFirebaseOperator(initialPassword).catch(() => {
        updateSyncStatus("offline", "Salvo Local");
      });
    }

    document.getElementById("firebase-unlock-form")?.addEventListener("submit", (e) => {
      const passInput = document.getElementById("firebase-password-input");
      const opInput = document.getElementById("firebase-operator-input");
      if (opInput && opInput.value.trim()) {
        state.operatorName = opInput.value.trim();
        updateHeaderAndBadges();
      }
      if (passInput && passInput.value) {
        e.preventDefault();
        updateSyncStatus("syncing", "Autenticando...");
        signInFirebaseOperator(passInput.value)
          .then(() => {
            showToast("Autenticado e sincronizado com o Firebase!", "success");
          })
          .catch(() => {
            updateSyncStatus("offline", "Salvo Local");
          });
      }
    });

    window.addEventListener("online", () => {
      if (canWriteOrReadRealtimeDb()) {
        if (!realtimeStateRef) {
          attachRealtimeDatabaseListeners();
        } else if (!isStateEffectivelyEmpty(state)) {
          pushStateToFirebase();
        }
      }
    });

    window.addEventListener("offline", () => {
      updateSyncStatus("offline", "Salvo Local");
    });
  } catch (err) {
    console.warn("Falha ao inicializar Firebase:", err);
    firebaseConfigured = false;
    isFirebaseAuthenticated = false;
    firebaseInitialSyncDone = true;
    updateSyncStatus("offline", "Salvo Local");
  }
}

function updateSyncStatus(mode = "online", label = "Nuvem Online") {
  const badge = document.getElementById("sync-status-indicator");
  const dot = document.getElementById("sync-status-dot");
  const text = document.getElementById("sync-status-text");
  if (!badge || !dot || !text) return;

  badge.classList.remove(
    "sync-status-badge--syncing",
    "sync-status-badge--online",
    "sync-status-badge--offline",
    "sync-status-badge--error"
  );
  dot.classList.remove("bg-amber-400", "bg-emerald-400", "bg-slate-400", "bg-rose-400");

  if (mode === "online") {
    badge.classList.add("sync-status-badge--online");
    dot.classList.add("bg-emerald-400");
  } else if (mode === "error") {
    badge.classList.add("sync-status-badge--error");
    dot.classList.add("bg-rose-400");
  } else if (mode === "offline") {
    badge.classList.add("sync-status-badge--offline");
    dot.classList.add("bg-slate-400");
  } else {
    badge.classList.add("sync-status-badge--syncing");
    dot.classList.add("bg-amber-400");
  }

  text.textContent = label;
}

/* ==========================================================================
   EFEITOS VISUAIS: PAPEL AMASSADO + RASTRO ARCO-ÍRIS
   ========================================================================== */

function triggerSaleLaunchEffect(sourceEl) {
  if (!state.settings.effectsEnabled) return;
  const fxLayer = document.getElementById("fx-layer");
  const targetBag = document.getElementById("bag-icon-target");
  if (!fxLayer || !targetBag) return;

  const srcRect = sourceEl ? sourceEl.getBoundingClientRect() : {
    left: window.innerWidth * 0.65,
    top: window.innerHeight * 0.75,
    width: 120,
    height: 44
  };
  const dstRect = targetBag.getBoundingClientRect();

  const startX = srcRect.left + srcRect.width / 2;
  const startY = srcRect.top + srcRect.height / 2;
  const endX = dstRect.left + dstRect.width / 2;
  const endY = dstRect.top + dstRect.height / 2;

  const paper = document.createElement("div");
  paper.className = "crumpled-paper-flight";
  paper.style.left = `${startX}px`;
  paper.style.top = `${startY}px`;
  fxLayer.appendChild(paper);

  const colors = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#6366f1", "#ec4899"];
  const steps = 14;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const arcLift = Math.sin(t * Math.PI) * 75;
    const px = startX + (endX - startX) * t;
    const py = startY + (endY - startY) * t - arcLift;
    const color = colors[i % colors.length];

    setTimeout(() => {
      if (!state.settings.effectsEnabled) return;
      const particle = document.createElement("div");
      particle.className = "rainbow-trail-particle";
      particle.style.left = `${px}px`;
      particle.style.top = `${py}px`;
      particle.style.backgroundColor = color;
      particle.style.color = color;
      fxLayer.appendChild(particle);
      setTimeout(() => particle.remove(), 660);
    }, i * 34);
  }

  requestAnimationFrame(() => {
    paper.style.left = `${endX}px`;
    paper.style.top = `${endY}px`;
    paper.classList.add("fly");
  });

  setTimeout(() => {
    paper.classList.add("fade-out");
    targetBag.classList.remove("bag-pop");
    void targetBag.offsetWidth;
    targetBag.classList.add("bag-pop");
    setTimeout(() => paper.remove(), 260);
  }, 560);
}

/* ==========================================================================
   TEMAS, NAVEGAÇÃO E ACESSO DIRETO AO PDV
   ========================================================================== */

function applyTheme(themeId) {
  const valid = THEMES.some((t) => t.id === themeId) ? themeId : "midnight";
  state.settings.theme = valid;
  THEMES.forEach((t) => document.body.classList.remove(`theme-${t.id}`));
  document.body.classList.add(`theme-${valid}`);
  renderThemesGrid();
  if (salesChartInstance || categoryChartInstance) {
    renderCharts();
  }
}

function applyEffectsState() {
  const enabled = Boolean(state.settings.effectsEnabled);
  document.body.classList.toggle("effects-disabled", !enabled);
  const label = document.getElementById("effects-status-label");
  if (label) {
    label.textContent = enabled ? "Efeitos: Ativos" : "Efeitos: Desativados";
  }
}

function renderThemesGrid() {
  const grid = document.getElementById("themes-grid");
  if (!grid) return;
  grid.innerHTML = THEMES.map((theme) => {
    const isActive = state.settings.theme === theme.id;
    return `
      <button
        type="button"
        data-theme-select="${escapeHTML(theme.id)}"
        class="p-3 rounded-xl border text-left flex items-center gap-2.5 transition ${
          isActive
            ? "border-indigo-400 bg-indigo-500/20 ring-2 ring-indigo-400/30"
            : "app-card-subtle app-border hover:border-indigo-400/60"
        }"
      >
        <span class="h-5 w-5 rounded-full shrink-0 border border-white/30" style="background:${escapeHTML(theme.swatch)}"></span>
        <span class="text-xs font-extrabold truncate">${escapeHTML(theme.name)}</span>
      </button>
    `;
  }).join("");
}

function switchTab(tabId) {
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== `tab-${tabId}`);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });

  const sidebar = document.getElementById("left-nav-sidebar");
  if (window.innerWidth < 768 && sidebar) {
    sidebar.classList.add("hidden");
  }

  if (tabId === "dashboard") {
    renderDashboard();
  } else if (tabId === "produtos") {
    renderProductsTable();
  } else if (tabId === "movimentacao") {
    renderMovements();
  } else if (tabId === "operador") {
    renderShiftPanel();
  } else if (tabId === "config") {
    fillSettingsForm();
    renderThemesGrid();
    applyEffectsState();
  } else if (tabId === "pdv") {
    renderCategoryBar();
    renderPDVProducts();
    renderCart();
  }
}

function applyTabsOrder() {
  const nav = document.getElementById("side-nav-menu");
  if (!nav || !Array.isArray(state.customTabsOrder)) return;
  const buttons = Array.from(nav.querySelectorAll(".nav-btn"));
  state.customTabsOrder.forEach((tabKey) => {
    const btn = buttons.find((b) => b.dataset.tab === tabKey);
    if (btn) nav.appendChild(btn);
  });
}

function setupDragAndDropTabs() {
  const nav = document.getElementById("side-nav-menu");
  if (!nav) return;
  let draggedBtn = null;

  nav.addEventListener("dragstart", (e) => {
    const btn = e.target.closest(".nav-btn");
    if (!btn) return;
    draggedBtn = btn;
    btn.classList.add("dragging");
  });

  nav.addEventListener("dragover", (e) => {
    e.preventDefault();
    const target = e.target.closest(".nav-btn");
    if (!target || target === draggedBtn) return;
    nav.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("drag-over"));
    target.classList.add("drag-over");
  });

  nav.addEventListener("drop", (e) => {
    e.preventDefault();
    const target = e.target.closest(".nav-btn");
    nav.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.remove("drag-over");
      b.classList.remove("dragging");
    });
    if (!draggedBtn || !target || target === draggedBtn) return;

    const allBtns = Array.from(nav.querySelectorAll(".nav-btn"));
    const draggedIdx = allBtns.indexOf(draggedBtn);
    const targetIdx = allBtns.indexOf(target);
    if (draggedIdx < targetIdx) {
      target.after(draggedBtn);
    } else {
      target.before(draggedBtn);
    }

    state.customTabsOrder = Array.from(nav.querySelectorAll(".nav-btn")).map((b) => b.dataset.tab);
    saveState(false);
    draggedBtn = null;
  });

  nav.addEventListener("dragend", () => {
    nav.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.remove("drag-over");
      b.classList.remove("dragging");
    });
    draggedBtn = null;
  });
}

function updateLockScreen() {
  state.isLocked = false;
  const lockScreen = document.getElementById("lock-screen");
  if (lockScreen) {
    lockScreen.classList.add("hidden");
  }
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}

/* ==========================================================================
   ESTOQUE DISPONÍVEL E CÁLCULO DE PREÇO (VAREJO / ATACADO / NEGOCIADO)
   ========================================================================== */

function getReservedInCart(productId) {
  return cart
    .filter((item) => !item.isCustom && item.productId === productId)
    .reduce((sum, item) => sum + Number(item.qty || 0), 0);
}

function getAvailableStock(product) {
  if (!product) return 0;
  return Math.max(0, Number(product.stock || 0) - getReservedInCart(product.id));
}

function getTotalCartUnits() {
  return cart.reduce((sum, item) => sum + Number(item.qty || 0), 0);
}

function getUnitPriceForProduct(product, qtyInCart = 1) {
  if (!product) return 0;
  const retail = Number(product.price || 0);
  const wholesale = Number(product.costPrice || 0) > 0 ? Number(product.costPrice) : retail;
  const minQty = Number(product.wholesaleMinQty || 0);
  const modeSelect = document.getElementById("pdv-price-mode");
  const mode = modeSelect ? modeSelect.value : "auto";

  if (mode === "retail") return retail;
  if (mode === "wholesale") return wholesale;
  if (mode === "wholesale_cart") {
    return getTotalCartUnits() >= 5 ? wholesale : retail;
  }
  if (minQty > 0 && qtyInCart >= minQty) {
    return wholesale;
  }
  return retail;
}

function recalculateCartUnitPrices() {
  cart.forEach((item) => {
    if (item.isCustom) return;
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod) return;
    item.unitPrice = getUnitPriceForProduct(prod, item.qty);
  });
}

/* ==========================================================================
   FRENTE DE CAIXA (PDV) — CATEGORIAS, GRADE & SACOLA
   ========================================================================== */

function getActivePDVCategories() {
  const uniqueCategories = [];
  const seen = new Set();

  state.products.forEach((prod) => {
    const rawCat = String(prod.category || "").trim();
    if (!rawCat) return;
    const key = normalizeText(rawCat);
    if (!seen.has(key)) {
      seen.add(key);
      uniqueCategories.push(rawCat);
    }
  });

  if (!uniqueCategories.length) {
    return [];
  }

  return ["Todos", ...uniqueCategories];
}

function renderCategoryBar() {
  const bar = document.getElementById("category-filter-bar");
  if (!bar) return;

  const categories = getActivePDVCategories();

  if (!categories.length) {
    activeCategory = "Todos";
    bar.innerHTML = "";
    return;
  }

  if (
    activeCategory !== "Todos" &&
    !categories.some((cat) => normalizeText(cat) === normalizeText(activeCategory))
  ) {
    activeCategory = "Todos";
  }

  bar.innerHTML = categories.map((cat) => {
    const active = normalizeText(activeCategory) === normalizeText(cat);
    return `
      <button type="button" data-category-filter="${escapeHTML(cat)}" class="cat-pill ${active ? "active" : ""}">
        ${escapeHTML(cat)}
      </button>
    `;
  }).join("");
}

function renderPDVProducts() {
  const grid = document.getElementById("pdv-products-grid");
  if (!grid) return;

  const query = normalizeText(document.getElementById("pdv-search-input")?.value || "");
  const filtered = state.products.filter((prod) => {
    const prodCat = String(prod.category || "Outros").trim();
    const matchCat = activeCategory === "Todos" || normalizeText(prodCat) === normalizeText(activeCategory);
    if (!matchCat) return false;
    if (!query) return true;
    const hay = normalizeText([
      prod.code,
      prod.name,
      prod.category,
      prod.size,
      prod.color,
      prod.materialSpec
    ].join(" "));
    return hay.includes(query);
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div class="col-span-full app-card rounded-2xl border p-8 text-center space-y-2">
        <p class="font-bold text-sm">Nenhum produto encontrado</p>
        <p class="app-muted text-xs">Cadastre seus itens em "Produtos & Grade" ou altere o filtro de busca/categoria.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map((prod) => {
    const available = getAvailableStock(prod);
    const isOut = available <= 0;
    const isLow = !isOut && available <= Number(prod.minStock || 0);
    const unitPrice = getUnitPriceForProduct(prod, 1);
    const wholesalePrice = Number(prod.costPrice || 0);

    const mediaBlock = prod.imageUrl
      ? `<img src="${escapeHTML(prod.imageUrl)}" alt="${escapeHTML(prod.name)}" class="w-full h-28 object-cover rounded-xl bg-slate-900/40" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
         <div class="hidden w-full h-28 rounded-xl app-card-subtle border app-border items-center justify-center text-2xl">🛍️</div>`
      : `<div class="w-full h-28 rounded-xl app-card-subtle border app-border flex items-center justify-center text-2xl">🛍️</div>`;

    const stockBadge = isOut
      ? `<span class="text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">Esgotado</span>`
      : isLow
      ? `<span class="text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">Disp: ${available}</span>`
      : `<span class="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Disp: ${available}</span>`;

    return `
      <div
        data-card-add-to-cart="${escapeHTML(prod.id)}"
        class="app-card rounded-2xl border p-3 flex flex-col justify-between gap-2.5 transition hover:border-indigo-400/60 ${isOut ? "opacity-65" : "cursor-pointer"}"
      >
        <div class="space-y-2">
          ${mediaBlock}
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-mono font-bold app-muted truncate">${escapeHTML(prod.code)}</span>
            ${stockBadge}
          </div>
          <div>
            <h3 class="font-extrabold text-xs sm:text-sm leading-snug line-clamp-2">${escapeHTML(prod.name)}</h3>
            <p class="app-muted text-[11px] truncate mt-0.5">
              ${prod.size ? `Tam: <strong>${escapeHTML(prod.size)}</strong>` : ""}
              ${prod.size && prod.color ? " • " : ""}
              ${prod.color ? escapeHTML(prod.color) : ""}
            </p>
          </div>
        </div>

        <div class="pt-2 border-t app-border flex items-end justify-between gap-2">
          <div>
            <div class="text-sm font-extrabold font-mono text-emerald-400">${formatBRL(unitPrice)}</div>
            ${wholesalePrice > 0 && wholesalePrice < prod.price
              ? `<div class="text-[10px] font-mono app-muted">Atac: ${formatBRL(wholesalePrice)} (${prod.wholesaleMinQty || 5}+)</div>`
              : `<div class="text-[10px] app-muted">${escapeHTML(prod.category || "Outros")}</div>`}
          </div>
          <button
            type="button"
            data-add-to-cart="${escapeHTML(prod.id)}"
            ${isOut ? "disabled" : ""}
            class="btn-primary px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            + Add
          </button>
        </div>
      </div>
    `;
  }).join("");
}

function addProductToCart(productId) {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod) return;

  const available = getAvailableStock(prod);
  if (available <= 0) {
    showToast(`Sem estoque disponível para "${prod.name}".`, "warning");
    return;
  }

  const existing = cart.find((item) => !item.isCustom && item.productId === productId);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      uid: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      isCustom: false,
      productId: prod.id,
      code: prod.code,
      name: prod.name,
      category: prod.category,
      size: prod.size || "",
      color: prod.color || "",
      nativePrice: Number(prod.nativePrice || prod.costPrice || 0),
      qty: 1,
      unitPrice: Number(prod.price || 0)
    });
  }

  negotiatedSoldValue = null;
  recalculateCartUnitPrices();
  renderCart();
  renderPDVProducts();
  updateNavBadges();
}

function addCustomItemToCart(name, unitPrice, qty) {
  const cleanName = String(name || "").trim();
  const cleanPrice = Math.max(0, Number(unitPrice || 0));
  const cleanQty = Math.max(1, parseInt(qty, 10) || 1);
  if (!cleanName || cleanPrice <= 0) {
    showToast("Informe nome e valor unitário válidos para o item avulso.", "warning");
    return;
  }

  cart.push({
    uid: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    isCustom: true,
    productId: null,
    code: "AVULSO",
    name: cleanName,
    category: "Outros",
    size: "",
    color: "",
    nativePrice: 0,
    qty: cleanQty,
    unitPrice: cleanPrice
  });

  negotiatedSoldValue = null;
  recalculateCartUnitPrices();
  renderCart();
  updateNavBadges();
  showToast(`Item "${cleanName}" adicionado à sacola.`, "success");
}

function getCartSubtotal() {
  return cart.reduce((sum, item) => sum + Number(item.qty || 0) * Number(item.unitPrice || 0), 0);
}

function getCartRetailSubtotal() {
  return cart.reduce((sum, item) => {
    if (item.isCustom) return sum + Number(item.qty || 0) * Number(item.unitPrice || 0);
    const prod = state.products.find((p) => p.id === item.productId);
    const basePrice = prod ? Number(prod.price || item.unitPrice || 0) : Number(item.unitPrice || 0);
    return sum + Number(item.qty || 0) * basePrice;
  }, 0);
}

function getCartEstimatedCost() {
  return cart.reduce((sum, item) => {
    if (item.isCustom) return sum;
    const prod = state.products.find((p) => p.id === item.productId);
    const cost = prod ? Number(prod.nativePrice || prod.costPrice || 0) : Number(item.nativePrice || 0);
    return sum + Number(item.qty || 0) * cost;
  }, 0);
}

function renderCart() {
  const container = document.getElementById("cart-items-container");
  const countLabel = document.getElementById("cart-item-count-label");
  const totalUnits = getTotalCartUnits();

  if (countLabel) {
    countLabel.textContent = `${totalUnits} ${totalUnits === 1 ? "item" : "itens"} na sacola`;
  }

  if (container) {
    if (!cart.length) {
      container.innerHTML = `
        <div class="p-6 text-center space-y-1">
          <p class="text-xs font-bold app-muted">Sacola vazia</p>
          <p class="text-[11px] app-muted">Clique em um produto da grade ou adicione um item avulso.</p>
        </div>
      `;
    } else {
      container.innerHTML = cart.map((item) => {
        const lineTotal = Number(item.qty || 0) * Number(item.unitPrice || 0);
        return `
          <div class="p-3 flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0 flex-1">
              <div class="font-extrabold truncate">${escapeHTML(item.name)}</div>
              <div class="app-muted text-[11px] font-mono flex flex-wrap items-center gap-1.5 mt-0.5">
                <span>${escapeHTML(item.code)}</span>
                ${item.size ? `<span>• ${escapeHTML(item.size)}</span>` : ""}
                ${item.color ? `<span>• ${escapeHTML(item.color)}</span>` : ""}
              </div>
              <div class="flex items-center gap-1.5 mt-1.5">
                <span class="app-muted text-[10px]">Unit:</span>
                <input
                  type="text"
                  inputmode="numeric"
                  data-cart-unit-price="${escapeHTML(item.uid)}"
                  value="${escapeHTML(formatBRL(item.unitPrice))}"
                  class="app-input w-24 rounded-lg border px-2 py-0.5 text-[11px] font-mono font-bold focus:outline-none"
                />
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-cart-dec="${escapeHTML(item.uid)}"
                class="w-6 h-6 rounded-lg btn-secondary font-bold flex items-center justify-center"
              >-</button>
              <span class="font-mono font-extrabold w-5 text-center">${item.qty}</span>
              <button
                type="button"
                data-cart-inc="${escapeHTML(item.uid)}"
                class="w-6 h-6 rounded-lg btn-secondary font-bold flex items-center justify-center"
              >+</button>
              <div class="w-20 text-right font-mono font-extrabold text-emerald-400">
                ${formatBRL(lineTotal)}
              </div>
              <button
                type="button"
                data-cart-remove="${escapeHTML(item.uid)}"
                title="Remover item"
                class="text-rose-400 hover:text-rose-300 px-1 font-bold"
              >✕</button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  updateCartFinancialSummary();
}

function updateCartFinancialSummary() {
  const subtotal = getCartSubtotal();
  const retailSubtotal = getCartRetailSubtotal();
  const wholesaleSavings = Math.max(0, retailSubtotal - subtotal);

  const savingsBanner = document.getElementById("wholesale-savings-banner");
  const savingsAmount = document.getElementById("wholesale-savings-amount");
  if (savingsBanner && savingsAmount) {
    if (wholesaleSavings > 0.009) {
      savingsBanner.classList.remove("hidden");
      savingsAmount.textContent = `Economia: ${formatBRL(wholesaleSavings)}`;
    } else {
      savingsBanner.classList.add("hidden");
    }
  }

  const soldInput = document.getElementById("sold-product-value-input");
  const negotiatedHint = document.getElementById("negotiated-mode-hint");

  let baseSoldValue = subtotal;
  if (negotiatedSoldValue !== null) {
    baseSoldValue = negotiatedSoldValue;
    if (negotiatedHint) negotiatedHint.classList.remove("hidden");
  } else {
    if (soldInput && document.activeElement !== soldInput) {
      soldInput.value = formatBRL(subtotal);
    }
    if (negotiatedHint) negotiatedHint.classList.add("hidden");
  }

  const discountInput = document.getElementById("discount-input");
  const expenseInput = document.getElementById("expense-amount-input");
  const entryInput = document.getElementById("entry-amount-input");

  const discountVal = Math.max(0, parseBRL(discountInput?.value || 0));
  const expenseVal = Math.max(0, parseBRL(expenseInput?.value || 0));
  const totalNet = Math.max(0, baseSoldValue - discountVal);

  const totalDisplay = document.getElementById("cart-total-display");
  if (totalDisplay) {
    totalDisplay.textContent = formatBRL(totalNet);
  }

  const estimatedCost = getCartEstimatedCost();
  const estProfit = totalNet - estimatedCost - expenseVal;
  const profitEl = document.getElementById("bag-estimated-profit-display");
  if (profitEl) {
    profitEl.textContent = formatBRL(estProfit);
    profitEl.className = estProfit >= 0 ? "text-emerald-300" : "text-rose-400";
  }

  const entryVal = Math.max(0, parseBRL(entryInput?.value || 0));
  const remaining = Math.max(0, totalNet - entryVal);
  const remainingBox = document.getElementById("remaining-status-box");
  const remainingLabel = document.getElementById("remaining-status-label");
  const remainingDisplay = document.getElementById("remaining-amount-display");

  if (remainingBox && remainingLabel && remainingDisplay) {
    remainingBox.classList.remove("status-paid-green", "status-pending-red");
    if (remaining <= 0.009) {
      remainingBox.classList.add("status-paid-green");
      remainingLabel.textContent = "Status: Quitado";
      remainingDisplay.textContent = formatBRL(0);
    } else {
      remainingBox.classList.add("status-pending-red");
      remainingLabel.textContent = "Falta Pagar (Saldo)";
      remainingDisplay.textContent = formatBRL(remaining);
    }
  }

  updateCashChangeDisplay(totalNet, entryVal);
}

function updateCashChangeDisplay(totalNet, entryVal) {
  const cashBox = document.getElementById("cash-change-box");
  const receivedInput = document.getElementById("cash-received-input");
  const changeOutput = document.getElementById("cash-change-output");
  if (!cashBox || !receivedInput || !changeOutput) return;

  if (activePaymentMethod !== "DINHEIRO") {
    cashBox.classList.add("hidden");
    return;
  }
  cashBox.classList.remove("hidden");

  const received = parseBRL(receivedInput.value);
  const referenceAmount = entryVal > 0 ? entryVal : totalNet;
  const change = Math.max(0, received - referenceAmount);
  changeOutput.textContent = formatBRL(change);
}

function syncPaymentMethodButtons() {
  if (!["DINHEIRO", "PIX"].includes(activePaymentMethod)) {
    activePaymentMethod = "DINHEIRO";
  }
  document.querySelectorAll(".payment-choice-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.paymentMethod === activePaymentMethod);
  });
}

function clearCartFields() {
  cart = [];
  negotiatedSoldValue = null;

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };

  setVal("sold-product-value-input", formatBRL(0));
  setVal("discount-input", formatBRL(0));
  setVal("expense-amount-input", formatBRL(0));
  setVal("expense-recipient-input", "");
  setVal("entry-amount-input", formatBRL(0));
  setVal("cash-received-input", formatBRL(0));
  setVal("customer-name-input", "");
  setVal("customer-phone-input", "");
  setVal("customer-cpf-input", "");
  setVal("bag-type-select", "");
  setVal("bag-custom-size-input", "");
  setVal("customer-obs-input", "");

  renderCart();
  renderPDVProducts();
  updateNavBadges();
}

/* ==========================================================================
   FINALIZAÇÃO DE VENDA, PIX & CUPOM NÃO FISCAL
   ========================================================================== */

function buildSalePayloadFromCart() {
  const subtotal = getCartSubtotal();
  const baseSold = negotiatedSoldValue !== null ? negotiatedSoldValue : subtotal;
  const discount = Math.max(0, parseBRL(document.getElementById("discount-input")?.value || 0));
  const expenseAmount = Math.max(0, parseBRL(document.getElementById("expense-amount-input")?.value || 0));
  const expenseRecipient = String(document.getElementById("expense-recipient-input")?.value || "").trim();
  const totalNet = Math.max(0, baseSold - discount);

  if (!cart.length && totalNet <= 0) {
    showToast("Adicione itens à sacola ou informe um valor vendido.", "warning");
    return null;
  }

  const rawEntry = parseBRL(document.getElementById("entry-amount-input")?.value || 0);
  const paidAmount = rawEntry > 0 ? Math.min(totalNet, rawEntry) : totalNet;
  const remainingAmount = Math.max(0, totalNet - paidAmount);

  const itemsSnapshot = cart.map((item) => {
    const prod = !item.isCustom ? state.products.find((p) => p.id === item.productId) : null;
    const unitCost = prod
      ? Number(prod.nativePrice || prod.costPrice || 0)
      : Number(item.nativePrice || 0);
    return {
      isCustom: Boolean(item.isCustom),
      productId: item.productId || null,
      code: item.code || "ITEM",
      name: item.name,
      category: item.category || "Outros",
      size: item.size || "",
      color: item.color || "",
      qty: Number(item.qty || 1),
      unitPrice: Number(item.unitPrice || 0),
      unitCost
    };
  });

  const totalCost = itemsSnapshot.reduce((sum, i) => sum + i.qty * i.unitCost, 0);
  const netProfit = totalNet - totalCost - expenseAmount;
  const paymentMethod = ["DINHEIRO", "PIX"].includes(activePaymentMethod) ? activePaymentMethod : "DINHEIRO";

  return {
    id: `VND-${Date.now().toString().slice(-6)}`,
    createdAt: nowISO(),
    dateKey: formatDateKey(new Date()),
    operator: state.operatorName || "Caixa",
    customerName: String(document.getElementById("customer-name-input")?.value || "").trim() || "Cliente Balcão",
    customerPhone: String(document.getElementById("customer-phone-input")?.value || "").trim(),
    customerCpf: String(document.getElementById("customer-cpf-input")?.value || "").trim(),
    productType: String(document.getElementById("bag-type-select")?.value || "").trim(),
    customSize: String(document.getElementById("bag-custom-size-input")?.value || "").trim(),
    observation: String(document.getElementById("customer-obs-input")?.value || "").trim(),
    items: itemsSnapshot,
    subtotal,
    discount,
    total: totalNet,
    paidAmount,
    remainingAmount,
    status: remainingAmount <= 0.009 ? "PAGO" : "PENDENTE",
    paymentMethod,
    cashReceived: paymentMethod === "DINHEIRO" ? parseBRL(document.getElementById("cash-received-input")?.value || 0) : 0,
    expenseAmount,
    expenseRecipient,
    totalCost,
    netProfit,
    reversed: false
  };
}

function finalizeSaleRecord(saleData, sourceBtnEl = null) {
  saleData.items.forEach((item) => {
    if (item.isCustom || !item.productId) return;
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod) return;
    const before = Number(prod.stock || 0);
    const after = Math.max(0, before - Number(item.qty || 0));
    prod.stock = after;

    state.stockMovements.unshift({
      id: `STK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: saleData.createdAt,
      type: "SAIDA_VENDA",
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      qty: Number(item.qty || 0),
      reason: `Venda ${saleData.id} (${saleData.customerName})`,
      responsible: saleData.operator
    });
  });

  state.sales.unshift(saleData);

  state.movements.unshift({
    id: `MOV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    saleId: saleData.id,
    createdAt: saleData.createdAt,
    dateKey: saleData.dateKey,
    type: "venda",
    description: `Venda ${saleData.id} — ${saleData.customerName}`,
    grossAmount: saleData.subtotal,
    discount: saleData.discount,
    total: saleData.total,
    paidAmount: saleData.paidAmount,
    remainingAmount: saleData.remainingAmount,
    paymentMethod: saleData.paymentMethod,
    reversed: false
  });

  if (saleData.expenseAmount > 0) {
    state.movements.unshift({
      id: `EXP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      saleId: saleData.id,
      createdAt: saleData.createdAt,
      dateKey: saleData.dateKey,
      type: "saida",
      description: saleData.expenseRecipient
        ? `Despesa (${saleData.id}): ${saleData.expenseRecipient}`
        : `Despesa vinculada à venda ${saleData.id}`,
      grossAmount: saleData.expenseAmount,
      discount: 0,
      total: saleData.expenseAmount,
      paidAmount: saleData.expenseAmount,
      remainingAmount: 0,
      paymentMethod: saleData.paymentMethod,
      reversed: false
    });
  }

  if (state.shift?.isOpen && saleData.paymentMethod === "DINHEIRO" && saleData.paidAmount > 0) {
    state.shift.logs.unshift({
      id: `SLG-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: saleData.createdAt,
      type: "VENDA_DINHEIRO",
      operator: saleData.operator,
      turn: state.shift.turn,
      amount: saleData.paidAmount,
      note: `Venda ${saleData.id} (${saleData.customerName})`
    });
  }

  triggerSaleLaunchEffect(sourceBtnEl || document.getElementById("checkout-submit-btn"));
  clearCartFields();
  saveState(true);
  showToast(`Venda ${saleData.id} concluída com sucesso!`, "success");

  /* Direciona automaticamente para a aba Vendas e Movimentações após efetuar/finalizar a venda */
  switchTab("movimentacao");
  openReceiptModal(saleData);
}

/* ==========================================================================
   GERADOR PIX BR CODE (EMV + CRC16 CCITT)
   ========================================================================== */

function emvField(id, value) {
  const str = String(value ?? "");
  const len = String(str.length).padStart(2, "0");
  return `${id}${len}${str}`;
}

function crc16CCITT(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function buildPixBRCode({ key, merchant, city, amount, txid = "PDVUNIF" }) {
  const cleanKey = String(key || "").trim();
  if (!cleanKey) return "";

  const cleanMerchant = String(merchant || "LOJA PDV")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .slice(0, 25) || "LOJA PDV";

  const cleanCity = String(city || "FORTALEZA")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9\s]/g, "")
    .trim()
    .slice(0, 15) || "FORTALEZA";

  const gui = emvField("00", "br.gov.bcb.pix");
  const keyField = emvField("01", cleanKey);
  const merchantAccountInfo = emvField("26", gui + keyField);

  const amountStr = Number(amount || 0) > 0 ? Number(amount).toFixed(2) : null;
  const amountField = amountStr ? emvField("54", amountStr) : "";

  const cleanTxid = String(txid || "PDVUNIF").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "PDVUNIF";
  const additionalDataField = emvField("62", emvField("05", cleanTxid));

  const partial =
    emvField("00", "01") +
    merchantAccountInfo +
    emvField("52", "0000") +
    emvField("53", "986") +
    amountField +
    emvField("58", "BR") +
    emvField("59", cleanMerchant) +
    emvField("60", cleanCity) +
    additionalDataField +
    "6304";

  return partial + crc16CCITT(partial);
}

function openPixModalForSale(saleData) {
  pendingPixSaleData = saleData;
  const amountToCharge = saleData.paidAmount > 0 ? saleData.paidAmount : saleData.total;
  const pixKey = String(state.settings.pixKey || "").trim();

  document.getElementById("pix-modal-sale-id").textContent = `#${saleData.id}`;
  document.getElementById("pix-modal-amount").textContent = formatBRL(amountToCharge);
  document.getElementById("pix-modal-key-display").textContent = pixKey || "Não configurada";

  const warnEl = document.getElementById("pix-warning-msg");
  const qrContainer = document.getElementById("pix-qrcode-canvas");
  if (qrContainer) qrContainer.innerHTML = "";

  const payload = buildPixBRCode({
    key: pixKey,
    merchant: state.settings.pixMerchant,
    city: state.settings.pixCity,
    amount: amountToCharge,
    txid: saleData.id
  });

  if (warnEl) {
    warnEl.classList.toggle("hidden", Boolean(pixKey));
  }

  if (payload && typeof QRCode !== "undefined" && qrContainer) {
    new QRCode(qrContainer, {
      text: payload,
      width: 176,
      height: 176,
      colorDark: "#0f172a",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.M
    });
  }

  const copyBtn = document.getElementById("copy-pix-payload-btn");
  if (copyBtn) {
    copyBtn.dataset.pixPayload = payload || pixKey;
    copyBtn.textContent = "Copiar Código PIX (Copia e Cola)";
  }

  openModal("pix-payment-modal");
}

/* ==========================================================================
   CUPOM NÃO FISCAL, IMPRESSÃO, BLUETOOTH & WHATSAPP
   ========================================================================== */

function formatReceiptText(sale) {
  const s = state.settings;
  const lines = [];
  lines.push("========================================");
  lines.push((s.storeName || "PDV UNIFICADO").toUpperCase());
  if (s.slogan) lines.push(s.slogan);
  if (s.cnpj) lines.push(`CNPJ: ${s.cnpj}`);
  if (s.phone) lines.push(`Fone: ${s.phone}`);
  lines.push("----------------------------------------");
  lines.push(`COMPROVANTE: ${sale.id}`);
  lines.push(`DATA/HORA:   ${formatDateTimeBR(sale.createdAt)}`);
  lines.push(`OPERADOR:    ${sale.operator || "Caixa"}`);
  lines.push(`CLIENTE:     ${sale.customerName || "Cliente Balcão"}`);
  if (sale.customerPhone) lines.push(`TEL CLIENTE: ${sale.customerPhone}`);
  if (sale.customerCpf) lines.push(`CPF:         ${sale.customerCpf}`);
  if (sale.productType) lines.push(`TIPO:        ${sale.productType}`);
  if (sale.customSize) lines.push(`TAMANHO:     ${sale.customSize}`);
  lines.push("----------------------------------------");
  lines.push("ITENS:");

  (sale.items || []).forEach((item) => {
    const lineTotal = Number(item.qty || 0) * Number(item.unitPrice || 0);
    const meta = [item.size, item.color].filter(Boolean).join(" / ");
    lines.push(`* ${item.name}${meta ? ` (${meta})` : ""}`);
    lines.push(`  ${item.qty} x ${formatBRL(item.unitPrice)} = ${formatBRL(lineTotal)}`);
  });

  lines.push("----------------------------------------");
  lines.push(`SUBTOTAL:    ${formatBRL(sale.subtotal)}`);
  if (sale.discount > 0) lines.push(`DESCONTO:    -${formatBRL(sale.discount)}`);
  lines.push(`TOTAL:       ${formatBRL(sale.total)}`);
  lines.push(`PAGAMENTO:   ${sale.paymentMethod}`);
  lines.push(`PAGO/ENTRADA:${formatBRL(sale.paidAmount)}`);
  if (sale.remainingAmount > 0.009) {
    lines.push(`FALTA PAGAR: ${formatBRL(sale.remainingAmount)} [PENDENTE]`);
  } else {
    lines.push(`STATUS:      QUITADO`);
  }
  if (sale.paymentMethod === "DINHEIRO" && sale.cashReceived > 0) {
    const troco = Math.max(0, sale.cashReceived - (sale.paidAmount > 0 ? sale.paidAmount : sale.total));
    lines.push(`RECEBIDO:    ${formatBRL(sale.cashReceived)}`);
    lines.push(`TROCO:       ${formatBRL(troco)}`);
  }
  if (sale.observation) {
    lines.push("----------------------------------------");
    lines.push(`OBS: ${sale.observation}`);
  }
  if (sale.reversed) {
    lines.push("----------------------------------------");
    lines.push("*** VENDA ESTORNADA ***");
  }
  lines.push("========================================");
  lines.push("Obrigado pela preferência!");
  return lines.join("\n");
}

function buildManualMovementReceipt(mov) {
  return {
    id: mov.id,
    createdAt: mov.createdAt,
    operator: state.operatorName || "Caixa",
    customerName: mov.description || "Registro",
    customerPhone: "",
    customerCpf: "",
    productType: "",
    customSize: "",
    observation: "",
    items: [
      {
        name: mov.description || (mov.type === "saida" ? "Saída / Despesa" : "Lançamento"),
        qty: 1,
        unitPrice: Number(mov.total || 0),
        size: "",
        color: ""
      }
    ],
    subtotal: Number(mov.grossAmount ?? mov.total ?? 0),
    discount: Number(mov.discount || 0),
    total: Number(mov.total || 0),
    paidAmount: Number(mov.paidAmount ?? mov.total ?? 0),
    remainingAmount: Number(mov.remainingAmount || 0),
    paymentMethod: mov.paymentMethod || "DINHEIRO",
    cashReceived: 0,
    reversed: Boolean(mov.reversed)
  };
}

function openReceiptModal(sale) {
  if (!sale) return;
  activeReceiptSale = sale;
  const pre = document.getElementById("receipt-pre-content");
  if (pre) pre.textContent = formatReceiptText(sale);
  openModal("receipt-modal");
}

function printReceiptNow(sale) {
  const printArea = document.getElementById("print-area");
  if (!printArea || !sale) return;
  printArea.innerHTML = `<pre style="font-family:monospace;font-size:12px;white-space:pre-wrap;padding:12px;">${escapeHTML(formatReceiptText(sale))}</pre>`;
  window.print();
}

async function sendReceiptViaBluetooth(sale) {
  const text = formatReceiptText(sale);
  if (!navigator.bluetooth) {
    showToast("Web Bluetooth não suportado neste navegador. Copiando cupom...", "warning");
    try { await navigator.clipboard.writeText(text); } catch (_) {}
    return;
  }
  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ["000018f0-0000-1000-8000-00805f9b34fb"]
    });
    showToast(`Dispositivo "${device.name || "Impressora"}" selecionado.`, "success");
  } catch (err) {
    showToast("Impressão Bluetooth cancelada ou indisponível.", "info");
  }
}

function openWhatsAppModalWithSale(sale) {
  if (!sale) return;
  activeReceiptSale = sale;
  const phoneInput = document.getElementById("whatsapp-target-input");
  const errEl = document.getElementById("whatsapp-phone-error");
  if (phoneInput) phoneInput.value = formatPhoneBR(sale.customerPhone || "");
  if (errEl) errEl.classList.add("hidden");
  openModal("whatsapp-modal");
}

/* ==========================================================================
   PRODUTOS, ETIQUETAS CODE 128 & MOVIMENTAÇÕES DE ESTOQUE
   ========================================================================== */

function hasCategoryExtraFields(category) {
  return ["Blusas", "Camisetas", "Conjuntos", "Personalizados/Serigrafia", "Sacolas"].includes(category);
}

function toggleCategoryExtraFields() {
  const cat = document.getElementById("prod-category-field")?.value || "";
  const wrap = document.getElementById("category-extra-fields-wrap");
  if (wrap) {
    wrap.classList.toggle("hidden", !hasCategoryExtraFields(cat));
  }
}

function openProductModal(productId = null) {
  const form = document.getElementById("product-form");
  const title = document.getElementById("product-modal-title");
  if (!form || !title) return;
  form.reset();

  if (productId) {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return;
    title.textContent = "Editar Produto";
    document.getElementById("prod-id-field").value = prod.id;
    document.getElementById("prod-code-field").value = prod.code || "";
    document.getElementById("prod-name-field").value = prod.name || "";
    document.getElementById("prod-category-field").value = prod.category || "Outros";
    document.getElementById("prod-size-field").value = prod.size || "";
    document.getElementById("prod-color-field").value = prod.color || "";
    document.getElementById("prod-image-url-field").value = prod.imageUrl || "";
    document.getElementById("prod-weight-kg-field").value = prod.weightKg || "";
    document.getElementById("prod-material-spec-field").value = prod.materialSpec || "";
    document.getElementById("prod-native-price-field").value = formatBRL(prod.nativePrice || 0);
    document.getElementById("prod-cost-price-field").value = formatBRL(prod.costPrice || 0);
    document.getElementById("prod-price-field").value = formatBRL(prod.price || 0);
    document.getElementById("prod-wholesale-min-qty-field").value = prod.wholesaleMinQty ?? 5;
    document.getElementById("prod-stock-field").value = prod.stock ?? 0;
    document.getElementById("prod-min-stock-field").value = prod.minStock ?? 3;
  } else {
    title.textContent = "Cadastrar Produto";
    document.getElementById("prod-id-field").value = "";
    document.getElementById("prod-code-field").value = `SKU-${Math.floor(1000 + Math.random() * 9000)}`;
    document.getElementById("prod-native-price-field").value = formatBRL(0);
    document.getElementById("prod-cost-price-field").value = formatBRL(0);
    document.getElementById("prod-price-field").value = formatBRL(0);
    document.getElementById("prod-wholesale-min-qty-field").value = 5;
    document.getElementById("prod-stock-field").value = 10;
    document.getElementById("prod-min-stock-field").value = 3;
  }

  toggleCategoryExtraFields();
  openModal("product-modal");
}

function getFilteredCatalogProducts() {
  const q = normalizeText(document.getElementById("catalog-search-input")?.value || "");
  const cat = document.getElementById("prod-filter-cat")?.value || "ALL";
  const stockFilter = document.getElementById("prod-filter-stock")?.value || "ALL";

  return state.products.filter((p) => {
    if (cat !== "ALL" && normalizeText(p.category) !== normalizeText(cat)) return false;
    const st = Number(p.stock || 0);
    const minSt = Number(p.minStock || 0);
    if (stockFilter === "OUT" && st > 0) return false;
    if (stockFilter === "LOW" && !(st > 0 && st <= minSt)) return false;
    if (!q) return true;
    const hay = normalizeText([p.code, p.name, p.category, p.size, p.color].join(" "));
    return hay.includes(q);
  });
}

function renderProductsTable() {
  const tbody = document.getElementById("products-table-body");
  if (!tbody) return;

  const list = getFilteredCatalogProducts();
  updateSelectedLabelsBadge();

  if (!list.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="12" class="py-8 px-4 text-center app-muted text-xs">
          Nenhum produto cadastrado ou encontrado nos filtros selecionados.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = list.map((prod) => {
    const checked = selectedProductIds.has(prod.id) ? "checked" : "";
    const st = Number(prod.stock || 0);
    const minSt = Number(prod.minStock || 0);
    const stockColor = st <= 0
      ? "text-rose-400 font-extrabold"
      : st <= minSt
      ? "text-amber-300 font-extrabold"
      : "text-emerald-400 font-bold";

    return `
      <tr class="hover:bg-white/[0.02] transition">
        <td class="py-3 px-3 text-center">
          <input type="checkbox" data-select-prod="${escapeHTML(prod.id)}" ${checked} class="rounded accent-indigo-500 cursor-pointer" />
        </td>
        <td class="py-3 px-3 font-mono text-xs">
          <div class="flex items-center gap-1.5">
            <span>${escapeHTML(prod.code)}</span>
            <button
              type="button"
              data-copy-code="${escapeHTML(prod.code)}"
              title="Copiar código"
              class="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/15 text-[10px] font-sans font-bold transition"
            >📋</button>
          </div>
        </td>
        <td class="py-3 px-3">
          <div class="font-bold">${escapeHTML(prod.name)}</div>
          <div class="text-[11px] app-muted">${escapeHTML(prod.color || "—")}</div>
        </td>
        <td class="py-3 px-3 text-xs">${escapeHTML(prod.category)}</td>
        <td class="py-3 px-3 text-center font-mono text-xs">${escapeHTML(prod.size || "—")}</td>
        <td class="py-3 px-3 text-right font-mono text-xs">${formatBRL(prod.nativePrice)}</td>
        <td class="py-3 px-3 text-right font-mono text-xs font-bold text-emerald-400">${formatBRL(prod.price)}</td>
        <td class="py-3 px-3 text-right font-mono text-xs text-cyan-300">${formatBRL(prod.costPrice)}</td>
        <td class="py-3 px-3 text-center font-mono text-xs">${prod.wholesaleMinQty || 0}</td>
        <td class="py-3 px-3 text-center font-mono text-xs ${stockColor}">${st}</td>
        <td class="py-3 px-3 text-center font-mono text-xs app-muted">${minSt}</td>
        <td class="py-3 px-3 text-right whitespace-nowrap">
          <button type="button" data-edit-prod="${escapeHTML(prod.id)}" class="btn-secondary px-2.5 py-1 rounded-lg text-xs font-bold mr-1">
            Editar
          </button>
          <button type="button" data-delete-prod="${escapeHTML(prod.id)}" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-600/20 text-rose-300 hover:bg-rose-600/30">
            Excluir
          </button>
        </td>
      </tr>
    `;
  }).join("");
}

function updateSelectedLabelsBadge() {
  const badge = document.getElementById("selected-labels-count");
  if (badge) badge.textContent = String(selectedProductIds.size);
}

function openBatchLabelsModal() {
  if (!selectedProductIds.size) {
    showToast("Selecione pelo menos um produto na tabela para imprimir etiquetas.", "warning");
    return;
  }
  const listEl = document.getElementById("batch-labels-selected-list");
  if (listEl) {
    const chosen = state.products.filter((p) => selectedProductIds.has(p.id));
    listEl.innerHTML = chosen.map((p) => `
      <div class="app-card-subtle rounded-xl border app-border px-3.5 py-2 flex items-center justify-between text-xs">
        <div>
          <strong class="font-mono">${escapeHTML(p.code)}</strong> — <span>${escapeHTML(p.name)}</span>
        </div>
        <span class="font-mono font-bold text-emerald-400">${formatBRL(p.price)}</span>
      </div>
    `).join("");
  }
  openModal("batch-labels-modal");
}

function printBatchLabels() {
  const qtyPerItem = Math.max(1, Math.min(100, parseInt(document.getElementById("batch-label-qty")?.value || "1", 10) || 1));
  const chosen = state.products.filter((p) => selectedProductIds.has(p.id));
  if (!chosen.length) return;

  const printArea = document.getElementById("print-area");
  if (!printArea) return;

  const cards = [];
  chosen.forEach((prod, idx) => {
    for (let i = 0; i < qtyPerItem; i++) {
      const svgId = `barcode-svg-${idx}-${i}`;
      cards.push(`
        <div style="width:220px;border:1px dashed #334155;border-radius:8px;padding:8px;margin:6px;display:inline-block;text-align:center;color:#000;background:#fff;page-break-inside:avoid;">
          <div style="font-size:10px;font-weight:700;text-transform:uppercase;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${escapeHTML(state.settings.storeName || "PDV")}</div>
          <div style="font-size:11px;font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${escapeHTML(prod.name)}</div>
          <div style="font-size:10px;color:#334155;">${escapeHTML([prod.size, prod.color].filter(Boolean).join(" • "))}</div>
          <svg id="${svgId}" style="width:100%;height:42px;margin-top:4px;"></svg>
          <div style="font-size:13px;font-weight:800;font-family:monospace;margin-top:2px;">${formatBRL(prod.price)}</div>
        </div>
      `);
    }
  });

  printArea.innerHTML = `<div style="display:flex;flex-wrap:wrap;padding:8px;">${cards.join("")}</div>`;

  if (typeof JsBarcode !== "undefined") {
    chosen.forEach((prod, idx) => {
      for (let i = 0; i < qtyPerItem; i++) {
        const svgEl = document.getElementById(`barcode-svg-${idx}-${i}`);
        if (svgEl) {
          try {
            JsBarcode(svgEl, String(prod.code || "0000"), {
              format: "CODE128",
              width: 1.4,
              height: 36,
              displayValue: true,
              fontSize: 10,
              margin: 0
            });
          } catch (_) {}
        }
      }
    });
  }

  closeModal("batch-labels-modal");
  window.print();
}

function openStockMovementModal(type = "ENTRADA") {
  const title = document.getElementById("stock-movement-modal-title");
  const typeField = document.getElementById("stock-mov-type");
  const select = document.getElementById("stock-mov-product-id");
  const respInput = document.getElementById("stock-mov-responsible");
  const reasonInput = document.getElementById("stock-mov-reason");
  const qtyInput = document.getElementById("stock-mov-qty");

  if (!state.products.length) {
    showToast("Cadastre ao menos um produto antes de movimentar o estoque.", "warning");
    return;
  }

  if (typeField) typeField.value = type;
  if (title) title.textContent = type === "ENTRADA" ? "Registrar Entrada de Estoque" : "Registrar Saída de Estoque";
  if (qtyInput) qtyInput.value = 1;
  if (respInput) respInput.value = state.operatorName || "Caixa";
  if (reasonInput) reasonInput.value = "";

  if (select) {
    select.innerHTML = state.products.map((p) => `
      <option value="${escapeHTML(p.id)}">${escapeHTML(p.code)} — ${escapeHTML(p.name)} (Estoque: ${p.stock})</option>
    `).join("");
  }

  openModal("stock-movement-modal");
}

/* ==========================================================================
   VENDAS, ESTORNO, ABATIMENTO DE PENDÊNCIA, EXCLUSÃO & MOVIMENTAÇÕES
   ========================================================================== */

function settleSaleRemainingBalance(saleId) {
  const sale = state.sales.find((s) => s.id === saleId);
  if (!sale || sale.reversed || sale.remainingAmount <= 0.009) return;

  const settled = sale.remainingAmount;
  sale.paidAmount = Number(sale.paidAmount || 0) + settled;
  sale.remainingAmount = 0;
  sale.status = "PAGO";

  const linkedMov = state.movements.find((m) => m.saleId === sale.id && m.type === "venda");
  if (linkedMov) {
    linkedMov.paidAmount = sale.paidAmount;
    linkedMov.remainingAmount = 0;
  }

  state.movements.unshift({
    id: `SET-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    saleId: sale.id,
    createdAt: nowISO(),
    dateKey: formatDateKey(new Date()),
    type: "venda",
    description: `Recebimento de saldo pendente (${sale.id} — ${sale.customerName})`,
    grossAmount: settled,
    discount: 0,
    total: settled,
    paidAmount: settled,
    remainingAmount: 0,
    paymentMethod: sale.paymentMethod || "DINHEIRO",
    reversed: false
  });

  saveState(true);
  showToast(`Saldo de ${formatBRL(settled)} da venda ${sale.id} quitado!`, "success");
}

function reverseSale(saleId) {
  const sale = state.sales.find((s) => s.id === saleId);
  if (!sale || sale.reversed) return;

  sale.reversed = true;
  sale.status = "ESTORNADA";

  (sale.items || []).forEach((item) => {
    if (item.isCustom || !item.productId) return;
    const prod = state.products.find((p) => p.id === item.productId);
    if (!prod) return;
    prod.stock = Number(prod.stock || 0) + Number(item.qty || 0);

    state.stockMovements.unshift({
      id: `STK-REV-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: nowISO(),
      type: "ENTRADA_ESTORNO",
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      qty: Number(item.qty || 0),
      reason: `Estorno da venda ${sale.id}`,
      responsible: state.operatorName || "Caixa"
    });
  });

  state.movements.forEach((m) => {
    if (m.saleId === sale.id) {
      m.reversed = true;
    }
  });

  saveState(true);
  showToast(`Venda ${sale.id} estornada e estoque devolvido.`, "info");
}

function requestDeleteRecord(kind, id) {
  pendingDeleteRecord = { kind, id };
  const textEl = document.getElementById("confirm-delete-record-text");

  if (kind === "sale") {
    const sale = state.sales.find((s) => s.id === id);
    if (!sale) return;
    if (textEl) {
      textEl.textContent = `Deseja realmente apagar a venda ${sale.id} (${sale.customerName} — ${formatBRL(sale.total)})?`;
    }
  } else {
    const mov = state.movements.find((m) => m.id === id);
    if (!mov) return;
    if (textEl) {
      textEl.textContent = `Deseja realmente apagar o registro "${mov.description}" (${formatBRL(mov.total)})?`;
    }
  }

  openModal("confirm-delete-record-modal");
}

function executeDeleteRecord() {
  if (!pendingDeleteRecord) return;
  const { kind, id } = pendingDeleteRecord;
  pendingDeleteRecord = null;

  if (kind === "sale") {
    const sale = state.sales.find((s) => s.id === id);
    if (sale && !sale.reversed) {
      (sale.items || []).forEach((item) => {
        if (item.isCustom || !item.productId) return;
        const prod = state.products.find((p) => p.id === item.productId);
        if (prod) {
          prod.stock = Number(prod.stock || 0) + Number(item.qty || 0);
        }
      });
    }
    state.sales = state.sales.filter((s) => s.id !== id);
    state.movements = state.movements.filter((m) => m.saleId !== id);
  } else {
    state.movements = state.movements.filter((m) => m.id !== id);
  }

  closeModal("confirm-delete-record-modal");
  saveState(true);
  showToast("Registro apagado com sucesso.", "info");
}

function renderMovements() {
  const activeSales = state.sales.filter((s) => !s.reversed);
  const salesPaidTotal = activeSales.reduce((sum, s) => sum + Number(s.paidAmount || 0), 0);
  const pendingTotal = activeSales.reduce((sum, s) => sum + Number(s.remainingAmount || 0), 0);

  const manualSales = state.movements.filter((m) => m.type === "venda" && !m.saleId && !m.reversed);
  const manualSalesPaid = manualSales.reduce((sum, m) => sum + Number(m.paidAmount ?? m.total ?? 0), 0);
  const manualSalesPending = manualSales.reduce((sum, m) => sum + Number(m.remainingAmount || 0), 0);

  const expensesTotal = state.movements
    .filter((m) => m.type === "saida" && !m.reversed)
    .reduce((sum, m) => sum + Number(m.total || 0), 0);

  const activeCostTotal = activeSales.reduce((sum, s) => sum + Number(s.totalCost || 0), 0);
  const activeRevenueTotal = activeSales.reduce((sum, s) => sum + Number(s.total || 0), 0);
  const profitTotal = activeRevenueTotal + manualSalesPaid - activeCostTotal - expensesTotal;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setText("mov-sales-total", formatBRL(salesPaidTotal + manualSalesPaid));
  setText("mov-pending-balance", formatBRL(pendingTotal + manualSalesPending));
  setText("mov-expenses-total", formatBRL(expensesTotal));
  setText("mov-profit-total", formatBRL(profitTotal));

  const listContainer = document.getElementById("movements-list-container");
  if (listContainer) {
    const rows = [];

    state.sales.forEach((sale) => {
      rows.push({
        kind: "sale",
        createdAt: sale.createdAt,
        sale
      });
    });

    state.movements
      .filter((m) => !m.saleId)
      .forEach((mov) => {
        rows.push({
          kind: "manual",
          createdAt: mov.createdAt,
          mov
        });
      });

    rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    if (!rows.length) {
      listContainer.innerHTML = `
        <div class="app-card-subtle rounded-2xl border app-border p-6 text-center text-xs app-muted">
          Nenhuma venda ou movimentação registrada até o momento.
        </div>
      `;
    } else {
      listContainer.innerHTML = rows.map((entry) => {
        if (entry.kind === "sale") {
          const s = entry.sale;
          const isPending = !s.reversed && Number(s.remainingAmount || 0) > 0.009;
          return `
            <div class="app-card-subtle rounded-2xl border app-border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${s.reversed ? "opacity-55" : ""}">
              <div class="space-y-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-xs font-extrabold text-indigo-300">${escapeHTML(s.id)}</span>
                  <span class="text-xs font-extrabold">${escapeHTML(s.customerName)}</span>
                  <span class="text-[11px] app-muted">• ${escapeHTML(formatDateTimeBR(s.createdAt))}</span>
                  <span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10">${escapeHTML(s.paymentMethod)}</span>
                  ${s.reversed
                    ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">ESTORNADA</span>`
                    : isPending
                    ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full status-pending-red">FALTA ${formatBRL(s.remainingAmount)}</span>`
                    : `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full status-paid-green">QUITADO</span>`}
                </div>
                <div class="text-xs app-muted truncate">
                  ${escapeHTML((s.items || []).map((i) => `${i.qty}x ${i.name}`).join(", "))}
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <div class="text-right font-mono mr-2">
                  <div class="text-sm font-extrabold text-emerald-400">${formatBRL(s.total)}</div>
                  <div class="text-[10px] app-muted">Pago: ${formatBRL(s.paidAmount)}</div>
                </div>
                <button type="button" data-receipt-sale="${escapeHTML(s.id)}" class="btn-secondary px-3 py-1.5 rounded-xl text-xs font-bold">
                  Cupom
                </button>
                <button type="button" data-whatsapp-sale="${escapeHTML(s.id)}" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600/25 text-emerald-300 hover:bg-emerald-600/40 border border-emerald-500/30 transition">
                  WhatsApp
                </button>
                ${isPending ? `
                  <button type="button" data-settle-sale="${escapeHTML(s.id)}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white">
                    Quitar Saldo
                  </button>
                ` : ""}
                ${!s.reversed ? `
                  <button type="button" data-reverse-sale="${escapeHTML(s.id)}" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600/20 text-amber-300 hover:bg-amber-600/30">
                    Estornar
                  </button>
                ` : ""}
                <button type="button" data-delete-sale="${escapeHTML(s.id)}" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600/25 text-rose-300 hover:bg-rose-600/40 border border-rose-500/30 transition">
                  Apagar
                </button>
              </div>
            </div>
          `;
        }

        const m = entry.mov;
        const isOut = m.type === "saida";
        return `
          <div class="app-card-subtle rounded-2xl border app-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${m.reversed ? "opacity-55" : ""}">
            <div class="space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${isOut ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}">
                  ${isOut ? "Saída / Despesa" : "Venda"}
                </span>
                <span class="text-xs font-extrabold">${escapeHTML(m.description)}</span>
                <span class="text-[11px] app-muted">• ${escapeHTML(formatDateTimeBR(m.createdAt))}</span>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <div class="font-mono text-sm font-extrabold mr-2 ${isOut ? "text-amber-300" : "text-emerald-400"}">
                ${isOut ? "-" : "+"}${formatBRL(m.total)}
              </div>
              <button type="button" data-whatsapp-mov="${escapeHTML(m.id)}" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600/25 text-emerald-300 hover:bg-emerald-600/40 border border-emerald-500/30 transition">
                WhatsApp
              </button>
              <button type="button" data-delete-mov="${escapeHTML(m.id)}" class="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600/25 text-rose-300 hover:bg-rose-600/40 border border-rose-500/30 transition">
                Apagar
              </button>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  const stockBody = document.getElementById("stock-movements-table-body");
  if (stockBody) {
    if (!state.stockMovements.length) {
      stockBody.innerHTML = `
        <tr>
          <td colspan="6" class="py-6 px-4 text-center app-muted text-xs">Nenhuma movimentação de estoque registrada.</td>
        </tr>
      `;
    } else {
      stockBody.innerHTML = state.stockMovements.map((sm) => {
        const isIn = String(sm.type || "").includes("ENTRADA");
        return `
          <tr>
            <td class="py-2.5 px-4 font-mono text-xs">${escapeHTML(formatDateTimeBR(sm.createdAt))}</td>
            <td class="py-2.5 px-4">
              <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${isIn ? "status-paid-green" : "status-pending-red"}">
                ${escapeHTML(sm.type)}
              </span>
            </td>
            <td class="py-2.5 px-4 text-xs font-bold">${escapeHTML(sm.productName)} <span class="font-mono app-muted">(${escapeHTML(sm.productCode)})</span></td>
            <td class="py-2.5 px-4 text-center font-mono text-xs font-extrabold">${sm.qty}</td>
            <td class="py-2.5 px-4 text-xs app-muted">${escapeHTML(sm.reason || "—")}</td>
            <td class="py-2.5 px-4 text-xs">${escapeHTML(sm.responsible || "—")}</td>
          </tr>
        `;
      }).join("");
    }
  }
}

/* ==========================================================================
   OPERADOR DE CAIXA & TURNOS
   ========================================================================== */

function getShiftStats() {
  const shift = state.shift || {};
  const opening = Number(shift.openingCash || 0);
  const supplies = Number(shift.suppliesTotal || 0);
  const bleeds = Number(shift.bleedsTotal || 0);
  const closingExit = Number(shift.closingExit || 0);

  const openedTime = shift.openedAt ? new Date(shift.openedAt).getTime() : 0;
  const cashSales = state.sales
    .filter((s) => !s.reversed && s.paymentMethod === "DINHEIRO" && (!openedTime || new Date(s.createdAt).getTime() >= openedTime))
    .reduce((sum, s) => sum + Number(s.paidAmount || 0), 0);

  const drawerTotal = Math.max(0, opening + cashSales + supplies - bleeds - closingExit);

  return { opening, cashSales, supplies, bleeds, closingExit, drawerTotal };
}

function renderShiftPanel() {
  const badge = document.getElementById("shift-status-badge");
  const stats = getShiftStats();

  if (badge) {
    if (state.shift?.isOpen) {
      badge.textContent = `Caixa Aberto • ${state.shift.turn} (${state.shift.operator})`;
      badge.className = "text-xs font-extrabold px-3 py-1 rounded-full status-paid-green";
    } else {
      badge.textContent = "Caixa Fechado";
      badge.className = "text-xs font-extrabold px-3 py-1 rounded-full bg-slate-500/20 text-slate-300";
    }
  }

  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };

  setText("shift-stat-opening", formatBRL(stats.opening));
  setText("shift-stat-cash-sales", formatBRL(stats.cashSales));
  setText("shift-stat-supplies", formatBRL(stats.supplies));
  setText("shift-stat-bleeds", formatBRL(stats.bleeds));
  setText("shift-stat-drawer-total", formatBRL(stats.drawerTotal));

  const logContainer = document.getElementById("shift-log-list");
  if (logContainer) {
    const logs = state.shift?.logs || [];
    if (!logs.length) {
      logContainer.innerHTML = `<p class="app-muted">Nenhum turno assumido ou encerrado ainda.</p>`;
    } else {
      logContainer.innerHTML = logs.map((entry) => `
        <div class="p-2.5 rounded-xl border app-border bg-black/15 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong class="text-indigo-300">${escapeHTML(entry.type)}</strong>
            <span class="app-muted">• ${escapeHTML(entry.operator || state.operatorName)} (${escapeHTML(entry.turn || "")})</span>
            ${entry.note ? `<span class="app-muted"> — ${escapeHTML(entry.note)}</span>` : ""}
          </div>
          <div class="font-mono">
            ${Number(entry.amount || 0) > 0 ? `<strong class="text-emerald-400 mr-2">${formatBRL(entry.amount)}</strong>` : ""}
            <span class="app-muted text-[11px]">${escapeHTML(formatDateTimeBR(entry.createdAt))}</span>
          </div>
        </div>
      `).join("");
    }
  }
}

/* ==========================================================================
   DASHBOARD, GRÁFICOS CHART.JS & CURVA DE CATEGORIAS (SVG)
   ========================================================================== */

function getLowStockProducts() {
  return state.products.filter((p) => Number(p.stock || 0) <= Number(p.minStock || 0));
}

function renderDashboard() {
  const activeSales = state.sales.filter((s) => !s.reversed);
  const todayKey = formatDateKey(new Date());
  const currentMonthPrefix = todayKey.slice(0, 7);

  let todayRevenue = 0;
  let todayCount = 0;
  let monthRevenue = 0;
  let monthCount = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  let totalUnits = 0;

  const productCounter = new Map();
  const pieceCounter = new Map();
  const categoryUnits = new Map();
  const categoryRevenue = new Map();

  activeSales.forEach((sale) => {
    const saleTotal = Number(sale.total || 0);
    const saleCost = Number(sale.totalCost || 0);
    totalRevenue += saleTotal;
    totalCost += saleCost;

    if (sale.dateKey === todayKey) {
      todayRevenue += saleTotal;
      todayCount += 1;
    }
    if (String(sale.dateKey || "").startsWith(currentMonthPrefix)) {
      monthRevenue += saleTotal;
      monthCount += 1;
    }

    (sale.items || []).forEach((item) => {
      const qty = Number(item.qty || 0);
      const lineTotal = qty * Number(item.unitPrice || 0);
      totalUnits += qty;

      const prodKey = item.name || "Item";
      productCounter.set(prodKey, (productCounter.get(prodKey) || 0) + qty);

      const pieceKey = [item.name, item.size, item.color].filter(Boolean).join(" • ");
      pieceCounter.set(pieceKey, (pieceCounter.get(pieceKey) || 0) + qty);

      const catKey = item.category || "Outros";
      categoryUnits.set(catKey, (categoryUnits.get(catKey) || 0) + qty);
      categoryRevenue.set(catKey, (categoryRevenue.get(catKey) || 0) + lineTotal);
    });
  });

  const expensesTotal = state.movements
    .filter((m) => m.type === "saida" && !m.reversed)
    .reduce((sum, m) => sum + Number(m.total || 0), 0);

  const profit = totalRevenue - totalCost - expensesTotal;

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setText("dash-today-revenue", formatBRL(todayRevenue));
  setText("dash-today-count", `${todayCount} ${todayCount === 1 ? "venda hoje" : "vendas hoje"}`);
  setText("dash-month-revenue", formatBRL(monthRevenue));
  setText("dash-month-count", `${monthCount} ${monthCount === 1 ? "venda no mês" : "vendas no mês"}`);
  setText("dash-total-revenue", formatBRL(totalRevenue));
  setText("dash-profit-value", `Lucro: ${formatBRL(profit)}`);
  setText("dash-units-sold", String(totalUnits));
  setText("dash-sales-count", `${activeSales.length} ${activeSales.length === 1 ? "venda ativa" : "vendas ativas"}`);

  const topProdEntry = Array.from(productCounter.entries()).sort((a, b) => b[1] - a[1])[0];
  setText("dash-top-product", topProdEntry ? topProdEntry[0] : "—");
  setText("dash-top-product-meta", topProdEntry ? `${topProdEntry[1]} un. vendidas` : "0 un. vendidas");

  const topPieceEntry = Array.from(pieceCounter.entries()).sort((a, b) => b[1] - a[1])[0];
  setText("dash-top-piece", topPieceEntry ? topPieceEntry[0] : "—");
  setText("dash-top-piece-meta", topPieceEntry ? `${topPieceEntry[1]} peças vendidas` : "0 peças vendidas");

  const lowItems = getLowStockProducts();
  const banner = document.getElementById("dash-stock-banner");
  const bannerTitle = document.getElementById("dash-stock-banner-title");
  const bannerDesc = document.getElementById("dash-stock-banner-desc");
  const pill = document.getElementById("dash-low-stock-counter-pill");
  const restockContainer = document.getElementById("restock-list-container");

  if (pill) pill.textContent = String(lowItems.length);

  if (banner && bannerTitle && bannerDesc) {
    banner.classList.remove("status-paid-green", "status-pending-red");
    if (!lowItems.length) {
      banner.classList.add("status-paid-green");
      bannerTitle.textContent = "Estoque OK";
      bannerDesc.textContent = "Nenhum produto faltando ou abaixo do estoque mínimo";
    } else {
      banner.classList.add("status-pending-red");
      bannerTitle.textContent = `Atenção: ${lowItems.length} item(ns) no limite/zerado`;
      bannerDesc.textContent = "Reposição rápida disponível ao lado";
    }
  }

  if (restockContainer) {
    if (!lowItems.length) {
      restockContainer.innerHTML = `
        <div class="app-card-subtle rounded-xl border app-border p-4 text-center text-xs app-muted">
          Todos os produtos estão acima do estoque mínimo.
        </div>
      `;
    } else {
      restockContainer.innerHTML = lowItems.map((p) => `
        <div class="app-card-subtle rounded-xl border app-border p-3 flex items-center justify-between gap-2 text-xs">
          <div class="min-w-0">
            <div class="font-extrabold truncate">${escapeHTML(p.name)}</div>
            <div class="font-mono text-[11px] app-muted">
              ${escapeHTML(p.code)} • Estoque: <strong class="text-rose-400">${p.stock}</strong> / Mín: ${p.minStock}
            </div>
          </div>
          <button
            type="button"
            data-quick-restock="${escapeHTML(p.id)}"
            class="btn-primary px-3 py-1.5 rounded-lg text-[11px] font-extrabold shrink-0"
          >
            +5 Repor
          </button>
        </div>
      `).join("");
    }
  }

  const latestMovList = document.getElementById("dash-latest-movements-list");
  if (latestMovList) {
    const recent = state.movements.slice(0, 6);
    if (!recent.length) {
      latestMovList.innerHTML = `<p class="app-muted text-xs col-span-full">Nenhuma movimentação registrada ainda.</p>`;
    } else {
      latestMovList.innerHTML = recent.map((m) => {
        const isOut = m.type === "saida";
        return `
          <div class="app-card-subtle rounded-xl border app-border p-3 flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0">
              <div class="font-bold truncate">${escapeHTML(m.description)}</div>
              <div class="text-[11px] app-muted">${escapeHTML(formatDateTimeBR(m.createdAt))}</div>
            </div>
            <span class="font-mono font-extrabold shrink-0 ${isOut ? "text-amber-300" : "text-emerald-400"}">
              ${isOut ? "-" : "+"}${formatBRL(m.total)}
            </span>
          </div>
        `;
      }).join("");
    }
  }

  renderCategoryWaveChart(categoryRevenue);
  renderCharts(activeSales, categoryUnits);
}

function renderCategoryWaveChart(categoryRevenueMap) {
  const linePath = document.getElementById("wave-line-path");
  const areaPath = document.getElementById("wave-area-path");
  const pointsGroup = document.getElementById("wave-points-group");
  const legendEl = document.getElementById("catalog-wave-legend");
  if (!linePath || !areaPath || !pointsGroup || !legendEl) return;

  const cats = DEFAULT_CATEGORIES;
  const values = cats.map((c) => Number(categoryRevenueMap.get(c) || 0));
  const maxVal = Math.max(1, ...values);

  const width = 640;
  const topY = 24;
  const bottomY = 132;
  const stepX = cats.length > 1 ? width / (cats.length - 1) : width;

  const coords = values.map((val, idx) => {
    const x = Math.round(idx * stepX);
    const ratio = val / maxVal;
    const y = Math.round(bottomY - ratio * (bottomY - topY));
    return { x, y, val, cat: cats[idx] };
  });

  if (coords.length) {
    const lineD = coords.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`).join(" ");
    const areaD = `${lineD} L ${coords[coords.length - 1].x} ${bottomY} L ${coords[0].x} ${bottomY} Z`;
    linePath.setAttribute("d", lineD);
    areaPath.setAttribute("d", areaD);

    pointsGroup.innerHTML = coords.map((pt) => `
      <circle cx="${pt.x}" cy="${pt.y}" r="4" fill="#22d3ee" stroke="#0f172a" stroke-width="1.5" />
    `).join("");
  }

  legendEl.innerHTML = coords.map((pt) => `
    <div class="p-2 rounded-lg border app-border bg-black/15 flex items-center justify-between gap-1">
      <span class="truncate app-muted">${escapeHTML(pt.cat)}</span>
      <strong class="text-cyan-300 shrink-0">${formatBRL(pt.val)}</strong>
    </div>
  `).join("");
}

function renderCharts(activeSales = state.sales.filter((s) => !s.reversed), categoryUnitsMap = new Map()) {
  if (typeof Chart === "undefined") return;

  const salesCanvas = document.getElementById("sales-chart");
  const catCanvas = document.getElementById("category-chart");
  if (!salesCanvas || !catCanvas) return;

  const labels7 = [];
  const totals7 = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatDateKey(d);
    labels7.push(d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }));
    const daySum = activeSales
      .filter((s) => s.dateKey === key)
      .reduce((acc, s) => acc + Number(s.total || 0), 0);
    totals7.push(daySum);
  }

  if (salesChartInstance) salesChartInstance.destroy();
  salesChartInstance = new Chart(salesCanvas.getContext("2d"), {
    type: "bar",
    data: {
      labels: labels7,
      datasets: [{
        label: "Faturamento (R$)",
        data: totals7,
        borderRadius: 8,
        backgroundColor: "rgba(99, 102, 241, 0.65)",
        borderColor: "#818cf8",
        borderWidth: 1
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, grid: { color: "rgba(148,163,184,0.12)" } },
        x: { grid: { display: false } }
      }
    }
  });

  const catLabels = [];
  const catData = [];
  categoryUnitsMap.forEach((units, cat) => {
    if (units > 0) {
      catLabels.push(cat);
      catData.push(units);
    }
  });

  if (categoryChartInstance) categoryChartInstance.destroy();
  categoryChartInstance = new Chart(catCanvas.getContext("2d"), {
    type: "doughnut",
    data: {
      labels: catLabels.length ? catLabels : ["Sem vendas"],
      datasets: [{
        data: catData.length ? catData : [1],
        backgroundColor: ["#6366f1", "#22d3ee", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6"],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } }
      }
    }
  });
}

/* ==========================================================================
   CONFIGURAÇÕES, BACKUP JSON & CABEÇALHO
   ========================================================================== */

function fillSettingsForm() {
  const s = state.settings;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val || "";
  };
  setVal("cfg-store-name", s.storeName);
  setVal("cfg-store-slogan", s.slogan);
  setVal("cfg-store-phone", formatPhoneBR(s.phone));
  setVal("cfg-store-cnpj", formatCNPJBR(s.cnpj));
  setVal("cfg-pix-key", s.pixKey);
  setVal("cfg-pix-merchant", s.pixMerchant);
  setVal("cfg-pix-city", s.pixCity);
}

function updateHeaderAndBadges() {
  const s = state.settings;
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText("header-store-name", s.storeName || "PDV Unificado");
  setText("header-store-slogan", s.slogan || "Gestão, Estoque & Frente de Caixa");
  setText("lock-store-title", s.storeName || "PDV Unificado");
  setText("header-operator-name", state.operatorName || "Caixa");
  document.title = `${s.storeName || "PDV Unificado"} — Caixa & Estoque`;

  updateNavBadges();
}

function updateNavBadges() {
  const cartBadge = document.getElementById("nav-cart-badge");
  const totalUnits = getTotalCartUnits();
  if (cartBadge) {
    cartBadge.textContent = String(totalUnits);
    cartBadge.classList.toggle("hidden", totalUnits <= 0);
  }

  const lowBadge = document.getElementById("nav-low-stock-badge");
  const lowCount = getLowStockProducts().length;
  if (lowBadge) {
    lowBadge.textContent = String(lowCount);
    lowBadge.classList.toggle("hidden", lowCount <= 0);
  }
}

function exportBackupJSON() {
  const payload = {
    exportedAt: nowISO(),
    system: "PDV Unificado",
    data: buildCloudSafePayload()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `backup-pdv-${formatDateKey(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast("Backup JSON exportado com sucesso!", "success");
}

function importBackupJSON(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const parsed = JSON.parse(ev.target.result);
      const rawData = parsed && parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
      state = mergeImportedData(rawData, false);
      cart = [];
      negotiatedSoldValue = null;
      saveState(true);
      showToast("Backup JSON importado e restaurado!", "success");
    } catch (err) {
      showToast("Arquivo JSON inválido ou corrompido.", "error");
    }
  };
  reader.readAsText(file);
}

function renderAll() {
  applyTheme(state.settings.theme);
  applyEffectsState();
  applyTabsOrder();
  syncPaymentMethodButtons();
  updateHeaderAndBadges();
  updateLockScreen();
  renderCategoryBar();
  renderPDVProducts();
  renderCart();
  renderProductsTable();
  renderMovements();
  renderShiftPanel();

  const dashTab = document.getElementById("tab-dashboard");
  if (dashTab && !dashTab.classList.contains("hidden")) {
    renderDashboard();
  }
}

/* ==========================================================================
   EVENT LISTENERS & INICIALIZAÇÃO
   ========================================================================== */

function bindEvents() {
  const updateClock = () => {
    const clockEl = document.getElementById("live-clock");
    if (clockEl) {
      const d = new Date();
      clockEl.textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }
  };
  updateClock();
  setInterval(updateClock, 15000);

  document.getElementById("mobile-menu-btn")?.addEventListener("click", () => {
    const sidebar = document.getElementById("left-nav-sidebar");
    if (sidebar) sidebar.classList.toggle("hidden");
  });

  document.getElementById("side-nav-menu")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-btn");
    if (!btn || !btn.dataset.tab) return;
    switchTab(btn.dataset.tab);
  });

  /* Atalho no botão do topo abre a aba Operador & Turno sem bloquear o sistema */
  document.getElementById("lock-system-btn")?.addEventListener("click", () => {
    updateLockScreen();
    switchTab("operador");
  });

  /* Modais: fecham APENAS pelos botões Cancelar, Salvar/Confirmar ou X */
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeModal(btn.dataset.closeModal);
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("mousedown", (e) => e.stopPropagation());
    backdrop.addEventListener("mouseup", (e) => e.stopPropagation());
    backdrop.addEventListener("click", (e) => e.stopPropagation());
  });

  document.querySelectorAll(".modal-backdrop > div").forEach((modalCard) => {
    modalCard.addEventListener("mousedown", (e) => e.stopPropagation());
    modalCard.addEventListener("mouseup", (e) => e.stopPropagation());
    modalCard.addEventListener("click", (e) => e.stopPropagation());
  });

  document.querySelectorAll('[data-validate="letters"]').forEach((input) => {
    input.addEventListener("input", () => {
      input.value = sanitizeLettersOnly(input.value);
    });
  });

  ["customer-phone-input", "cfg-store-phone", "whatsapp-target-input"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", () => { el.value = formatPhoneBR(el.value); });
  });
  document.getElementById("customer-cpf-input")?.addEventListener("input", (e) => {
    e.target.value = formatCPFBR(e.target.value);
  });
  document.getElementById("cfg-store-cnpj")?.addEventListener("input", (e) => {
    e.target.value = formatCNPJBR(e.target.value);
  });

  /* PDV: Busca, categorias, tabela de preço & grade */
  document.getElementById("pdv-search-input")?.addEventListener("input", renderPDVProducts);
  document.getElementById("pdv-price-mode")?.addEventListener("change", () => {
    negotiatedSoldValue = null;
    recalculateCartUnitPrices();
    renderCart();
    renderPDVProducts();
  });

  document.getElementById("category-filter-bar")?.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-category-filter]");
    if (!pill) return;
    activeCategory = pill.dataset.categoryFilter;
    renderCategoryBar();
    renderPDVProducts();
  });

  document.getElementById("pdv-products-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add-to-cart]");
    if (btn) {
      e.stopPropagation();
      addProductToCart(btn.dataset.addToCart);
      return;
    }
    const card = e.target.closest("[data-card-add-to-cart]");
    if (card) {
      addProductToCart(card.dataset.cardAddToCart);
    }
  });

  /* Item avulso */
  document.getElementById("quick-custom-item-btn")?.addEventListener("click", () => {
    document.getElementById("custom-item-name").value = "";
    document.getElementById("custom-item-price").value = formatBRL(0);
    document.getElementById("custom-item-qty").value = 1;
    openModal("custom-item-modal");
  });

  bindCurrencyInput(document.getElementById("custom-item-price"));

  document.getElementById("custom-item-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("custom-item-name")?.value;
    const price = parseBRL(document.getElementById("custom-item-price")?.value);
    const qty = parseInt(document.getElementById("custom-item-qty")?.value || "1", 10);
    addCustomItemToCart(name, price, qty);
    closeModal("custom-item-modal");
  });

  /* Sacola: ações nos itens */
  document.getElementById("cart-items-container")?.addEventListener("click", (e) => {
    const incBtn = e.target.closest("[data-cart-inc]");
    const decBtn = e.target.closest("[data-cart-dec]");
    const remBtn = e.target.closest("[data-cart-remove]");

    if (incBtn) {
      const item = cart.find((c) => c.uid === incBtn.dataset.cartInc);
      if (!item) return;
      if (!item.isCustom) {
        const prod = state.products.find((p) => p.id === item.productId);
        if (prod && getAvailableStock(prod) <= 0) {
          showToast("Estoque máximo atingido para este item.", "warning");
          return;
        }
      }
      item.qty += 1;
      negotiatedSoldValue = null;
      recalculateCartUnitPrices();
      renderCart();
      renderPDVProducts();
      updateNavBadges();
    } else if (decBtn) {
      const item = cart.find((c) => c.uid === decBtn.dataset.cartDec);
      if (!item) return;
      if (item.qty > 1) {
        item.qty -= 1;
      } else {
        cart = cart.filter((c) => c.uid !== item.uid);
      }
      negotiatedSoldValue = null;
      recalculateCartUnitPrices();
      renderCart();
      renderPDVProducts();
      updateNavBadges();
    } else if (remBtn) {
      cart = cart.filter((c) => c.uid !== remBtn.dataset.cartRemove);
      negotiatedSoldValue = null;
      recalculateCartUnitPrices();
      renderCart();
      renderPDVProducts();
      updateNavBadges();
    }
  });

  document.getElementById("cart-items-container")?.addEventListener("input", (e) => {
    const unitInput = e.target.closest("[data-cart-unit-price]");
    if (!unitInput) return;
    const item = cart.find((c) => c.uid === unitInput.dataset.cartUnitPrice);
    if (!item) return;
    const val = parseBRL(unitInput.value);
    unitInput.value = formatBRL(val);
    item.unitPrice = val;
    negotiatedSoldValue = null;
    updateCartFinancialSummary();
  });

  document.getElementById("clear-cart-btn")?.addEventListener("click", () => {
    if (!cart.length) return;
    clearCartFields();
    showToast("Sacola limpa.", "info");
  });

  bindCurrencyInput(document.getElementById("sold-product-value-input"), (val) => {
    negotiatedSoldValue = val;
    updateCartFinancialSummary();
  });
  bindCurrencyInput(document.getElementById("discount-input"), () => updateCartFinancialSummary());
  bindCurrencyInput(document.getElementById("expense-amount-input"), () => updateCartFinancialSummary());
  bindCurrencyInput(document.getElementById("entry-amount-input"), () => updateCartFinancialSummary());
  bindCurrencyInput(document.getElementById("cash-received-input"), () => updateCartFinancialSummary());

  document.getElementById("apply-half-entry-btn")?.addEventListener("click", () => {
    const subtotal = getCartSubtotal();
    const baseSold = negotiatedSoldValue !== null ? negotiatedSoldValue : subtotal;
    const discount = parseBRL(document.getElementById("discount-input")?.value || 0);
    const totalNet = Math.max(0, baseSold - discount);
    const entryEl = document.getElementById("entry-amount-input");
    if (entryEl) {
      entryEl.value = formatBRL(totalNet * 0.5);
      updateCartFinancialSummary();
    }
  });

  document.querySelectorAll(".payment-choice-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const method = btn.dataset.paymentMethod || "DINHEIRO";
      activePaymentMethod = ["DINHEIRO", "PIX"].includes(method) ? method : "DINHEIRO";
      syncPaymentMethodButtons();
      updateCartFinancialSummary();
    });
  });

  document.getElementById("checkout-submit-btn")?.addEventListener("click", (e) => {
    const salePayload = buildSalePayloadFromCart();
    if (!salePayload) return;

    if (activePaymentMethod === "PIX") {
      openPixModalForSale(salePayload);
      return;
    }

    finalizeSaleRecord(salePayload, e.currentTarget);
  });

  document.getElementById("copy-pix-payload-btn")?.addEventListener("click", async (e) => {
    const text = e.currentTarget.dataset.pixPayload || "";
    if (!text) {
      showToast("Nenhuma chave PIX configurada.", "warning");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      e.currentTarget.textContent = "✓ Código PIX Copiado!";
      showToast("Código PIX copiado para a área de transferência.", "success");
    } catch (_) {
      showToast("Não foi possível copiar automaticamente.", "warning");
    }
  });

  document.getElementById("btn-confirm-pix-paid")?.addEventListener("click", () => {
    if (!pendingPixSaleData) return;
    const saleToSave = { ...pendingPixSaleData };
    pendingPixSaleData = null;
    closeModal("pix-payment-modal");
    finalizeSaleRecord(saleToSave, document.getElementById("checkout-submit-btn"));
  });

  document.getElementById("btn-receipt-print")?.addEventListener("click", () => {
    if (activeReceiptSale) printReceiptNow(activeReceiptSale);
  });
  document.getElementById("btn-receipt-bluetooth")?.addEventListener("click", () => {
    if (activeReceiptSale) sendReceiptViaBluetooth(activeReceiptSale);
  });
  document.getElementById("btn-receipt-whatsapp")?.addEventListener("click", () => {
    if (activeReceiptSale) openWhatsAppModalWithSale(activeReceiptSale);
  });

  document.getElementById("whatsapp-send-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const digits = String(document.getElementById("whatsapp-target-input")?.value || "").replace(/\D/g, "");
    const errEl = document.getElementById("whatsapp-phone-error");
    if (digits.length < 10 || digits.length > 11) {
      if (errEl) errEl.classList.remove("hidden");
      return;
    }
    if (errEl) errEl.classList.add("hidden");
    const fullPhone = digits.startsWith("55") ? digits : `55${digits}`;
    const msg = activeReceiptSale ? formatReceiptText(activeReceiptSale) : "";
    const url = `https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    closeModal("whatsapp-modal");
  });

  /* Produtos: Cadastro, Edição, Exclusão, Cópia e Etiquetas */
  document.getElementById("open-new-product-modal-btn")?.addEventListener("click", () => openProductModal(null));
  document.getElementById("prod-category-field")?.addEventListener("change", toggleCategoryExtraFields);
  document.getElementById("generate-sku-btn")?.addEventListener("click", () => {
    const skuEl = document.getElementById("prod-code-field");
    if (skuEl) skuEl.value = `SKU-${Math.floor(1000 + Math.random() * 9000)}`;
  });

  bindCurrencyInput(document.getElementById("prod-native-price-field"));
  bindCurrencyInput(document.getElementById("prod-cost-price-field"));
  bindCurrencyInput(document.getElementById("prod-price-field"));

  document.getElementById("product-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const idVal = String(document.getElementById("prod-id-field")?.value || "").trim();
    const codeVal = String(document.getElementById("prod-code-field")?.value || "").trim().toUpperCase();
    const nameVal = String(document.getElementById("prod-name-field")?.value || "").trim();
    if (!codeVal || !nameVal) {
      showToast("Preencha o código/SKU e o nome do produto.", "warning");
      return;
    }

    const record = {
      id: idVal || `prod-${Date.now()}`,
      code: codeVal,
      name: nameVal,
      category: document.getElementById("prod-category-field")?.value || "Outros",
      size: String(document.getElementById("prod-size-field")?.value || "").trim(),
      color: String(document.getElementById("prod-color-field")?.value || "").trim(),
      imageUrl: String(document.getElementById("prod-image-url-field")?.value || "").trim(),
      weightKg: String(document.getElementById("prod-weight-kg-field")?.value || "").trim(),
      materialSpec: String(document.getElementById("prod-material-spec-field")?.value || "").trim(),
      nativePrice: parseBRL(document.getElementById("prod-native-price-field")?.value),
      costPrice: parseBRL(document.getElementById("prod-cost-price-field")?.value),
      price: parseBRL(document.getElementById("prod-price-field")?.value),
      wholesaleMinQty: Math.max(0, parseInt(document.getElementById("prod-wholesale-min-qty-field")?.value || "5", 10) || 0),
      stock: Math.max(0, parseInt(document.getElementById("prod-stock-field")?.value || "0", 10) || 0),
      minStock: Math.max(0, parseInt(document.getElementById("prod-min-stock-field")?.value || "0", 10) || 0)
    };

    const existingIdx = state.products.findIndex((p) => p.id === record.id);
    if (existingIdx >= 0) {
      state.products[existingIdx] = record;
      showToast("Produto atualizado e sincronizado no PDV!", "success");
    } else {
      state.products.unshift(record);
      showToast("Produto cadastrado e disponível no PDV!", "success");
    }

    closeModal("product-modal");
    recalculateCartUnitPrices();
    saveState(true);
  });

  ["catalog-search-input", "prod-filter-cat", "prod-filter-stock"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", renderProductsTable);
    document.getElementById(id)?.addEventListener("change", renderProductsTable);
  });

  document.getElementById("products-table-body")?.addEventListener("change", (e) => {
    const cb = e.target.closest("[data-select-prod]");
    if (!cb) return;
    if (cb.checked) selectedProductIds.add(cb.dataset.selectProd);
    else selectedProductIds.delete(cb.dataset.selectProd);
    updateSelectedLabelsBadge();
  });

  document.getElementById("products-table-body")?.addEventListener("click", async (e) => {
    const copyBtn = e.target.closest("[data-copy-code]");
    const editBtn = e.target.closest("[data-edit-prod]");
    const delBtn = e.target.closest("[data-delete-prod]");

    if (copyBtn) {
      const code = copyBtn.dataset.copyCode || "";
      try {
        await navigator.clipboard.writeText(code);
        const orig = copyBtn.textContent;
        copyBtn.textContent = "✓";
        setTimeout(() => { copyBtn.textContent = orig; }, 1100);
      } catch (_) {}
    } else if (editBtn) {
      openProductModal(editBtn.dataset.editProd);
    } else if (delBtn) {
      pendingDeleteProductId = delBtn.dataset.deleteProd;
      const prod = state.products.find((p) => p.id === pendingDeleteProductId);
      const txt = document.getElementById("confirm-delete-product-text");
      if (txt && prod) txt.textContent = `Deseja realmente excluir "${prod.name}" (${prod.code})?`;
      openModal("confirm-delete-product-modal");
    }
  });

  document.getElementById("confirm-delete-product-btn")?.addEventListener("click", () => {
    if (!pendingDeleteProductId) return;
    state.products = state.products.filter((p) => p.id !== pendingDeleteProductId);
    selectedProductIds.delete(pendingDeleteProductId);
    pendingDeleteProductId = null;
    closeModal("confirm-delete-product-modal");
    saveState(true);
    showToast("Produto removido do catálogo.", "info");
  });

  document.getElementById("select-all-products-btn")?.addEventListener("click", () => {
    getFilteredCatalogProducts().forEach((p) => selectedProductIds.add(p.id));
    renderProductsTable();
  });

  document.getElementById("clear-selected-products-btn")?.addEventListener("click", () => {
    selectedProductIds.clear();
    renderProductsTable();
  });

  document.getElementById("open-batch-labels-btn")?.addEventListener("click", openBatchLabelsModal);
  document.getElementById("print-batch-labels-btn")?.addEventListener("click", printBatchLabels);

  /* Dashboard reposição rápida */
  document.getElementById("restock-list-container")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-quick-restock]");
    if (!btn) return;
    const prod = state.products.find((p) => p.id === btn.dataset.quickRestock);
    if (!prod) return;
    prod.stock = Number(prod.stock || 0) + 5;
    state.stockMovements.unshift({
      id: `STK-REP-${Date.now()}`,
      createdAt: nowISO(),
      type: "ENTRADA",
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      qty: 5,
      reason: "Reposição rápida pelo Dashboard",
      responsible: state.operatorName || "Caixa"
    });
    saveState(true);
    showToast(`+5 unidades adicionadas a "${prod.name}".`, "success");
  });

  /* Movimentações, Estoque, Quitar Saldo, Estorno, WhatsApp & Apagar */
  document.getElementById("open-stock-entry-modal-btn")?.addEventListener("click", () => openStockMovementModal("ENTRADA"));
  document.getElementById("open-stock-exit-modal-btn")?.addEventListener("click", () => openStockMovementModal("SAIDA"));

  document.getElementById("stock-movement-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const type = document.getElementById("stock-mov-type")?.value || "ENTRADA";
    const prodId = document.getElementById("stock-mov-product-id")?.value;
    const qty = Math.max(1, parseInt(document.getElementById("stock-mov-qty")?.value || "1", 10) || 1);
    const responsible = String(document.getElementById("stock-mov-responsible")?.value || "").trim() || state.operatorName;
    const reason = String(document.getElementById("stock-mov-reason")?.value || "").trim();

    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return;

    if (type === "ENTRADA") {
      prod.stock = Number(prod.stock || 0) + qty;
    } else {
      prod.stock = Math.max(0, Number(prod.stock || 0) - qty);
    }

    state.stockMovements.unshift({
      id: `STK-${Date.now()}`,
      createdAt: nowISO(),
      type,
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      qty,
      reason,
      responsible
    });

    closeModal("stock-movement-modal");
    saveState(true);
    showToast(`Movimentação (${type}) registrada para "${prod.name}".`, "success");
  });

  const movForm = document.getElementById("movement-form");
  document.getElementById("toggle-quick-movement-bar-btn")?.addEventListener("click", () => {
    movForm?.classList.toggle("hidden");
  });
  document.getElementById("cancel-quick-movement-bar-btn")?.addEventListener("click", () => {
    movForm?.classList.add("hidden");
  });

  bindCurrencyInput(document.getElementById("mov-amount-input"));
  bindCurrencyInput(document.getElementById("mov-discount-input"));
  bindCurrencyInput(document.getElementById("mov-entry-input"));

  document.getElementById("mov-half-btn")?.addEventListener("click", () => {
    const gross = parseBRL(document.getElementById("mov-amount-input")?.value);
    const disc = parseBRL(document.getElementById("mov-discount-input")?.value);
    const net = Math.max(0, gross - disc);
    const entryEl = document.getElementById("mov-entry-input");
    if (entryEl) entryEl.value = formatBRL(net * 0.5);
  });

  movForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const type = document.getElementById("mov-type-select")?.value || "venda";
    const desc = String(document.getElementById("mov-desc-input")?.value || "").trim();
    const gross = parseBRL(document.getElementById("mov-amount-input")?.value);
    const disc = type === "venda" ? parseBRL(document.getElementById("mov-discount-input")?.value) : 0;
    const total = Math.max(0, gross - disc);
    const rawEntry = type === "venda" ? parseBRL(document.getElementById("mov-entry-input")?.value) : total;
    const paidAmount = rawEntry > 0 ? Math.min(total, rawEntry) : total;
    const remainingAmount = Math.max(0, total - paidAmount);

    if (!desc || total <= 0) {
      showToast("Informe descrição e valor válido.", "warning");
      return;
    }

    state.movements.unshift({
      id: `MOV-${Date.now()}`,
      createdAt: nowISO(),
      dateKey: formatDateKey(new Date()),
      type,
      description: desc,
      grossAmount: gross,
      discount: disc,
      total,
      paidAmount,
      remainingAmount,
      paymentMethod: "DINHEIRO",
      reversed: false
    });

    movForm.reset();
    document.getElementById("mov-amount-input").value = formatBRL(0);
    document.getElementById("mov-discount-input").value = formatBRL(0);
    document.getElementById("mov-entry-input").value = formatBRL(0);
    movForm.classList.add("hidden");
    saveState(true);
    showToast("Registro salvo com sucesso!", "success");
  });

  document.getElementById("subtab-btn-sales-history")?.addEventListener("click", () => {
    document.getElementById("subtab-btn-sales-history")?.classList.add("active");
    document.getElementById("subtab-btn-stock-movements")?.classList.remove("active");
    document.getElementById("subtab-sales-history")?.classList.remove("hidden");
    document.getElementById("subtab-stock-movements")?.classList.add("hidden");
  });

  document.getElementById("subtab-btn-stock-movements")?.addEventListener("click", () => {
    document.getElementById("subtab-btn-stock-movements")?.classList.add("active");
    document.getElementById("subtab-btn-sales-history")?.classList.remove("active");
    document.getElementById("subtab-stock-movements")?.classList.remove("hidden");
    document.getElementById("subtab-sales-history")?.classList.add("hidden");
  });

  document.getElementById("movements-list-container")?.addEventListener("click", (e) => {
    const recBtn = e.target.closest("[data-receipt-sale]");
    const waSaleBtn = e.target.closest("[data-whatsapp-sale]");
    const waMovBtn = e.target.closest("[data-whatsapp-mov]");
    const setBtn = e.target.closest("[data-settle-sale]");
    const revBtn = e.target.closest("[data-reverse-sale]");
    const delSaleBtn = e.target.closest("[data-delete-sale]");
    const delMovBtn = e.target.closest("[data-delete-mov]");

    if (recBtn) {
      const s = state.sales.find((x) => x.id === recBtn.dataset.receiptSale);
      if (s) openReceiptModal(s);
    } else if (waSaleBtn) {
      const s = state.sales.find((x) => x.id === waSaleBtn.dataset.whatsappSale);
      if (s) openWhatsAppModalWithSale(s);
    } else if (waMovBtn) {
      const m = state.movements.find((x) => x.id === waMovBtn.dataset.whatsappMov);
      if (m) openWhatsAppModalWithSale(buildManualMovementReceipt(m));
    } else if (setBtn) {
      settleSaleRemainingBalance(setBtn.dataset.settleSale);
    } else if (revBtn) {
      reverseSale(revBtn.dataset.reverseSale);
    } else if (delSaleBtn) {
      requestDeleteRecord("sale", delSaleBtn.dataset.deleteSale);
    } else if (delMovBtn) {
      requestDeleteRecord("mov", delMovBtn.dataset.deleteMov);
    }
  });

  document.getElementById("confirm-delete-record-btn")?.addEventListener("click", executeDeleteRecord);

  /* Operador de Caixa & Turno */
  [
    "shift-opening-cash-input",
    "shift-closing-exit-input",
    "shift-supply-amount-input",
    "shift-bleed-amount-input"
  ].forEach((id) => bindCurrencyInput(document.getElementById(id)));

  document.getElementById("open-shift-modal-btn")?.addEventListener("click", () => {
    document.getElementById("shift-operator-input").value = state.shift?.operator || state.operatorName || "";
    document.getElementById("shift-turn-select").value = state.shift?.turn || "Tarde";
    document.getElementById("shift-opening-cash-input").value = formatBRL(state.shift?.openingCash || 0);
    document.getElementById("shift-closing-exit-input").value = formatBRL(state.shift?.closingExit || 0);
    document.getElementById("shift-supply-amount-input").value = formatBRL(0);
    document.getElementById("shift-supply-note-input").value = "";
    document.getElementById("shift-bleed-amount-input").value = formatBRL(0);
    document.getElementById("shift-bleed-note-input").value = "";
    document.getElementById("shift-observation-input").value = state.shift?.observation || "";
    openModal("open-shift-modal");
  });

  document.getElementById("register-supply-btn")?.addEventListener("click", () => {
    const amount = parseBRL(document.getElementById("shift-supply-amount-input")?.value);
    const note = String(document.getElementById("shift-supply-note-input")?.value || "").trim() || "Suprimento de caixa";
    if (amount <= 0) {
      showToast("Informe um valor de suprimento maior que zero.", "warning");
      return;
    }
    state.shift.suppliesTotal = Number(state.shift.suppliesTotal || 0) + amount;
    state.shift.logs.unshift({
      id: `SLG-${Date.now()}`,
      createdAt: nowISO(),
      type: "SUPRIMENTO",
      operator: state.operatorName,
      turn: state.shift.turn,
      amount,
      note
    });
    document.getElementById("shift-supply-amount-input").value = formatBRL(0);
    document.getElementById("shift-supply-note-input").value = "";
    saveState(true);
    showToast(`Suprimento de ${formatBRL(amount)} registrado.`, "success");
  });

  document.getElementById("register-bleed-btn")?.addEventListener("click", () => {
    const amount = parseBRL(document.getElementById("shift-bleed-amount-input")?.value);
    const note = String(document.getElementById("shift-bleed-note-input")?.value || "").trim() || "Sangria de caixa";
    if (amount <= 0) {
      showToast("Informe um valor de sangria maior que zero.", "warning");
      return;
    }
    state.shift.bleedsTotal = Number(state.shift.bleedsTotal || 0) + amount;
    state.shift.logs.unshift({
      id: `SLG-${Date.now()}`,
      createdAt: nowISO(),
      type: "SANGRIA",
      operator: state.operatorName,
      turn: state.shift.turn,
      amount,
      note
    });
    document.getElementById("shift-bleed-amount-input").value = formatBRL(0);
    document.getElementById("shift-bleed-note-input").value = "";
    saveState(true);
    showToast(`Sangria de ${formatBRL(amount)} registrada.`, "info");
  });

  document.getElementById("assume-shift-btn")?.addEventListener("click", () => {
    const op = String(document.getElementById("shift-operator-input")?.value || "").trim() || state.operatorName || "Caixa";
    const turn = document.getElementById("shift-turn-select")?.value || "Tarde";
    const openingCash = parseBRL(document.getElementById("shift-opening-cash-input")?.value);
    const closingExit = parseBRL(document.getElementById("shift-closing-exit-input")?.value);
    const obs = String(document.getElementById("shift-observation-input")?.value || "").trim();

    state.operatorName = op;
    state.shift.isOpen = true;
    state.shift.operator = op;
    state.shift.turn = turn;
    state.shift.openedAt = state.shift.openedAt || nowISO();
    state.shift.openingCash = openingCash;
    state.shift.closingExit = closingExit;
    state.shift.observation = obs;
    state.shift.logs.unshift({
      id: `SLG-${Date.now()}`,
      createdAt: nowISO(),
      type: "ABERTURA / ASSUMIR TURNO",
      operator: op,
      turn,
      amount: openingCash,
      note: obs || `Fundo inicial ${formatBRL(openingCash)}`
    });

    closeModal("open-shift-modal");
    saveState(true);
    showToast(`Turno (${turn}) assumido por ${op}.`, "success");
  });

  document.getElementById("open-close-shift-modal-btn")?.addEventListener("click", () => {
    const stats = getShiftStats();
    document.getElementById("close-modal-opening").textContent = formatBRL(stats.opening);
    document.getElementById("close-modal-cash-sales").textContent = formatBRL(stats.cashSales);
    document.getElementById("close-modal-supplies").textContent = formatBRL(stats.supplies);
    document.getElementById("close-modal-bleeds").textContent = formatBRL(stats.bleeds);
    document.getElementById("close-modal-closing-exit").textContent = formatBRL(stats.closingExit);
    document.getElementById("close-modal-drawer-total").textContent = formatBRL(stats.drawerTotal);
    openModal("close-shift-modal");
  });

  document.getElementById("confirm-close-shift-btn")?.addEventListener("click", () => {
    const stats = getShiftStats();
    state.shift.isOpen = false;
    state.shift.closedAt = nowISO();
    state.shift.logs.unshift({
      id: `SLG-${Date.now()}`,
      createdAt: nowISO(),
      type: "ENCERRAMENTO DE TURNO",
      operator: state.shift.operator || state.operatorName,
      turn: state.shift.turn,
      amount: stats.drawerTotal,
      note: `Saldo final na gaveta: ${formatBRL(stats.drawerTotal)}`
    });
    closeModal("close-shift-modal");
    saveState(true);
    showToast("Turno encerrado com sucesso!", "success");
  });

  /* Configurações, Temas, Efeitos & Backup JSON */
  document.getElementById("toggle-themes-accordion-btn")?.addEventListener("click", (e) => {
    const panel = document.getElementById("themes-accordion-panel");
    const chevron = document.getElementById("themes-chevron");
    if (!panel) return;
    const isOpen = panel.classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded", String(isOpen));
    if (chevron) chevron.style.transform = isOpen ? "rotate(180deg)" : "";
  });

  document.getElementById("themes-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-theme-select]");
    if (!btn) return;
    applyTheme(btn.dataset.themeSelect);
    saveState(false);
    showToast(`Tema "${btn.dataset.themeSelect}" aplicado.`, "success");
  });

  document.getElementById("toggle-effects-btn")?.addEventListener("click", () => {
    state.settings.effectsEnabled = !state.settings.effectsEnabled;
    applyEffectsState();
    saveState(false);
    showToast(state.settings.effectsEnabled ? "Efeitos visuais ativados." : "Efeitos visuais desativados.", "info");
  });

  document.getElementById("settings-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    state.settings.storeName = String(document.getElementById("cfg-store-name")?.value || "").trim() || "PDV Unificado";
    state.settings.slogan = String(document.getElementById("cfg-store-slogan")?.value || "").trim();
    state.settings.phone = String(document.getElementById("cfg-store-phone")?.value || "").trim();
    state.settings.cnpj = String(document.getElementById("cfg-store-cnpj")?.value || "").trim();
    state.settings.pixKey = String(document.getElementById("cfg-pix-key")?.value || "").trim();
    state.settings.pixMerchant = String(document.getElementById("cfg-pix-merchant")?.value || "LOJA PDV").trim().toUpperCase();
    state.settings.pixCity = String(document.getElementById("cfg-pix-city")?.value || "FORTALEZA").trim().toUpperCase();

    saveState(true);
    const fb = document.getElementById("cfg-save-feedback");
    if (fb) {
      fb.classList.remove("hidden");
      setTimeout(() => fb.classList.add("hidden"), 2500);
    }
    showToast("Configurações da loja e PIX salvas!", "success");
  });

  document.getElementById("export-backup-btn")?.addEventListener("click", exportBackupJSON);
  document.getElementById("import-backup-input")?.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importBackupJSON(file);
    e.target.value = "";
  });

  document.getElementById("reset-sales-and-movements-btn")?.addEventListener("click", () => {
    openModal("confirm-reset-sales-modal");
  });

  document.getElementById("confirm-reset-sales-btn")?.addEventListener("click", () => {
    state.sales = [];
    state.movements = [];
    state.stockMovements = [];
    closeModal("confirm-reset-sales-modal");
    saveState(true);
    showToast("Vendas e movimentações zeradas.", "info");
  });
}

document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
  setupDragAndDropTabs();
  bindEvents();
  renderAll();
  initFirebaseRealtimeSync();
});