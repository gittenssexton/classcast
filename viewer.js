// ClassCast student viewer (v3). Watches the teacher's cast tab, shows the
// teacher's sign, highlights links the teacher allowed, shows the class clock
// and timers, and chats privately with the teacher in a floating window.

const PREFIX = "classcast-";
// STUN finds a direct route; the free PeerJS relay (TURN) is the fallback when the network blocks direct connections.
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }, { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"], username: "peerjs", credential: "peerjsp" }] };
const $ = (id) => document.getElementById(id);
let peer = null, conn = null, myName = "", lastSend = 0, ended = false;
let live = false, curtain = false, links = [], seenLinks = new Set();
let timer = null; // {mode:"countdown"|"stopwatch", running, baseMs, at(local ms), label}

const hash = location.hash.replace("#", "").toUpperCase();
if (hash) $("code").value = hash;
(hash ? $("name") : $("code")).focus();

$("joinForm").onsubmit = (e) => {
  e.preventDefault();
  const code = $("code").value.trim().toUpperCase();
  myName = $("name").value.trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) return showErr("The class code is 6 letters or numbers.");
  if (!myName) return showErr("Please type your name.");
  showErr("Connecting…");
  connect(code);
};
function showErr(t) { $("joinErr").textContent = t; }

function connect(code) {
  if (peer) { try { peer.destroy(); } catch {} }
  ended = false;
  peer = new Peer(undefined, { config: ICE, debug: 1 });
  peer.on("open", () => {
    conn = peer.connect(PREFIX + code, { reliable: true });
    const t = setTimeout(() => { if (!conn.open) showErr("Found your class, but couldn't connect to your teacher's computer. Make sure you're on the school network, then press Join again."); }, 12000);
    conn.on("open", () => { clearTimeout(t); conn.send({ type: "hello", name: myName }); });
    conn.on("data", onData);
    conn.on("error", (err) => { clearTimeout(t); console.warn("ClassCast connection error", err); showErr("Couldn't connect to your teacher's computer. Press Join to try again."); });
    conn.on("close", () => endSession("Your teacher ended the session or the connection dropped."));
  });
  peer.on("call", (call) => {
    call.answer(); // receive only
    call.on("stream", (s) => { $("video").srcObject = s; render(); });
    call.on("close", () => { $("video").srcObject = null; render(); });
  });
  peer.on("error", (err) => {
    if (err.type === "peer-unavailable") showErr("No class found with that code. Check with your teacher.");
    else showErr("Connection problem. Try again in a moment.");
  });
}

function onData(msg) {
  if (!msg || typeof msg !== "object") return;
  switch (msg.type) {
    case "welcome":
      $("join").style.display = "none"; $("app").style.display = "block";
      $("note").textContent = `Joined as ${myName}`;
      sys("Connected to your teacher."); placeDock(); break;
    case "locked": showErr("This class is locked. Ask your teacher to let you in."); break;
    case "full": showErr("This class is full. Ask your teacher if you should be in it."); break;
    case "offnet": showErr("You need to be on the school network to join this class."); break;
    case "kicked": endSession(msg.ended ? "Class has ended. This link no longer works." : "Your teacher removed you from the session."); break;
    case "state":
      live = !!msg.live; curtain = !!msg.curtain;
      if (msg.sign) { $("signEmoji").textContent = msg.sign.emoji || "🚧"; $("signText").textContent = msg.sign.text || ""; }
      render(); break;
    case "links": {
      links = Array.isArray(msg.links) ? msg.links : [];
      const fresh = links.filter((l) => !seenLinks.has(l.id));
      fresh.forEach((l) => seenLinks.add(l.id));
      // New links arrive as clickable messages in the chat (the window has no Links tab any more).
      for (const l of fresh) { const href = safe(l.href); if (href) addLink(l.label, href); }
      if (fresh.length) bump("dotChat", "chatPane", fresh.length);
      renderLinks(); break;
    }
    case "timer":
      timer = msg.mode ? { mode: msg.mode, running: !!msg.running, baseMs: Number(msg.ms) || 0, at: Date.now(), label: String(msg.label || "").slice(0, 30) } : null;
      tick(); break;
    case "windows": winState = msg.wins && typeof msg.wins === "object" ? msg.wins : {}; applyWindows(); break;
    case "ink": inkStrokes = Array.isArray(msg.strokes) ? msg.strokes.slice(0, 120) : []; drawInk(); break;
    case "snapshot": showSnapshot(msg); break;
    case "snapshotEnd": hideSnapshot(); break;
    case "chat": add(msg.all ? "Teacher (to everyone)" : "Teacher (to you)", msg.text, "t"); bump("dotChat", "chatPane", 1); break;
    default: if (window.ccZone) window.ccZone.onMsg(msg);   // zones (zone-view.js)
  }
}

