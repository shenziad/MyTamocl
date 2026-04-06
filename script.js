const STORAGE_KEY = "tamocl_state_v2";
const BASE_MINUTES = 25;
const CLOUD_DOC_VERSION = 1;

const TOMATO_TYPES = {
  basic: { label: "基本番茄", baseMinutes: 25, baseCoins: 1.0 },
  homework: { label: "作业番茄", baseMinutes: 25, baseCoins: 0.8 },
  golden: { label: "黄金番茄", baseMinutes: 25, baseCoins: 1.2 },
  super: { label: "超级番茄", baseMinutes: 25, baseCoins: 2.0 }
};

const DEFAULT_REWARDS = [
  { id: "r1", name: "一杯奶茶", cost: 3.0, redeemed: 0 },
  { id: "r2", name: "追剧 30 分钟", cost: 4.5, redeemed: 0 },
  { id: "r3", name: "周末大餐", cost: 10.0, redeemed: 0 }
];

const dom = {
  coinBalance: document.getElementById("coin-balance"),
  coinEarned: document.getElementById("coin-earned"),
  sessionCount: document.getElementById("session-count"),
  estimatedCoins: document.getElementById("estimated-coins"),
  formulaText: document.getElementById("formula-text"),
  timerDisplay: document.getElementById("timer-display"),
  typeList: document.getElementById("type-list"),
  durationRange: document.getElementById("duration-range"),
  durationNumber: document.getElementById("duration-number"),
  startBtn: document.getElementById("start-btn"),
  pauseBtn: document.getElementById("pause-btn"),
  resetBtn: document.getElementById("reset-btn"),
  manualCoinForm: document.getElementById("manual-coin-form"),
  manualCoinAmount: document.getElementById("manual-coin-amount"),
  manualCoinNote: document.getElementById("manual-coin-note"),
  rewardForm: document.getElementById("reward-form"),
  rewardName: document.getElementById("reward-name"),
  rewardCost: document.getElementById("reward-cost"),
  rewardList: document.getElementById("reward-list"),
  historyList: document.getElementById("history-list"),
  toast: document.getElementById("toast"),
  syncStatus: document.getElementById("sync-status"),
  userLabel: document.getElementById("user-label"),
  loginBtn: document.getElementById("login-btn"),
  logoutBtn: document.getElementById("logout-btn")
};

const state = {
  selectedType: "basic",
  preferredDuration: BASE_MINUTES,
  balance: 0,
  totalEarned: 0,
  totalCompleted: 0,
  byType: {
    basic: 0,
    homework: 0,
    golden: 0,
    super: 0
  },
  rewards: [...DEFAULT_REWARDS],
  history: [],
  updatedAtMs: Date.now()
};

const timer = {
  running: false,
  intervalId: null,
  remainingSeconds: BASE_MINUTES * 60,
  sessionMinutes: BASE_MINUTES
};

const syncState = {
  enabled: false,
  auth: null,
  db: null,
  user: null,
  uploadTimer: null,
  unsubscribeSnapshot: null,
  applyingRemote: false,
  lastSeenRemoteUpdatedAtMs: 0,
  pendingRemoteState: null
};

function parseStoredData(raw) {
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch (error) {
    console.warn("无法读取本地数据，已忽略。", error);
    return null;
  }
}

function toSafeNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatCoins(value) {
  return Number(value).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function formatTime(totalSeconds) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(safeSeconds / 60)).padStart(2, "0");
  const ss = String(safeSeconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeRewards(value) {
  if (!Array.isArray(value)) {
    return null;
  }

  return value
    .map((reward) => ({
      id: String(reward.id || `r-${Date.now()}-${Math.random().toString(16).slice(2)}`),
      name: String(reward.name || "未命名奖励").trim().slice(0, 24) || "未命名奖励",
      cost: toSafeNumber(reward.cost, 1),
      redeemed: clamp(Math.round(toSafeNumber(reward.redeemed, 0)), 0, 999999)
    }))
    .filter((reward) => reward.cost > 0);
}

function normalizeHistory(value) {
  if (!Array.isArray(value)) {
    return null;
  }

  return value
    .map((item) => ({
      time: toSafeNumber(item.time, Date.now()),
      type: String(item.type || "session"),
      text: String(item.text || "")
    }))
    .slice(0, 20);
}

function applyStateData(data) {
  if (!data || typeof data !== "object") {
    return;
  }

  if (TOMATO_TYPES[data.selectedType]) {
    state.selectedType = data.selectedType;
  }

  state.preferredDuration = clamp(
    Math.round(toSafeNumber(data.preferredDuration, state.preferredDuration)),
    1,
    180
  );

  state.balance = toSafeNumber(data.balance, 0);
  state.totalEarned = toSafeNumber(data.totalEarned, 0);
  state.totalCompleted = clamp(Math.round(toSafeNumber(data.totalCompleted, 0)), 0, 999999);

  const storedByType = data.byType || {};
  Object.keys(state.byType).forEach((key) => {
    state.byType[key] = clamp(Math.round(toSafeNumber(storedByType[key], 0)), 0, 999999);
  });

  const rewards = normalizeRewards(data.rewards);
  if (rewards) {
    state.rewards = rewards;
  }

  const history = normalizeHistory(data.history);
  if (history) {
    state.history = history;
  }

  state.updatedAtMs = toSafeNumber(data.updatedAtMs, state.updatedAtMs);
}

function buildPersistedData() {
  return {
    selectedType: state.selectedType,
    preferredDuration: state.preferredDuration,
    balance: state.balance,
    totalEarned: state.totalEarned,
    totalCompleted: state.totalCompleted,
    byType: state.byType,
    rewards: state.rewards,
    history: state.history,
    updatedAtMs: state.updatedAtMs
  };
}

function loadState() {
  const parsed = parseStoredData(localStorage.getItem(STORAGE_KEY));
  if (!parsed) {
    return;
  }

  applyStateData(parsed);
}

function saveState(options = {}) {
  const touch = options.touch !== false;
  const syncCloud = options.syncCloud !== false;

  if (touch) {
    state.updatedAtMs = Date.now();
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(buildPersistedData()));

  if (syncCloud) {
    scheduleCloudUpload();
  }
}

function showToast(message) {
  dom.toast.textContent = message;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    dom.toast.textContent = "";
  }, 2200);
}

function setSyncBadge(text, mode) {
  dom.syncStatus.textContent = text;
  dom.syncStatus.classList.remove("local", "cloud", "pending", "error");
  dom.syncStatus.classList.add(mode);
}

function updateAuthUi() {
  if (!syncState.enabled) {
    dom.userLabel.textContent = "未配置 Firebase";
    dom.loginBtn.disabled = true;
    dom.logoutBtn.disabled = true;
    return;
  }

  if (!syncState.user) {
    dom.userLabel.textContent = "未登录";
    dom.loginBtn.disabled = false;
    dom.logoutBtn.disabled = true;
    return;
  }

  dom.userLabel.textContent = syncState.user.displayName || syncState.user.email || "已登录";
  dom.loginBtn.disabled = true;
  dom.logoutBtn.disabled = false;
}

function updateStats() {
  dom.coinBalance.textContent = formatCoins(state.balance);
  dom.coinEarned.textContent = formatCoins(state.totalEarned);
  dom.sessionCount.textContent = String(state.totalCompleted);
}

function updateTimerView() {
  dom.timerDisplay.textContent = formatTime(timer.remainingSeconds);
  dom.timerDisplay.classList.toggle("running", timer.running);
}

function getDurationMinutes() {
  const raw = toSafeNumber(dom.durationNumber.value, state.preferredDuration);
  return clamp(Math.round(raw), 1, 180);
}

function updateFormulaAndEstimate() {
  const conf = TOMATO_TYPES[state.selectedType];
  const minutes = getDurationMinutes();
  const coins = computeCoins(state.selectedType, minutes);

  dom.estimatedCoins.textContent = formatCoins(coins);
  dom.formulaText.textContent = `结算公式：${formatCoins(conf.baseCoins)} × 时长 / ${conf.baseMinutes} = ${formatCoins(coins)} 币`;
}

