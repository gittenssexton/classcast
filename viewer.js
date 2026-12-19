// ClassCast student viewer (v2). Watches the teacher's cast tab, shows the
// teacher's sign when the screen is off, highlights links the teacher has
// allowed, and chats privately with the teacher. Nothing is stored here.

const PREFIX = "classcast-";
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
const $ = (id) => document.getElementById(id);
let peer = null, conn = null, myName = "", lastSend = 0, ended = false;
let live = false, curtain = false, links = [];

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
    const timer = setTimeout(() => { if (!conn.open) showErr("Couldn't reach your teacher. Check the code and that you're on the school network."); }, 12000);
    conn.on("open", () => { clearTimeout(timer); conn.send({ type: "hello", name: myName }); });
    conn.on("data", onData);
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
      $("join").style.display = "none"; $("app").style.display = "grid";
      $("note").textContent = `Joined as ${myName}`;
      sys("Connected to your teacher."); $("text").focus(); break;
    case "locked": showErr("This class is locked. Ask your teacher to let you in."); break;
    case "full": showErr("This class is full. Ask your teacher if you should be in it."); break;
    case "offnet": showErr("You need to be on the school network to join this class."); break;
    case "kicked": endSession(msg.ended ? "Class has ended. This link no longer works." : "Your teacher removed you from the session."); break;
    case "state":
      live = !!msg.live; curtain = !!msg.curtain;
      if (msg.sign) { $("signEmoji").textContent = msg.sign.emoji || "🚧"; $("signText").textContent = msg.sign.text || ""; }
      render(); break;
    case "links": links = Array.isArray(msg.links) ? msg.links : []; renderLinks(); break;
    case "snapshot": showSnapshot(msg); break;
    case "snapshotEnd": hideSnapshot(); break;
    case "chat": add(msg.all ? "Teacher (to everyone)" : "Teacher (to you)", msg.text, "t"); break;
  }
}

function render() {
  const hasVideo = !!$("video").srcObject;
  $("sign").classList.toggle("on", curtain && !ended);
  $("sign").style.zIndex = 4;
  $("video").style.visibility = curtain ? "hidden" : "visible";
  $("waiting").style.display = (!live || !hasVideo) && !curtain ? "" : "none";
  if (!live) $("waiting").textContent = ended ? $("waiting").textContent : "Waiting for your teacher to share…";
  else if (!hasVideo) $("waiting").textContent = "Connecting to your teacher's screen…";
  renderLinks();
}

// Place clickable highlights exactly over the links in the video picture.
function videoBox() {
  const v = $("video"), st = $("stage");
  const W = st.clientWidth, H = st.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  const s = Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
function safe(href) { try { const u = new URL(href); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } }
function renderLinks() {
  const layer = $("linkLayer"); layer.innerHTML = "";
  const box = videoBox();
  if (box && !curtain) {
    Object.assign(layer.style, { left: box.x + "px", top: box.y + "px", width: box.w + "px", height: box.h + "px" });
    for (const l of links) {
      if (!l.rect) continue;
      const href = safe(l.href); if (!href) continue;
      const a = document.createElement("a");
      a.className = "hot"; a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = l.label || "";
      Object.assign(a.style, { left: (l.rect.x * 100) + "%", top: (l.rect.y * 100) + "%", width: (l.rect.w * 100) + "%", height: (l.rect.h * 100) + "%" });
      layer.append(a);
    }
  }
  const cards = $("cards"); cards.innerHTML = "";
  if (links.length) {
    const h = document.createElement("div"); h.className = "h"; h.textContent = "Links from your teacher:"; cards.append(h);
    for (const l of links) {
      const href = safe(l.href); if (!href) continue;
      const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = l.label || "Open link";
      cards.append(a);
    }
  }
}
addEventListener("resize", renderLinks);
$("video").addEventListener("resize", renderLinks);
$("video").addEventListener("loadedmetadata", renderLinks);

// "Let students scroll": a full-page picture each student scrolls on their own.
let snapUrl = null;
function showSnapshot(msg) {
  const data = msg.img instanceof ArrayBuffer ? msg.img : (msg.img && msg.img.buffer) || msg.img;
  if (!data) return;
  if (snapUrl) URL.revokeObjectURL(snapUrl);
  snapUrl = URL.createObjectURL(new Blob([data], { type: "image/jpeg" }));
  $("snapImg").src = snapUrl;
  const layer = $("snapLinks"); layer.innerHTML = "";
  for (const l of msg.links || []) {
    const href = safe(l.href); if (!href) continue;
    const a = document.createElement("a");
    a.className = "hot"; a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.title = l.label || "";
    Object.assign(a.style, { left: l.x * 100 + "%", top: l.y * 100 + "%", width: l.w * 100 + "%", height: l.h * 100 + "%" });
    layer.append(a);
  }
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
  hideSnapshot();
  if (ended) return; ended = true;
  sys(text);
  $("video").srcObject = null; links = []; curtain = false;
  $("waiting").textContent = text; $("waiting").style.display = "";
  $("text").disabled = true;
  render();
}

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
$("fs").onclick = () => { document.fullscreenElement ? document.exitFullscreen() : $("stage").requestFullscreen(); };

function add(who, text, cls) {
  const d = document.createElement("div"); d.className = "msg " + cls;
  const m = document.createElement("div"); m.className = "meta";
  m.textContent = `${who} · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const b = document.createElement("div"); b.textContent = text;
  d.append(m, b); $("msgs").append(d); $("msgs").scrollTop = $("msgs").scrollHeight;
}
function sys(text) { const d = document.createElement("div"); d.className = "msg sys"; d.textContent = text; $("msgs").append(d); }