function render() {
  const hasVideo = !!$("video").srcObject;
  $("sign").classList.toggle("on", curtain && !ended);
  $("video").style.visibility = curtain ? "hidden" : "visible";
  $("waiting").style.display = (!live || !hasVideo) && !curtain ? "" : "none";
  drawInk();
  if (!ended) $("waiting").textContent = !live ? "Waiting for your teacher to share…" : "Connecting to your teacher's screen…";
  renderLinks();
}

// ---------- clickable highlights over the video ----------
function videoBox() {
  const v = $("video"), st = $("stage");
  const W = st.clientWidth, H = st.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  const s = Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
function safe(href) { try { const u = new URL(href); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } }
function hotLink(href, label, r) {
  const a = document.createElement("a");
  a.className = "hot"; a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = label || "";
  Object.assign(a.style, { left: r.x * 100 + "%", top: r.y * 100 + "%", width: r.w * 100 + "%", height: r.h * 100 + "%" });
  return a;
}
function renderLinks() {
  const layer = $("linkLayer"); layer.innerHTML = "";
  const box = videoBox();
  if (box && !curtain) {
    Object.assign(layer.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
    for (const l of links) { const href = safe(l.href); if (href && l.rect) layer.append(hotLink(href, l.label, l.rect)); }
  }
  const good = links.filter((l) => safe(l.href));
  for (const cards of [$("cards"), $("cards2")]) {
    cards.innerHTML = "";
    if (!good.length) { cards.innerHTML = '<div class="empty">No links yet. Links your teacher shares will show up here.</div>'; continue; }
    for (const l of good) {
      const a = document.createElement("a"); a.href = safe(l.href); a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = l.label || "Open link";
      cards.append(a);
    }
  }
}
addEventListener("resize", () => { renderLinks(); keepDockOnScreen(); });
$("video").addEventListener("resize", renderLinks);
$("video").addEventListener("loadedmetadata", renderLinks);

// ---------- teacher's drawings, placed over the video picture ----------
let inkStrokes = [];
function drawInk() {
  const c = $("inkLayer"), st = $("stage"), d = devicePixelRatio || 1;
  const W = st.clientWidth, H = st.clientHeight;
  if (c.width !== Math.round(W * d) || c.height !== Math.round(H * d)) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
  const g = c.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
  const b = videoBox();
  if (!b || curtain || !inkStrokes.length) return;
  for (const s of inkStrokes) {
    if (!s || !Array.isArray(s.pts) || !s.pts.length) continue;
    const P = (p) => [b.x + (+p[0] || 0) * b.w, b.y + (+p[1] || 0) * b.h];
    const color = /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#e53935";
    g.save(); g.lineCap = g.lineJoin = "round";
    if (s.kind === "circle") {
      const a = P(s.pts[0]), e = P(s.pts[s.pts.length - 1]);
      g.strokeStyle = color; g.lineWidth = Math.max(2, b.w * 0.004);
      g.beginPath(); g.ellipse((a[0] + e[0]) / 2, (a[1] + e[1]) / 2, Math.abs(e[0] - a[0]) / 2 || 1, Math.abs(e[1] - a[1]) / 2 || 1, 0, 0, Math.PI * 2); g.stroke();
    } else {
      g.strokeStyle = s.kind === "hl" ? "#ffeb3b" : color;
      g.globalAlpha = s.kind === "hl" ? 0.38 : 1;
      g.lineWidth = s.kind === "hl" ? Math.max(8, b.w * 0.02) : Math.max(2, b.w * 0.004);
      if (s.kind === "hl") g.lineCap = "butt";
      g.beginPath(); s.pts.slice(0, 800).map(P).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
    }
    g.restore();
  }
}
addEventListener("resize", drawInk);
$("video").addEventListener("resize", drawInk);
$("video").addEventListener("loadedmetadata", drawInk);

// ---------- floating window ----------
const dock = $("dock");
function isOpen(pane) { return !dock.classList.contains("min") && $(pane).classList.contains("sel"); }
function bump(dotId, pane, n) {
  if (isOpen(pane)) return;
  const d = $(dotId); d.textContent = (parseInt(d.textContent, 10) || 0) + n;
  updateBubble();
}
function updateBubble() {
  const n = (parseInt($("dotChat").textContent, 10) || 0) + (parseInt($("dotLinks").textContent, 10) || 0);
  $("dotBubble").textContent = n || "";
}
function selectPane(id) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("sel", b.dataset.p === id));
  document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("sel", p.id === id));
  if (id === "chatPane") { $("dotChat").textContent = ""; $("text").focus(); $("msgs").scrollTop = $("msgs").scrollHeight; }
  if (id === "linksPane") $("dotLinks").textContent = "";
  updateBubble();
}
$("tabs").onclick = (e) => { const b = e.target.closest("button"); if (b) selectPane(b.dataset.p); };
$("minBtn").onclick = () => { dock.classList.add("min"); $("bubble").classList.add("on"); };
$("bubble").onclick = () => { dock.classList.remove("min"); $("bubble").classList.remove("on"); keepDockOnScreen(); selectPane(document.querySelector("#tabs .sel").dataset.p); };
function placeDock() {
  try {
    const p = JSON.parse(localStorage.getItem("classcast_dock") || "null");
    if (p && p.w >= 260 && p.h >= 200) { Object.assign(dock.style, { left: p.x + "px", top: p.y + "px", right: "auto", bottom: "auto", width: p.w + "px", height: p.h + "px" }); }
  } catch {}
  keepDockOnScreen();
}
function saveDock() {
  const r = dock.getBoundingClientRect();
  if ($("app").style.display !== "block" || r.width < 260 || r.height < 200) return;
  try { localStorage.setItem("classcast_dock", JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height })); } catch {}
}
function keepDockOnScreen() {
  const r = dock.getBoundingClientRect();
  if (!r.width) return;
  const x = Math.min(Math.max(0, r.left), innerWidth - Math.min(r.width, innerWidth));
  const y = Math.min(Math.max(0, r.top), innerHeight - 40);
  if (x !== r.left || y !== r.top) Object.assign(dock.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
}
$("dockHead").addEventListener("pointerdown", (e) => {
  if (e.target.closest("button") || dock.classList.contains("locked")) return;
  const r = dock.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  $("dockHead").setPointerCapture(e.pointerId);
  const mv = (ev) => {
    const x = Math.min(Math.max(0, ev.clientX - dx), innerWidth - 80), y = Math.min(Math.max(0, ev.clientY - dy), innerHeight - 40);
    Object.assign(dock.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
  };
  const up = () => { $("dockHead").removeEventListener("pointermove", mv); $("dockHead").removeEventListener("pointerup", up); saveDock(); };
  $("dockHead").addEventListener("pointermove", mv); $("dockHead").addEventListener("pointerup", up);
});
new ResizeObserver(() => { if (!dock.classList.contains("min")) saveDock(); }).observe(dock);

// ---------- windows the teacher pushes onto screens ----------
// The teacher can show a window on every screen at a set spot and lock it.
const WINS = { chat: dock, links: $("wLinks"), time: $("wTime") };
function placeAt(el, x, y) {
  const r = el.getBoundingClientRect();
  const L = Math.round(x * Math.max(0, innerWidth - r.width)), T = Math.round(y * Math.max(0, innerHeight - r.height));
  Object.assign(el.style, { left: L + "px", top: T + "px", right: "auto", bottom: "auto" });
}
let winState = {};
function applyWindows() {
  for (const [k, el] of Object.entries(WINS)) {
    const w = winState[k] || {};
    if (k === "chat") {
      if (w.forced) { dock.classList.remove("min"); $("bubble").classList.remove("on"); placeAt(dock, w.x, w.y); }
      dock.classList.toggle("locked", !!(w.forced && w.locked));
    } else {
      el.classList.toggle("on", !!w.forced);
      el.classList.toggle("locked", !!(w.forced && w.locked));
      if (w.forced) placeAt(el, w.x, w.y);
    }
  }
}
addEventListener("resize", applyWindows);
for (const k of ["links", "time"]) {
  const el = WINS[k], head = el.querySelector(".fwHead");
  el.querySelector(".x").onclick = () => el.classList.remove("on");
  head.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button") || el.classList.contains("locked")) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const mv = (ev) => Object.assign(el.style, { left: Math.min(Math.max(0, ev.clientX - dx), innerWidth - 80) + "px", top: Math.min(Math.max(0, ev.clientY - dy), innerHeight - 40) + "px" });
    const up = () => { head.removeEventListener("pointermove", mv); head.removeEventListener("pointerup", up); };
    head.addEventListener("pointermove", mv); head.addEventListener("pointerup", up);
  });
}