function setDuration(minutes, options = {}) {
  const persist = options.persist === true;
  const value = clamp(Math.round(toSafeNumber(minutes, BASE_MINUTES)), 1, 180);

  dom.durationNumber.value = String(value);
  dom.durationRange.value = String(clamp(value, 5, 180));
  state.preferredDuration = value;

  if (!timer.running) {
    timer.remainingSeconds = value * 60;
    timer.sessionMinutes = value;
    updateTimerView();
  }

  updateFormulaAndEstimate();

  if (persist) {
    saveState();
  }
}

function computeCoins(typeKey, minutes) {
  const conf = TOMATO_TYPES[typeKey];
  if (!conf) {
    return 0;
  }
  return (minutes / conf.baseMinutes) * conf.baseCoins;
}

function setSelectedType(typeKey, options = {}) {
  const applyDefaultDuration = options.applyDefaultDuration !== false;
  const persist = options.persist === true;

  if (!TOMATO_TYPES[typeKey] || timer.running) {
    return;
  }

  state.selectedType = typeKey;
  document.querySelectorAll(".type-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === typeKey);
  });

  if (applyDefaultDuration) {
    setDuration(TOMATO_TYPES[typeKey].baseMinutes, { persist: false });
  } else {
    updateFormulaAndEstimate();
  }

  if (persist) {
    saveState();
  }
}

function setControlsDisabled(disabled) {
  document.querySelectorAll(".type-btn").forEach((btn) => {
    btn.disabled = disabled;
  });
  dom.durationRange.disabled = disabled;
  dom.durationNumber.disabled = disabled;
}

function pushHistory(text, type = "session") {
  state.history.unshift({ time: Date.now(), text, type });
  state.history = state.history.slice(0, 20);
}

function renderHistory() {
  dom.historyList.innerHTML = "";

  if (state.history.length === 0) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.textContent = "还没有记录，完成一个番茄钟开始积累吧。";
    dom.historyList.appendChild(li);
    return;
  }

  state.history.forEach((item) => {
    const li = document.createElement("li");
    li.className = "history-item";
    const timeLabel = new Date(item.time).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
    li.textContent = `${timeLabel} · ${item.text}`;
    dom.historyList.appendChild(li);
  });
}

function renderRewards() {
  dom.rewardList.innerHTML = "";

  if (state.rewards.length === 0) {
    const li = document.createElement("li");
    li.className = "reward-item";
    li.textContent = "还没有奖励，先添加一个吧。";
    dom.rewardList.appendChild(li);
    return;
  }

  state.rewards.forEach((reward) => {
    const li = document.createElement("li");
    li.className = "reward-item";
    li.innerHTML = `
      <div class="reward-row">
        <div class="reward-meta">
          <span class="reward-name">${escapeHtml(reward.name)}</span>
          <span class="reward-note">需要 ${formatCoins(reward.cost)} 币 · 已兑换 ${reward.redeemed} 次</span>
        </div>
        <div class="reward-actions">
          <button class="btn btn-redeem" data-action="redeem" data-id="${escapeHtml(reward.id)}" ${state.balance >= reward.cost ? "" : "disabled"}>兑换</button>
          <button class="btn btn-delete" data-action="delete" data-id="${escapeHtml(reward.id)}">删除</button>
        </div>
      </div>
    `;
    dom.rewardList.appendChild(li);
  });
}

function refreshViewFromState() {
  if (!timer.running) {
    setSelectedType(state.selectedType, { applyDefaultDuration: false, persist: false });
    setDuration(state.preferredDuration, { persist: false });
  }

  updateStats();
  updateFormulaAndEstimate();
  updateTimerView();
  renderRewards();
  renderHistory();
}

function tryApplyRemoteState(remoteAppState, remoteUpdatedAtMs) {
  if (!remoteAppState || typeof remoteAppState !== "object") {
    return false;
  }

  if (timer.running) {
    syncState.pendingRemoteState = {
      appState: remoteAppState,
      updatedAtMs: remoteUpdatedAtMs
    };
    setSyncBadge("有云端更新待应用", "pending");
    return false;
  }

  syncState.applyingRemote = true;
  applyStateData({ ...remoteAppState, updatedAtMs: remoteUpdatedAtMs });
  refreshViewFromState();
  saveState({ touch: false, syncCloud: false });
  syncState.applyingRemote = false;
  syncState.pendingRemoteState = null;
  setSyncBadge("云端已同步", "cloud");
  return true;
}

