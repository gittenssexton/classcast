// ClassCast teacher page (no-install web version).
// Shares one tab with Chrome's built-in tab picker. Every newly shared tab
// waits for the teacher's approval; until then students see the sign and no
// picture is sent. Students connect peer-to-peer (WebRTC); the free PeerJS
// server only introduces the two sides. Student messages go only to this page.

const PREFIX = "classcast-";
const STUN = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
const MAX_BITRATE = 1_500_000;
const MAX_LEN = 500;
const VIEWER = new URL("../", location.href).href;

const $ = (id) => document.getElementById(id);
let peer = null, roomCode = "", locked = false, ended = false, roomLanOnly = false;
let stream = null, pending = false, screenOff = false;
let settings = { lanOnly: false, maxStudents: 20, sign: { emoji: "🚧", text: "Be right back!" } };
const students = new Map();   // peerId -> {id, name, conn, call, unread}
const links = new Map();      // id -> {id, href, label}
let selected = null, log = [];
const wins = { chat: { forced: false, locked: false, x: 1, y: 1 }, links: { forced: false, locked: false, x: 0, y: 0 }, time: { forced: false, locked: false, x: 0.5, y: 0 } };
let timer = null;             // {mode, running, baseMs, at, label}

// ---------- storage (this browser only) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
};
function loadState() {
  log = store.get("classcast_log", []);
  settings = Object.assign(settings, store.get("classcast_settings", {}));
  $("lanOnly").checked = settings.lanOnly;
  $("maxStudents").value = settings.maxStudents;
  $("signEmoji").value = settings.sign.emoji;
  $("signText").value = settings.sign.text;
}
const saveSettings = () => store.set("classcast_settings", settings);
let saveTimer = null, warnedFull = false;
function saveLog() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!store.set("classcast_log", log) && !warnedFull) { warnedFull = true; alert("The message log is too big to keep saving here. Click Export log (CSV), then Clear log."); } }, 300);
}
function addLog(from, student, text) {
  log.push({ ts: new Date().toISOString(), room: roomCode, from, studentName: student ? student.name : "", studentId: student ? student.id : "", text });
  saveLog();
  $("logCount").textContent = `${log.length} messages logged`;
}

// ---------- room ----------
function makeCode() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => A[n % A.length]).join("");
}
function openRoom() {
  if (peer) { try { peer.destroy(); } catch {} }
  for (const s of [...students.values()]) closeStudent(s, false);
  roomCode = makeCode();
  roomLanOnly = settings.lanOnly;
  $("roomCode").textContent = roomCode;
  $("joinLink").value = `${VIEWER}#${roomCode}`;
  setStatus("off", "Connecting…");
  peer = new Peer(PREFIX + roomCode, { config: { iceServers: roomLanOnly ? [] : STUN }, debug: 1 });
  peer.on("open", () => { refreshStatus(); addSystem(`Room ${roomCode} opened${roomLanOnly ? " (same network only)" : ""}.`); });
  peer.on("connection", onConnection);
  peer.on("disconnected", () => { if (ended) return; setStatus("off", "Reconnecting…"); setTimeout(() => peer && !peer.destroyed && peer.reconnect(), 1500); });
  peer.on("error", (err) => {
    if (err.type === "unavailable-id") return openRoom();
    if (err.type === "peer-unavailable") return;
    console.warn(err);
    if (["network", "server-error", "socket-error", "socket-closed"].includes(err.type)) setStatus("off", "Connection problem - retrying");
  });
}
function setStatus(cls, text) { const el = $("status"); el.className = "status " + cls; el.textContent = text; }
function refreshStatus() {
  if (ended) return setStatus("off", "Class ended");
  if (!stream) return setStatus("ready", "Ready - nothing shared");
  if (pending) return setStatus("wait", "Waiting for your approval");
  if (screenOff) return setStatus("wait", "Sign showing");
  setStatus("live", "LIVE");
}