// ---------- clock and class timer ----------
const fmt = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0");
};
function tick() {
  const now = new Date();
  const hm = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("headClock").textContent = hm;
  $("bigClock").textContent = hm;
  $("bigDate").textContent = $("date2").textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  $("clock2").textContent = hm;
  const pill = $("timerPill");
  if (!timer || ended) { pill.className = ""; $("bigTimer").textContent = $("ttime2").textContent = ""; $("bigTimerLbl").textContent = $("tlbl2").textContent = ""; return; }
  const passed = timer.running ? Date.now() - timer.at : 0;
  const ms = timer.mode === "countdown" ? timer.baseMs - passed : timer.baseMs + passed;
  const done = timer.mode === "countdown" && ms <= 0;
  const lbl = timer.label || (timer.mode === "countdown" ? "TIMER" : "STOPWATCH");
  $("pillLbl").textContent = (timer.running || done ? "" : "⏸ ") + lbl.toUpperCase();
  $("pillTime").textContent = done ? "Time's up!" : fmt(ms);
  pill.className = "on" + (done ? " done" : timer.mode === "countdown" && ms <= 60000 ? " low" : "");
  $("bigTimerLbl").textContent = $("tlbl2").textContent = lbl;
  $("bigTimer").textContent = $("ttime2").textContent = done ? "Time's up!" : fmt(ms);
}
setInterval(tick, 250); tick();