function applyPendingRemoteStateIfAny() {
  if (!syncState.pendingRemoteState || timer.running) {
    return;
  }

  const pending = syncState.pendingRemoteState;
  const applied = tryApplyRemoteState(pending.appState, pending.updatedAtMs);
  if (applied) {
    showToast("已应用等待中的云端更新");
  }
}

function finishSession() {
  window.clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.running = false;
  setControlsDisabled(false);

  const sessionType = state.selectedType;
  const conf = TOMATO_TYPES[sessionType];
  const earned = computeCoins(sessionType, timer.sessionMinutes);

  state.balance += earned;
  state.totalEarned += earned;
  state.totalCompleted += 1;
  state.byType[sessionType] += 1;

  const historyText = `${conf.label} ${timer.sessionMinutes} 分钟，获得 ${formatCoins(earned)} 币`;
  pushHistory(historyText, "session");
  showToast(`完成啦！+${formatCoins(earned)} 番茄币`);

  timer.remainingSeconds = getDurationMinutes() * 60;
  timer.sessionMinutes = getDurationMinutes();

  updateStats();
  updateFormulaAndEstimate();
  updateTimerView();
  renderRewards();
  renderHistory();
  saveState();
  applyPendingRemoteStateIfAny();
}

function startTimer() {
  if (timer.running) {
    return;
  }

  if (timer.remainingSeconds <= 0) {
    timer.remainingSeconds = getDurationMinutes() * 60;
  }

  timer.sessionMinutes = getDurationMinutes();
  timer.running = true;
  setControlsDisabled(true);
  updateTimerView();

  timer.intervalId = window.setInterval(() => {
    timer.remainingSeconds -= 1;
    if (timer.remainingSeconds <= 0) {
      timer.remainingSeconds = 0;
      updateTimerView();
      finishSession();
      return;
    }
    updateTimerView();
  }, 1000);
}

function pauseTimer() {
  if (!timer.running) {
    return;
  }

  window.clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.running = false;
  setControlsDisabled(false);
  updateTimerView();
  applyPendingRemoteStateIfAny();
}

function resetTimer() {
  window.clearInterval(timer.intervalId);
  timer.intervalId = null;
  timer.running = false;
  setControlsDisabled(false);
  timer.remainingSeconds = getDurationMinutes() * 60;
  timer.sessionMinutes = getDurationMinutes();
  updateTimerView();
  applyPendingRemoteStateIfAny();
}