// ---------- same-network check ----------
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|127\.|fc|fd|fe80:|::1$)/i;
async function isLocalConnection(pc) {
  for (let i = 0; i < 20; i++) {
    const stats = await pc.getStats();
    let pair = null; const byId = {};
    stats.forEach((r) => { byId[r.id] = r; });
    stats.forEach((r) => { if (r.type === "transport" && r.selectedCandidatePairId) pair = byId[r.selectedCandidatePairId]; });
    if (!pair) stats.forEach((r) => { if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") pair = r; });
    if (pair) {
      const L = byId[pair.localCandidateId] || {}, R = byId[pair.remoteCandidateId] || {};
      if (L.candidateType && L.candidateType !== "host") return false;
      if (R.candidateType === "host") return true;
      if (R.candidateType === "prflx") { const a = R.address || R.ip || ""; return !a || a.endsWith(".local") || PRIVATE.test(a); }
      return false;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

// ---------- students ----------
function onConnection(conn) {
  conn.on("data", (msg) => handleData(conn, msg));
  conn.on("close", () => { const s = students.get(conn.peer); if (s) closeStudent(s, true); });
  conn.on("error", () => { const s = students.get(conn.peer); if (s) closeStudent(s, true); });
}
function refuse(conn, name, type, why) {
  if (why) { addLog("system", { name, id: conn.peer }, why); renderThread(); }
  try { conn.send({ type }); } catch {}
  setTimeout(() => conn.close(), 500);
}
async function handleData(conn, msg) {
  if (!msg || typeof msg !== "object") return;
  let s = students.get(conn.peer);
  if (msg.type === "hello") {
    if (s || conn._ccChecking) return;
    const name = String(msg.name || "").trim().slice(0, 40) || "Student";
    if (locked || ended) return refuse(conn, name, "locked");
    if (students.size >= settings.maxStudents) return refuse(conn, name, "full", `${name} could not join: class is full (${settings.maxStudents})`);
    if (roomLanOnly) {
      conn._ccChecking = true;
      const ok = conn.peerConnection ? await isLocalConnection(conn.peerConnection) : false;
      if (!ok) return refuse(conn, name, "offnet", `${name} was blocked: not on the class network`);
    }
    if (students.size >= settings.maxStudents) return refuse(conn, name, "full");
    s = { id: conn.peer, name, conn, call: null, unread: 0 };
    students.set(conn.peer, s);
    conn.send({ type: "welcome" });
    conn.send(stateMsg()); conn.send(linksMsg()); conn.send(timerMsg()); conn.send({ type: "windows", wins }); conn.send(inkMsg());
    addLog("system", s, `${name} joined`);
    if (stream) callStudent(s);
    renderRoster(); renderThread();
    return;
  }
  if (!s) return;
  if (msg.type === "chat") {
    const text = String(msg.text || "").slice(0, MAX_LEN).trim();
    if (!text) return;
    addLog("student", s, text);
    if (selected !== s.id) s.unread++;
    renderRoster(); renderThread(); ding();
  }
}
function closeStudent(s, logIt) {
  if (s.call) { try { s.call.close(); } catch {} }
  try { s.conn.close(); } catch {}
  students.delete(s.id);
  if (logIt) addLog("system", s, `${s.name} left`);
  if (selected === s.id) selected = null;
  renderRoster(); renderThread();
}
function kick(s) {
  if (!confirm(`Remove ${s.name} from the session?`)) return;
  try { s.conn.send({ type: "kicked" }); } catch {}
  addLog("system", s, `${s.name} was removed by the teacher`);
  setTimeout(() => closeStudent(s, false), 300);
}
const broadcast = (m) => { for (const s of students.values()) { try { s.conn.send(m); } catch {} } };

// ---------- what students see ----------
const curtainOn = () => !!stream && (pending || screenOff);
function stateMsg() { return { type: "state", live: !!stream, curtain: curtainOn(), sign: settings.sign }; }
function linksMsg() { return { type: "links", links: [...links.values()].map((l) => ({ id: l.id, href: l.href, label: l.label, rect: null })) }; }
function applyVisibility() {
  const show = !!stream && !pending && !screenOff;
  if (stream) {
    const t = stream.getVideoTracks()[0];
    if (show) setTimeout(() => { if (!pending && !screenOff && stream && stream.getVideoTracks()[0] === t) t.enabled = true; }, 200);
    else t.enabled = false;                       // black frames only
  }
  $("previewStripes").classList.toggle("on", !!stream && pending);
  $("screenBtn").disabled = $("stopBtn").disabled = !stream;
  $("screenBtn").textContent = screenOff ? "▶ Screen on (hide sign)" : "🚧 Screen off (show sign)";
  $("shareBtn").textContent = stream ? "📺 Share a different tab" : "📺 Share a tab";
  $("previewEmpty").style.display = stream ? "none" : "";
  $("howto").style.display = stream ? "none" : "";
  refreshStatus();
  broadcast(stateMsg());
  sizeInk();
}

// ---------- sharing ----------
async function shareTab() {
  let s;
  try {
    s = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser", frameRate: { ideal: 15, max: 15 }, width: { max: 1920 }, height: { max: 1080 } },
      audio: false, preferCurrentTab: false, selfBrowserSurface: "exclude", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude"
    });
  } catch (e) { if (e && e.name !== "NotAllowedError") alert("Couldn't share: " + e.message); return; }
  const track = s.getVideoTracks()[0];
  try { track.contentHint = "detail"; } catch {}
  track.enabled = false;
  const old = stream;
  stream = s; pending = true;                       // every new tab needs approval
  strokes.length = 0; sendInk();
  track.addEventListener("ended", () => { if (stream === s) stopShare(); });
  $("preview").srcObject = stream;
  const label = track.label || "";
  $("pendingTitle").textContent = label ? `Sharing: ${label.slice(0, 60)}` : "Check this is the right tab.";
  for (const st of students.values()) {
    const sender = st.call && st.call.peerConnection && st.call.peerConnection.getSenders().find((x) => x.track && x.track.kind === "video");
    if (sender) { try { await sender.replaceTrack(track); continue; } catch {} }
    callStudent(st);
  }
  if (old) old.getTracks().forEach((t) => t.stop());
  addSystem("New tab shared. Waiting for your approval.");
  applyVisibility(); renderRoster();
}
function callStudent(s) {
  if (!stream) return;
  if (s.call) { try { s.call.close(); } catch {} }
  const call = peer.call(s.id, stream);
  s.call = call;
  const pc = call.peerConnection;
  if (pc) pc.addEventListener("connectionstatechange", () => { if (pc.connectionState === "connected") limitBitrate(pc); renderRoster(); });
  call.on("close", () => { if (s.call === call) s.call = null; renderRoster(); });
  call.on("error", () => { if (s.call === call) s.call = null; renderRoster(); });
}
async function limitBitrate(pc) {
  for (const sender of pc.getSenders()) {
    if (!sender.track || sender.track.kind !== "video") continue;
    const p = sender.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = MAX_BITRATE;
    p.degradationPreference = "maintain-resolution";
    try { await sender.setParameters(p); } catch {}
  }
}
function approve() { if (!stream || !pending) return; pending = false; addSystem("Tab approved and shown to class."); applyVisibility(); }
function setScreenOff(on) { screenOff = !!on; addSystem(screenOff ? "Screen off: sign showing." : "Screen on."); applyVisibility(); }
function stopShare() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; pending = false;
  strokes.length = 0; sendInk();
  $("preview").srcObject = null;
  for (const s of students.values()) { if (s.call) { try { s.call.close(); } catch {} s.call = null; } }
  addSystem("Sharing stopped.");
  applyVisibility(); renderRoster();
}

// ---------- drawing on the preview (students see it too) ----------
const ink = $("ink"), ictx = ink.getContext("2d");
const strokes = [];           // {kind, color, pts:[[x,y]...]} with x,y from 0 to 1 across the picture
let inkTool = "off", inkColor = "#e53935", cur = null;
function picBox() {           // where the shared picture sits inside the preview
  const v = $("preview"), W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return { x: 0, y: 0, w: W, h: H };
  const s = Math.min(W / vw, H / vh);
  return { x: (W - vw * s) / 2, y: (H - vh * s) / 2, w: vw * s, h: vh * s };
}
function sizeInk() {
  const d = devicePixelRatio || 1, r = $("preview").getBoundingClientRect();
  ink.width = Math.round(r.width * d); ink.height = Math.round(r.height * d);
  ictx.setTransform(d, 0, 0, d, 0, 0);
  drawInk();
}
function drawStroke(g, s, b) {
  g.save(); g.lineCap = g.lineJoin = "round";
  const P = ([x, y]) => [b.x + x * b.w, b.y + y * b.h];
  if (s.kind === "circle") {
    const [a, c] = [P(s.pts[0]), P(s.pts[s.pts.length - 1])];
    g.strokeStyle = s.color; g.lineWidth = Math.max(2, b.w * 0.004);
    g.beginPath(); g.ellipse((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, Math.abs(c[0] - a[0]) / 2 || 1, Math.abs(c[1] - a[1]) / 2 || 1, 0, 0, Math.PI * 2); g.stroke();
  } else {
    g.strokeStyle = s.kind === "hl" ? "#ffeb3b" : s.color;
    g.globalAlpha = s.kind === "hl" ? 0.38 : 1;
    g.lineWidth = s.kind === "hl" ? Math.max(8, b.w * 0.02) : Math.max(2, b.w * 0.004);
    if (s.kind === "hl") g.lineCap = "butt";
    g.beginPath(); s.pts.map(P).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  }
  g.restore();
}
function drawInk() {
  const r = $("preview").getBoundingClientRect();
  ictx.clearRect(0, 0, r.width, r.height);
  const b = picBox();
  strokes.forEach((s) => drawStroke(ictx, s, b)); if (cur) drawStroke(ictx, cur, b);
}
const inkMsg = () => ({ type: "ink", strokes: cur ? strokes.concat([cur]) : strokes });
let inkTimer = 0;
function sendInk(now) { clearTimeout(inkTimer); inkTimer = setTimeout(() => broadcast(inkMsg()), now === false ? 80 : 0); }
function toPic(e) {
  const r = ink.getBoundingClientRect(), b = picBox();
  return [Math.min(1, Math.max(0, (e.clientX - r.left - b.x) / b.w)), Math.min(1, Math.max(0, (e.clientY - r.top - b.y) / b.h))];
}
ink.addEventListener("pointerdown", (e) => {
  if (inkTool === "off" || !stream) return;
  ink.setPointerCapture(e.pointerId);
  cur = { kind: inkTool, color: inkColor, pts: [toPic(e)] };
});
ink.addEventListener("pointermove", (e) => { if (!cur) return; cur.pts.push(toPic(e)); if (cur.pts.length > 600) cur.pts.splice(1, 1); drawInk(); sendInk(false); });
const endStroke = () => { if (!cur) return; strokes.push(cur); cur = null; if (strokes.length > 80) strokes.shift(); drawInk(); sendInk(); };
ink.addEventListener("pointerup", endStroke); ink.addEventListener("pointercancel", endStroke);
document.querySelector(".inkbar").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.t) { inkTool = b.dataset.t; document.querySelectorAll(".inkbar [data-t]").forEach((x) => x.classList.toggle("sel", x === b)); ink.className = inkTool === "off" ? "off" : "on"; }
  if (b.dataset.c) { inkColor = b.dataset.c; document.querySelectorAll(".inkbar .sw").forEach((x) => x.classList.toggle("sel", x === b)); }
  if (b.id === "inkClear") { strokes.length = 0; cur = null; drawInk(); sendInk(); }
});
new ResizeObserver(sizeInk).observe($("preview"));
$("preview").addEventListener("loadedmetadata", sizeInk);
$("preview").addEventListener("resize", sizeInk);

