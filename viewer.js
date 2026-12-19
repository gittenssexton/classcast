// ClassCast student viewer. Receives the teacher's shared tab and chats
// privately with the teacher only. Nothing is stored on the student's device.

const PREFIX = "classcast-";
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
const $ = (id) => document.getElementById(id);
let peer = null, conn = null, myName = "", lastSend = 0, ended = false;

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
    const timer = setTimeout(() => { if (!conn.open) showErr("Couldn't reach your teacher. Check the code and try again."); }, 12000);
    conn.on("open", () => { clearTimeout(timer); conn.send({ type: "hello", name: myName }); });
    conn.on("data", onData);
    conn.on("close", () => endSession("Your teacher ended the session or the connection dropped."));
  });
  peer.on("call", (call) => {
    call.answer(); // receive only; students never send video
    call.on("stream", (s) => { $("video").srcObject = s; $("waiting").style.display = "none"; });
    call.on("close", () => { $("video").srcObject = null; $("waiting").style.display = ""; });
  });
  peer.on("error", (err) => {
    if (err.type === "peer-unavailable") showErr("No class found with that code. Check with your teacher.");
    else showErr("Connection problem. Try again in a moment.");
  });
}

function onData(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "welcome") {
    $("join").style.display = "none"; $("app").style.display = "grid";
    $("note").textContent = `Joined as ${myName}`;
    sys(msg.live ? "Connected. Your teacher is sharing." : "Connected. Waiting for your teacher to share.");
    $("text").focus();
  } else if (msg.type === "locked") {
    showErr("This class is locked. Ask your teacher to let you in.");
  } else if (msg.type === "kicked") {
    endSession(msg.ended ? "Class has ended. This link no longer works." : "Your teacher removed you from the session.");
  } else if (msg.type === "status") {
    if (!msg.live) { $("video").srcObject = null; $("waiting").textContent = "Your teacher stopped sharing."; $("waiting").style.display = ""; }
    else $("waiting").textContent = "Connecting to your teacher's screen…";
  } else if (msg.type === "chat") {
    add(msg.all ? "Teacher (to everyone)" : "Teacher (to you)", msg.text, "t");
  }
}

function endSession(text) {
  if (ended) return; ended = true;
  sys(text);
  $("video").srcObject = null;
  $("waiting").textContent = text; $("waiting").style.display = "";
  $("text").disabled = true;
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

$("fs").onclick = () => { const v = $("stage"); document.fullscreenElement ? document.exitFullscreen() : v.requestFullscreen(); };

function add(who, text, cls) {
  const d = document.createElement("div"); d.className = "msg " + cls;
  const m = document.createElement("div"); m.className = "meta";
  m.textContent = `${who} · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const b = document.createElement("div"); b.textContent = text;
  d.append(m, b); $("msgs").append(d); $("msgs").scrollTop = $("msgs").scrollHeight;
}
function sys(text) { const d = document.createElement("div"); d.className = "msg sys"; d.textContent = text; $("msgs").append(d); }