// ---------- "let students scroll" ----------
let snapUrl = null;
function showSnapshot(msg) {
  const data = msg.img instanceof ArrayBuffer ? msg.img : (msg.img && msg.img.buffer) || msg.img;
  if (!data) return;
  if (snapUrl) URL.revokeObjectURL(snapUrl);
  snapUrl = URL.createObjectURL(new Blob([data], { type: "image/jpeg" }));
  $("snapImg").src = snapUrl;
  const layer = $("snapLinks"); layer.innerHTML = "";
  for (const l of msg.links || []) { const href = safe(l.href); if (href) layer.append(hotLink(href, l.label, l)); }
  $("scroller").scrollTop = 0;
  $("scroller").classList.add("on");
  sys("Your teacher let you scroll the page on your own.");
}
function hideSnapshot() {
  $("scroller").classList.remove("on");
  if (snapUrl) { URL.revokeObjectURL(snapUrl); snapUrl = null; }
  $("snapImg").removeAttribute("src"); $("snapLinks").innerHTML = "";
}

function endSession(text) {
  if (window.ccZone) window.ccZone.end(true);
  hideSnapshot();
  if (ended) return; ended = true;
  sys(text);
  $("video").srcObject = null; links = []; curtain = false; timer = null; winState = {}; applyWindows();
  $("waiting").textContent = text; $("waiting").style.display = "";
  $("text").disabled = true;
  render(); tick();
}