// ---------- links ----------
function renderLinks() {
  const ul = $("linkList"); ul.innerHTML = "";
  if (!links.size) { const li = document.createElement("li"); li.innerHTML = "<em>None yet. Drop one below.</em>"; ul.append(li); return; }
  for (const l of links.values()) {
    const li = document.createElement("li");
    const sp = document.createElement("span"); sp.textContent = l.label; sp.title = l.href;
    const b = document.createElement("button"); b.className = "small danger"; b.textContent = "Remove";
    b.onclick = () => { links.delete(l.id); addSystem(`Link removed: ${l.label}`); renderLinks(); broadcast(linksMsg()); };
    li.append(sp, b); ul.append(li);
  }
}
function safeUrl(u) { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } }

// ---------- windows pushed onto students' screens ----------
function renderWins() {
  const map = $("winMap");
  for (const chip of map.querySelectorAll(".chip")) {
    const w = wins[chip.dataset.w];
    chip.style.left = w.x * (map.clientWidth - chip.offsetWidth) + "px";
    chip.style.top = w.y * (map.clientHeight - chip.offsetHeight) + "px";
    chip.classList.toggle("on", w.forced); chip.classList.toggle("locked", w.forced && w.locked);
  }
  document.querySelectorAll(".wintable input").forEach((i) => (i.checked = !!wins[i.dataset.w][i.dataset.f]));
}
let winTimer = 0;
function sendWins(now) { clearTimeout(winTimer); winTimer = setTimeout(() => broadcast({ type: "windows", wins }), now ? 0 : 120); }
document.querySelectorAll(".wintable input").forEach((i) => (i.onchange = () => {
  wins[i.dataset.w][i.dataset.f] = i.checked;
  if (i.dataset.f === "locked" && i.checked) wins[i.dataset.w].forced = true;
  renderWins(); sendWins(true);
}));
$("winMap").querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("pointerdown", (e) => {
    const map = $("winMap"), mr = map.getBoundingClientRect(), cr = chip.getBoundingClientRect();
    const dx = e.clientX - cr.left, dy = e.clientY - cr.top, w = wins[chip.dataset.w];
    chip.setPointerCapture(e.pointerId);
    w.forced = true;
    const mv = (ev) => {
      w.x = Math.min(1, Math.max(0, (ev.clientX - dx - mr.left) / (map.clientWidth - chip.offsetWidth)));
      w.y = Math.min(1, Math.max(0, (ev.clientY - dy - mr.top) / (map.clientHeight - chip.offsetHeight)));
      renderWins(); sendWins();
    };
    const up = () => { chip.removeEventListener("pointermove", mv); chip.removeEventListener("pointerup", up); renderWins(); sendWins(true); };
    chip.addEventListener("pointermove", mv); chip.addEventListener("pointerup", up);
    renderWins(); sendWins(true);
  });
});