function addReward(event) {
  event.preventDefault();

  const name = String(dom.rewardName.value || "").trim();
  const cost = toSafeNumber(dom.rewardCost.value, 0);

  if (!name) {
    showToast("奖励名称不能为空");
    return;
  }

  if (!Number.isFinite(cost) || cost <= 0) {
    showToast("番茄币消耗必须大于 0");
    return;
  }

  state.rewards.push({
    id: `r-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name: name.slice(0, 24),
    cost: Number(cost.toFixed(2)),
    redeemed: 0
  });

  dom.rewardName.value = "";
  dom.rewardCost.value = "";
  showToast("奖励已添加");

  renderRewards();
  saveState();
}

function addManualCoins(event) {
  event.preventDefault();

  const amount = toSafeNumber(dom.manualCoinAmount.value, 0);
  const note = String(dom.manualCoinNote.value || "").trim().slice(0, 28);

  if (!Number.isFinite(amount) || amount <= 0) {
    showToast("手动添加金额必须大于 0");
    return;
  }

  const safeAmount = Number(amount.toFixed(2));
  state.balance += safeAmount;
  state.totalEarned += safeAmount;

  const suffix = note ? `（${note}）` : "";
  pushHistory(`手动添加番茄币 +${formatCoins(safeAmount)}${suffix}`, "manual");

  dom.manualCoinAmount.value = "";
  dom.manualCoinNote.value = "";

  updateStats();
  renderRewards();
  renderHistory();
  saveState();
  showToast(`已手动添加 ${formatCoins(safeAmount)} 番茄币`);
}

function handleRewardClick(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }

  const action = target.dataset.action;
  const id = target.dataset.id;
  if (!action || !id) {
    return;
  }

  const rewardIndex = state.rewards.findIndex((reward) => reward.id === id);
  if (rewardIndex < 0) {
    return;
  }

  const reward = state.rewards[rewardIndex];

  if (action === "redeem") {
    if (state.balance < reward.cost) {
      showToast("番茄币不足，继续专注加油");
      return;
    }

    state.balance -= reward.cost;
    reward.redeemed += 1;
    pushHistory(`兑换奖励：${reward.name}（-${formatCoins(reward.cost)} 币）`, "redeem");
    showToast(`已兑换：${reward.name}`);

    updateStats();
    renderRewards();
    renderHistory();
    saveState();
    return;
  }

  if (action === "delete") {
    state.rewards.splice(rewardIndex, 1);
    showToast("奖励已删除");
    renderRewards();
    saveState();
  }
}

function hasFirebaseConfig(config) {
  if (!config || typeof config !== "object") {
    return false;
  }

  const required = ["apiKey", "authDomain", "projectId"];
  return required.every((key) => typeof config[key] === "string" && config[key].trim().length > 0);
}

function getUserDocRef() {
  if (!syncState.db || !syncState.user) {
    return null;
  }
  return syncState.db.collection("users").doc(syncState.user.uid);
}

function scheduleCloudUpload() {
  if (!syncState.enabled || !syncState.user || syncState.applyingRemote) {
    return;
  }

  window.clearTimeout(syncState.uploadTimer);
  syncState.uploadTimer = window.setTimeout(() => {
    uploadStateNow();
  }, 700);
}

async function uploadStateNow() {
  const ref = getUserDocRef();
  if (!ref) {
    return;
  }

  try {
    await ref.set(
      {
        appState: buildPersistedData(),
        updatedAtMs: state.updatedAtMs,
        version: CLOUD_DOC_VERSION,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    syncState.lastSeenRemoteUpdatedAtMs = Math.max(syncState.lastSeenRemoteUpdatedAtMs, state.updatedAtMs);
    if (!syncState.pendingRemoteState) {
      setSyncBadge("云端已同步", "cloud");
    }
  } catch (error) {
    console.error("上传云端失败", error);
    setSyncBadge("云同步失败", "error");
  }
}

function handleRemoteSnapshot(snapshot) {
  if (!snapshot.exists) {
    return;
  }

  const data = snapshot.data() || {};
  const remoteUpdatedAtMs = toSafeNumber(data.updatedAtMs, 0);
  if (!remoteUpdatedAtMs || remoteUpdatedAtMs <= syncState.lastSeenRemoteUpdatedAtMs) {
    return;
  }

  syncState.lastSeenRemoteUpdatedAtMs = remoteUpdatedAtMs;

  const remoteAppState = data.appState;
  if (!remoteAppState) {
    return;
  }

  if (remoteUpdatedAtMs <= state.updatedAtMs + 30) {
    return;
  }

  const applied = tryApplyRemoteState(remoteAppState, remoteUpdatedAtMs);
  if (applied) {
    showToast("检测到其他设备更新，已同步");
  }
}

async function bootstrapCloudForCurrentUser() {
  const ref = getUserDocRef();
  if (!ref) {
    return;
  }

  const snapshot = await ref.get();
  if (!snapshot.exists) {
    await uploadStateNow();
    showToast("首次登录，已创建云端数据");
  } else {
    const remote = snapshot.data() || {};
    const remoteUpdatedAtMs = toSafeNumber(remote.updatedAtMs, 0);
    const remoteAppState = remote.appState;

    syncState.lastSeenRemoteUpdatedAtMs = remoteUpdatedAtMs;

    if (remoteAppState && remoteUpdatedAtMs > state.updatedAtMs) {
      const applied = tryApplyRemoteState(remoteAppState, remoteUpdatedAtMs);
      if (applied) {
        showToast("已从云端拉取最新数据");
      }
    } else {
      await uploadStateNow();
      showToast("已将本地数据同步到云端");
    }
  }

  if (syncState.unsubscribeSnapshot) {
    syncState.unsubscribeSnapshot();
  }
  syncState.unsubscribeSnapshot = ref.onSnapshot(
    (doc) => {
      handleRemoteSnapshot(doc);
    },
    (error) => {
      console.error("云端监听失败", error);
      setSyncBadge("云同步监听失败", "error");
    }
  );

  setSyncBadge("云端已同步", "cloud");
}

async function handleAuthStateChanged(user) {
  if (syncState.unsubscribeSnapshot) {
    syncState.unsubscribeSnapshot();
    syncState.unsubscribeSnapshot = null;
  }

  syncState.user = user;

  if (!user) {
    syncState.lastSeenRemoteUpdatedAtMs = 0;
    syncState.pendingRemoteState = null;
    setSyncBadge("本地模式（未登录）", "local");
    updateAuthUi();
    return;
  }

  setSyncBadge("云端连接中...", "pending");
  updateAuthUi();

  try {
    await bootstrapCloudForCurrentUser();
  } catch (error) {
    console.error("初始化云同步失败", error);
    setSyncBadge("云同步初始化失败", "error");
    showToast("云同步初始化失败，请稍后重试");
  }
}

async function loginWithGoogle() {
  if (!syncState.enabled || !syncState.auth) {
    showToast("尚未配置 Firebase");
    return;
  }

  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    await syncState.auth.signInWithPopup(provider);
  } catch (error) {
    const popupBlocked =
      error &&
      (error.code === "auth/popup-blocked" ||
        error.code === "auth/popup-closed-by-user" ||
        error.code === "auth/cancelled-popup-request");

    if (popupBlocked) {
      await syncState.auth.signInWithRedirect(provider);
      return;
    }

    console.error("Google 登录失败", error);
    showToast("登录失败，请重试");
  }
}

async function logout() {
  if (!syncState.auth) {
    return;
  }

  try {
    await syncState.auth.signOut();
    showToast("已退出登录，当前为本地模式");
  } catch (error) {
    console.error("退出失败", error);
    showToast("退出失败，请重试");
  }
}

function initFirebaseSync() {
  const config = window.FIREBASE_CONFIG;
  if (!window.firebase || !hasFirebaseConfig(config)) {
    syncState.enabled = false;
    setSyncBadge("本地模式（未配置）", "local");
    updateAuthUi();
    return;
  }

  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(config);
    }

    syncState.auth = firebase.auth();
    syncState.db = firebase.firestore();
    syncState.enabled = true;

    setSyncBadge("云同步就绪，请登录", "local");
    updateAuthUi();

    syncState.auth.onAuthStateChanged((user) => {
      handleAuthStateChanged(user);
    });
  } catch (error) {
    console.error("Firebase 初始化失败", error);
    syncState.enabled = false;
    setSyncBadge("Firebase 初始化失败", "error");
    updateAuthUi();
  }
}

function bindEvents() {
  dom.typeList.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const btn = target.closest(".type-btn");
    if (!btn || !(btn instanceof HTMLButtonElement)) {
      return;
    }

    setSelectedType(btn.dataset.type, { applyDefaultDuration: true, persist: true });
  });

  dom.durationRange.addEventListener("input", () => {
    const value = toSafeNumber(dom.durationRange.value, BASE_MINUTES);
    setDuration(value, { persist: true });
  });

  dom.durationNumber.addEventListener("input", () => {
    setDuration(dom.durationNumber.value, { persist: true });
  });

  dom.startBtn.addEventListener("click", startTimer);
  dom.pauseBtn.addEventListener("click", pauseTimer);
  dom.resetBtn.addEventListener("click", resetTimer);

  dom.manualCoinForm.addEventListener("submit", addManualCoins);
  dom.rewardForm.addEventListener("submit", addReward);
  dom.rewardList.addEventListener("click", handleRewardClick);

  dom.loginBtn.addEventListener("click", loginWithGoogle);
  dom.logoutBtn.addEventListener("click", logout);
}

function init() {
  loadState();
  bindEvents();

  setSelectedType(state.selectedType, { applyDefaultDuration: false, persist: false });
  setDuration(state.preferredDuration, { persist: false });

  updateStats();
  updateFormulaAndEstimate();
  updateTimerView();
  renderRewards();
  renderHistory();
  updateAuthUi();

  initFirebaseSync();
}

init();