// ---------- chat ----------
$("chatForm").onsubmit = (e) => {
  e.preventDefault();
  const text = $("text").value.trim().slice(0, 500);
  if (!text || !conn || !conn.open) return;
  if (Date.now() - lastSend < 2000) { $("note").textContent = "Please wait a moment before sending again."; return; }
  lastSend = Date.now();
  conn.send({ type: "chat", text });
  add("You → Teacher", text, "me");
  $("text").value = "";
  $("note").textContent = `Joined as ${myName}`;
};
$("fs").onclick = () => { document.fullscreenElement ? document.exitFullscreen() : $("app").requestFullscreen(); };

function add(who, text, cls) {
  const d = document.createElement("div"); d.className = "msg " + cls;
  const m = document.createElement("div"); m.className = "meta";
  m.textContent = `${who} · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const b = document.createElement("div"); b.textContent = text;
  d.append(m, b); $("msgs").append(d); $("msgs").scrollTop = $("msgs").scrollHeight;
}
function addLink(label, href) {
  const d = document.createElement("div"); d.className = "msg t link";
  const m = document.createElement("div"); m.className = "meta"; m.textContent = `Link from your teacher · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "🔗 " + (label || href);
  d.append(m, a); $("msgs").append(d); $("msgs").scrollTop = $("msgs").scrollHeight;
}
function sys(text) { const d = document.createElement("div"); d.className = "msg sys"; d.textContent = text; $("msgs").append(d); $("msgs").scrollTop = $("msgs").scrollHeight; }

// ---------- resizable windows (drag any edge or corner) ----------
const SIZE_MIN = { dock: [260, 200], fw: [220, 120] };
function makeResizable(el, [minW, minH], onDone) {
  for (const d of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
    const h = document.createElement("div"); h.className = "rz " + d; el.append(h);
    h.addEventListener("pointerdown", (e) => {
      if (el.classList.contains("locked")) return;
      e.preventDefault(); e.stopPropagation();
      const r = el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
      h.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        let L = r.left, T = r.top, W = r.width, H = r.height;
        if (d.includes("e")) W = Math.min(Math.max(minW, r.width + dx), innerWidth - r.left);
        if (d.includes("s")) H = Math.min(Math.max(minH, r.height + dy), innerHeight - r.top);
        if (d.includes("w")) { W = Math.min(Math.max(minW, r.width - dx), r.right); L = r.right - W; }
        if (d.includes("n")) { H = Math.min(Math.max(minH, r.height - dy), r.bottom); T = r.bottom - H; }
        Object.assign(el.style, { left: L + "px", top: T + "px", width: W + "px", height: H + "px", right: "auto", bottom: "auto" });
        el.classList.add("sized");
      };
      const up = () => { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); if (onDone) onDone(); };
      h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
    });
  }
}
makeResizable(dock, SIZE_MIN.dock, () => { saveDock(); const m = $("msgs"); m.scrollTop = m.scrollHeight; });
makeResizable($("wLinks"), SIZE_MIN.fw);
makeResizable($("wTime"), SIZE_MIN.fw);