// ---------- class timer ----------
function timerNow() {
  if (!timer) return 0;
  const passed = timer.running ? Date.now() - timer.at : 0;
  return timer.mode === "countdown" ? Math.max(0, timer.baseMs - passed) : timer.baseMs + passed;
}
function timerMsg() { return timer ? { type: "timer", mode: timer.mode, running: timer.running, ms: timerNow(), label: timer.label } : { type: "timer", mode: null }; }
function sendTimer() { broadcast(timerMsg()); renderTimer(); }
function startTimer(mode) {
  const label = $("tLabel").value.trim().slice(0, 30);
  if (mode === "countdown") {
    const min = parseFloat($("cdMin").value);
    if (!(min > 0)) { alert("Type how many minutes."); return; }
    timer = { mode, running: true, baseMs: Math.round(min * 60000), at: Date.now(), label };
    addSystem(`Countdown started: ${min} min${label ? " (" + label + ")" : ""}.`);
  } else {
    timer = { mode, running: true, baseMs: 0, at: Date.now(), label };
    addSystem(`Stopwatch started${label ? " (" + label + ")" : ""}.`);
  }
  sendTimer();
}
function pauseTimer() {
  if (!timer) return;
  if (timer.running) { timer.baseMs = timerNow(); timer.running = false; } else { timer.at = Date.now(); timer.running = true; }
  sendTimer();
}
const fmtMs = (ms) => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
let timerDoneSaid = false;
function renderTimer() {
  const el = $("tShow");
  $("tPause").disabled = $("tClear").disabled = !timer;
  $("tPause").textContent = timer && !timer.running ? "Resume" : "Pause";
  if (!timer) { el.textContent = ""; el.className = "tshow"; timerDoneSaid = false; return; }
  const ms = timerNow(), done = timer.mode === "countdown" && ms <= 0;
  el.textContent = (timer.running ? "" : "⏸ ") + (done ? "Time's up!" : fmtMs(ms));
  el.className = "tshow" + (done ? " done" : "");
  if (done && !timerDoneSaid) { timerDoneSaid = true; addSystem("Countdown finished."); ding(); }
}
setInterval(renderTimer, 250);

// ---------- chat ----------
function addSystem(text) { addLog("system", null, text); renderThread(); }
function renderRoster() {
  const ul = $("roster"); ul.innerHTML = "";
  for (const s of [...students.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const li = document.createElement("li");
    if (selected === s.id) li.classList.add("sel");
    const name = document.createElement("span"); name.className = "name"; name.textContent = s.name;
    const vid = document.createElement("span"); vid.className = "vid";
    vid.textContent = s.call && s.call.peerConnection && s.call.peerConnection.connectionState === "connected" ? "● connected" : "";
    const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = s.unread || "";
    const k = document.createElement("button"); k.className = "small danger"; k.textContent = "Remove";
    k.onclick = (e) => { e.stopPropagation(); kick(s); };
    li.append(name, vid, badge, k);
    li.onclick = () => { selected = s.id; s.unread = 0; renderRoster(); renderThread(); $("replyText").focus(); };
    ul.append(li);
  }
  $("count").textContent = `${students.size} of ${settings.maxStudents}`;
}
function renderThread() {
  const box = $("thread");
  const s = selected ? students.get(selected) : null;
  $("threadTitle").textContent = s ? `Private chat with ${s.name}` : "All messages (this session)";
  $("replyText").placeholder = s ? `Reply privately to ${s.name}…` : "Click a student to reply privately, or tick “Send to everyone”";
  const rows = log.filter((e) => e.room === roomCode && (!s || e.studentId === s.id || e.from === "teacher→all"));
  box.innerHTML = "";
  for (const e of rows.slice(-400)) {
    const d = document.createElement("div");
    d.className = "msg " + (e.from === "student" ? "student" : e.from === "system" ? "system" : "teacher");
    const t = new Date(e.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (e.from === "system") d.textContent = `${t} - ${e.text}`;
    else {
      const meta = document.createElement("div"); meta.className = "meta";
      meta.textContent = e.from === "student" ? `${e.studentName} · ${t}` : e.from === "teacher" ? `You → ${e.studentName} · ${t}` : `You → everyone · ${t}`;
      const body = document.createElement("div"); body.textContent = e.text;
      d.append(meta, body);
    }
    if (!s && e.from === "student") { d.style.cursor = "pointer"; d.onclick = () => { const st = students.get(e.studentId); if (st) { selected = st.id; st.unread = 0; renderRoster(); renderThread(); } }; }
    box.append(d);
  }
  box.scrollTop = box.scrollHeight;
}
function sendReply(ev) {
  ev.preventDefault();
  const text = $("replyText").value.trim().slice(0, MAX_LEN);
  if (!text) return;
  if ($("toAll").checked) { broadcast({ type: "chat", text, all: true }); addLog("teacher→all", null, text); }
  else {
    const s = selected ? students.get(selected) : null;
    if (!s) { alert("Click a student's name first, or tick “Send to everyone”."); return; }
    try { s.conn.send({ type: "chat", text }); } catch {}
    addLog("teacher", s, text);
  }
  $("replyText").value = ""; renderThread();
}
let audioCtx = null;
function ding() {
  try {
    audioCtx = audioCtx || new AudioContext();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 880; g.gain.value = 0.05; o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.12);
  } catch {}
}
function exportCsv() {
  const head = ["timestamp", "class_code", "from", "student_name", "student_id", "message"];
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [head.join(",")].concat(log.map((e) => [e.ts, e.room, e.from, e.studentName, e.studentId, e.text].map(esc).join(",")));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" }));
  a.download = `ClassCast-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- wire up ----------
$("shareBtn").onclick = shareTab;
$("approveBtn").onclick = approve;
$("screenBtn").onclick = () => setScreenOff(!screenOff);
$("stopBtn").onclick = stopShare;
$("cdStart").onclick = () => startTimer("countdown");
$("swStart").onclick = () => startTimer("stopwatch");
$("tPause").onclick = pauseTimer;
$("tClear").onclick = () => { timer = null; sendTimer(); };
$("lockRoom").onchange = (e) => { locked = e.target.checked; addSystem(locked ? "Room locked." : "Room unlocked."); };
$("newCode").onclick = () => { if (!students.size || confirm("This disconnects all students. Continue?")) { openRoom(); renderRoster(); renderThread(); } };
$("endClass").onclick = () => {
  if (!confirm("End class? Everyone is disconnected and this link stops working.")) return;
  if (stream) stopShare();
  addSystem(`Class ended. Code ${roomCode} expired.`);
  broadcast({ type: "kicked", ended: true });
  ended = true;
  setTimeout(() => {
    for (const s of [...students.values()]) closeStudent(s, false);
    if (peer) { peer.destroy(); peer = null; }
    $("roomCode").textContent = "ENDED"; $("joinLink").value = "Class ended. Reload this page to start a new class.";
    refreshStatus();
    ["shareBtn", "screenBtn", "stopBtn", "newCode", "endClass"].forEach((id) => ($(id).disabled = true));
  }, 400);
};
$("copyLink").onclick = () => { navigator.clipboard.writeText($("joinLink").value).then(() => { $("copyLink").textContent = "Copied"; setTimeout(() => ($("copyLink").textContent = "Copy"), 1500); }, () => $("joinLink").select()); };
$("showAll").onclick = () => { selected = null; renderRoster(); renderThread(); };
$("replyForm").onsubmit = sendReply;
$("exportLog").onclick = exportCsv;
$("clearLog").onclick = () => { if (confirm("Permanently delete the whole message log from this computer? Export it first if you need it.")) { log = []; store.set("classcast_log", []); $("logCount").textContent = "0 messages logged"; renderThread(); } };
$("dropForm").onsubmit = (e) => {
  e.preventDefault();
  let u = $("dropUrl").value.trim(); if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
  const href = safeUrl(u); if (!href) { alert("That doesn't look like a web address."); return; }
  const id = "D" + Date.now().toString(36);
  const label = $("dropLabel").value.trim() || href.replace(/^https?:\/\//, "");
  links.set(id, { id, href, label });
  addSystem(`Link dropped: ${label}`);
  $("dropUrl").value = ""; $("dropLabel").value = "";
  renderLinks(); broadcast(linksMsg());
};
$("saveSign").onclick = () => { settings.sign = { emoji: $("signEmoji").value, text: $("signText").value.trim().slice(0, 80) || "Be right back!" }; saveSettings(); broadcast(stateMsg()); addSystem("Sign updated."); };
$("maxStudents").onchange = (e) => { const n = Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 20)); e.target.value = n; settings.maxStudents = n; saveSettings(); renderRoster(); addSystem(`Maximum students set to ${n}.`); };
$("lanOnly").onchange = (e) => { settings.lanOnly = e.target.checked; saveSettings(); addSystem(`Same network only ${settings.lanOnly ? "on" : "off"}. Applies to the next class code.`); };
window.addEventListener("pagehide", () => { try { peer && peer.destroy(); } catch {} });
window.addEventListener("beforeunload", (e) => { if (students.size || stream) { e.preventDefault(); e.returnValue = ""; } });

if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { $("shareBtn").disabled = true; $("howto").textContent = "This browser can't share tabs. Open this page in Chrome on a computer."; }
loadState();
$("logCount").textContent = `${log.length} messages logged`;
openRoom(); renderRoster(); renderThread(); renderLinks(); renderWins(); applyVisibility();
