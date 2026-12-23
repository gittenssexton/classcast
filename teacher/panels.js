// ClassCast teacher page: every control group is a floating panel you can drag,
// resize, hide and (in Chrome) pop out into a small window that stays on top of
// the tab you're sharing. Layout is remembered in this browser.
// "Float controls" (and starting to share) moves every control into one
// always-on-top window, so the teacher never has to come back to this tab.
(() => {
  const KEY = "classcast_teacher_layout_v1";
  const desk = $("desk");
  const header = document.querySelector("header");
  const panels = [...desk.querySelectorAll(".panel")];
  const byId = Object.fromEntries(panels.map((p) => [p.dataset.p, p]));
  const bar = $("panelBar");
  const canPop = "documentPictureInPicture" in window;
  let z = 10, layout = {};
  try { layout = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { layout = {}; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch {} };

  function sizeDesk() { desk.style.height = (innerHeight - header.offsetHeight) + "px"; }

  // Starting layout: sharing on the left, chat on the right, the rest tucked around them.
  function defaults() {
    const W = desk.clientWidth, H = desk.clientHeight, g = 12;
    const L = Math.max(420, Math.round(W * 0.48)), R = W - L - g * 3;
    const col = (x, y, w, h, show = true) => ({ x, y, w, h, show });
    const cw = Math.round(R * 0.62), sw = R - cw - g;
    return {
      share: col(g, g, L, Math.round(H * 0.68)),
      timer: col(g, g * 2 + Math.round(H * 0.68), Math.round(L * 0.58), H - Math.round(H * 0.68) - g * 3),
      wins: col(g * 2 + Math.round(L * 0.58), g * 2 + Math.round(H * 0.68), L - Math.round(L * 0.58) - g, H - Math.round(H * 0.68) - g * 3),
      chat: col(L + g * 2, g, cw, Math.round(H * 0.68)),
      students: col(L + g * 3 + cw, g, sw, Math.round(H * 0.68)),
      links: col(L + g * 2, g * 2 + Math.round(H * 0.68), R, H - Math.round(H * 0.68) - g * 3),
      settings: col(Math.round(W / 2 - 260), Math.round(H / 2 - 150), 520, 300, false),
      zones: col(Math.round(W / 2 - 330), g, 660, H - g * 2, false),
    };
  }

  function clamp(p) {
    const W = desk.clientWidth, H = desk.clientHeight, r = layout[p.dataset.p];
    r.w = Math.min(Math.max(240, r.w), W); r.h = Math.min(Math.max(120, r.h), H);
    r.x = Math.min(Math.max(0, r.x), W - Math.min(r.w, W)); r.y = Math.min(Math.max(0, r.y), H - 34);
  }
  function apply(p) {
    const r = layout[p.dataset.p];
    clamp(p);
    Object.assign(p.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
    p.classList.toggle("hidden", !r.show);
    const b = bar.querySelector(`[data-p="${p.dataset.p}"]`);
    if (b) { b.classList.toggle("on", !!r.show); b.classList.toggle("out", p.classList.contains("inTb")); }
  }
  function front(p) { p.style.zIndex = ++z; panels.forEach((q) => q.classList.toggle("front", q === p)); }
  function applyAll() { panels.forEach(apply); }

  function init(reset) {
    sizeDesk();
    const d = defaults();
    for (const p of panels) { const k = p.dataset.p; if (reset || !layout[k]) layout[k] = d[k]; }
    applyAll(); save();
  }

  // ----- drag by the title bar -----
  for (const p of panels) {
    const head = p.querySelector(".pHead");
    p.addEventListener("pointerdown", () => front(p), true);
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button") || p.classList.contains("inTb")) return;
      const r = layout[p.dataset.p], sx = e.clientX, sy = e.clientY, ox = r.x, oy = r.y;
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => { r.x = ox + ev.clientX - sx; r.y = oy + ev.clientY - sy; apply(p); };
      const up = () => { head.removeEventListener("pointermove", mv); head.removeEventListener("pointerup", up); save(); };
      head.addEventListener("pointermove", mv); head.addEventListener("pointerup", up);
    });
    // ----- resize from any edge or corner -----
    for (const d of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
      const h = document.createElement("div"); h.className = "rz " + d; p.append(h);
      h.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation(); front(p);
        const r = layout[p.dataset.p], o = { ...r }, sx = e.clientX, sy = e.clientY;
        h.setPointerCapture(e.pointerId);
        const mv = (ev) => {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          if (d.includes("e")) r.w = Math.max(240, o.w + dx);
          if (d.includes("s")) r.h = Math.max(120, o.h + dy);
          if (d.includes("w")) { r.w = Math.max(240, o.w - dx); r.x = o.x + o.w - r.w; }
          if (d.includes("n")) { r.h = Math.max(120, o.h - dy); r.y = o.y + o.h - r.h; }
          apply(p);
        };
        const up = () => { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); save(); };
        h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
      });
    }
    p.querySelector(".pMin").onclick = () => { layout[p.dataset.p].show = false; apply(p); save(); };
    const pop = p.querySelector(".pPop");
    if (pop && !canPop) pop.remove();
  }

  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "tidy") { init(true); return; }
    if (b.id === "floatBtn") return;
    const p = byId[b.dataset.p]; if (!p) return;
    const r = layout[p.dataset.p];
    if (p.classList.contains("inTb")) { openToolbar(p.dataset.p); return; }
    r.show = !r.show; apply(p); if (r.show) front(p); save();
  });

  // ----- floating toolbar: one always-on-top window (Chrome's Document Picture-in-Picture)
  // that carries every control, so the teacher can stay on the shared tab.
  let popWin = null, home = new Map(), tbSel = "chat", mirrors = [];
  const TB_PANELS = [["chat", "💬", "Chat"], ["links", "🔗", "Links"], ["timer", "⏱", "Timer"], ["students", "👥", "Students"], ["wins", "🪟", "Windows"], ["zones", "🧭", "Zones"], ["settings", "⚙️", "Settings"]];
  async function openToolbar(sel) {
    if (sel) tbSel = sel;
    if (popWin) { showTb(tbSel); popWin.focus(); return; }
    let w;
    try { w = await documentPictureInPicture.requestWindow({ width: 400, height: 560 }); }
    catch (e) { alert("Chrome didn't open the floating controls" + (e && e.message ? ": " + e.message : ".") + " You can still use the controls on this page."); return; }
    for (const s of document.styleSheets) {
      try { const st = w.document.createElement("style"); st.textContent = [...s.cssRules].map((c) => c.cssText).join("\n"); w.document.head.append(st); }
      catch { if (s.href) { const l = w.document.createElement("link"); l.rel = "stylesheet"; l.href = s.href; w.document.head.append(l); } }
    }
    w.document.title = "ClassCast controls";
    const d = w.document, body = d.body;
    body.className = "tb";
    body.innerHTML = `
      <div class="tbTop"><span class="tbCodeLbl">Code</span><span class="tbCode"></span><span class="tbStatus status"></span><span class="tbCount"></span>
        <button class="tbHome" title="Put the controls back on the ClassCast page">↩</button></div>
      <div class="tbLink"><input class="tbLinkIn" readonly title="Student link"><button class="tbCopy small">Copy link</button></div>
      <div class="tbClock" hidden><span class="tbTLbl"></span><span class="tbTime"></span>
        <button data-proxy="tPause" class="small"></button><button data-proxy="tClear" class="small danger"></button>
        <button class="tbTPop small" title="Open the timer in its own window">⧉</button></div>
      <div class="tbActs">
        <button data-proxy="shareBtn" class="primary"></button>
        <button data-proxy="approveBtn" class="go tbApprove"></button>
        <button data-proxy="screenBtn"></button>
        <button data-proxy="stopBtn" class="danger"></button>
      </div>
      <div class="tbPending"></div>
      <div class="tbTabs"></div>
      <div class="tbBody"></div>`;
    const tabs = body.querySelector(".tbTabs"), tbBody = body.querySelector(".tbBody");
    for (const [k, ic, name] of TB_PANELS) {
      const b = d.createElement("button"); b.dataset.k = k; b.innerHTML = `${ic}<span>${name}</span><i class="tbDot"></i>`; tabs.append(b);
      const p = byId[k];
      home.set(k, { parent: p.parentNode, next: p.nextSibling });
      p.classList.add("inTb"); tbBody.append(p);
    }
    tabs.onclick = (e) => { const b = e.target.closest("button"); if (b) showTb(b.dataset.k); };
    body.querySelector(".tbHome").onclick = closeToolbar;
    body.querySelector(".tbCopy").onclick = async () => {
      const inp = body.querySelector(".tbLinkIn"), b = body.querySelector(".tbCopy");
      try { await w.navigator.clipboard.writeText(inp.value); b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy link"), 1500); }
      catch { inp.focus(); inp.select(); b.textContent = "Press Ctrl+C"; setTimeout(() => (b.textContent = "Copy link"), 2500); }
    };
    body.querySelector(".tbTPop").onclick = openTimerWindow;
    // Buttons in the toolbar press the real buttons on the page, and copy their text and state.
    for (const b of body.querySelectorAll("[data-proxy]")) b.onclick = () => $(b.dataset.proxy).click();
    popWin = w; window.ccPopDoc = d;
    // Only write when something changed, so the observers below don't trigger each other forever.
    const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
    const sync = () => {
      if (!popWin) return;
      for (const b of body.querySelectorAll("[data-proxy]")) { const o = $(b.dataset.proxy); setText(b, o.textContent.trim()); if (b.disabled !== o.disabled) b.disabled = o.disabled; }
      const pend = $("previewStripes").classList.contains("on");
      const ap = body.querySelector(".tbApprove"); if (ap.hidden !== !pend) ap.hidden = !pend;
      setText(body.querySelector(".tbPending"), pend ? $("pendingTitle").textContent + " Students can't see it until you click Show to class." : "");
      setText(body.querySelector(".tbCode"), $("roomCode").textContent);
      const li = body.querySelector(".tbLinkIn"), lv = $("joinLink").value; if (li.value !== lv) li.value = lv;
      const st = $("status"), ts = body.querySelector(".tbStatus"), cls = "tbStatus " + st.className;
      if (ts.className !== cls) ts.className = cls; setText(ts, st.textContent);
      const c = d.getElementById("count"); setText(body.querySelector(".tbCount"), c ? "👥 " + c.textContent : "");
      const unread = [...d.querySelectorAll("#roster .badge")].reduce((n, x) => n + (parseInt(x.textContent, 10) || 0), 0);
      setText(tabs.querySelector('[data-k="chat"] .tbDot'), unread ? String(unread) : "");
    };
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "disabled"] });
    const mo2 = new MutationObserver(sync); mo2.observe(d.body, { subtree: true, childList: true, characterData: true });
    mirrors = [mo, mo2];
    w.addEventListener("pagehide", () => { if (popWin === w) closeToolbar(true); });
    // The timer strip stays visible whichever tab is open.
    const clk = setInterval(() => {
      if (!popWin) return clearInterval(clk);
      const t = clockText(), strip = body.querySelector(".tbClock");
      if (strip.hidden !== !t) strip.hidden = !t;
      if (t) { setText(body.querySelector(".tbTime"), t.time); setText(body.querySelector(".tbTLbl"), t.label); strip.classList.toggle("done", t.done); }
    }, 250);
    showTb(tbSel); sync(); applyAll();
  }
  function showTb(k) {
    if (!popWin) return;
    tbSel = k;
    for (const [key] of TB_PANELS) byId[key].classList.toggle("tbOn", key === k);
    popWin.document.querySelectorAll(".tbTabs button").forEach((b) => b.classList.toggle("sel", b.dataset.k === k));
    const t = $("thread"); if (k === "chat" && t) t.scrollTop = t.scrollHeight;
  }
  // ----- class timer in its own window -----
  // Reads the page's timer (teacher.js) so every copy shows the same time.
  function clockText() {
    if (typeof timer === "undefined" || !timer) return null;
    const ms = timerNow(), done = timer.mode === "countdown" && ms <= 0;
    const label = timer.label || (timer.mode === "countdown" ? "Countdown" : "Stopwatch");
    return { time: (timer.running || done ? "" : "⏸ ") + (done ? "Time's up!" : fmtMs(ms)), label, done };
  }
  let timerWin = null;
  function openTimerWindow() {
    if (timerWin && !timerWin.closed) { timerWin.focus(); return; }
    const w = window.open("", "classcast_timer", "popup,width=380,height=260");
    if (!w) { alert("Chrome blocked the timer window. Allow pop-ups for this page, then try again."); return; }
    timerWin = w;
    const d = w.document;
    d.title = "ClassCast timer";
    d.body.innerHTML = `<style>
      html,body{margin:0;height:100%;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#1d2733;color:#fff}
      body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center}
      #l{font-size:max(14px,5vw);opacity:.8} #t{font:700 max(40px,20vw)/1 ui-monospace,Menlo,monospace;color:#f2a93b}
      #t.done{color:#ff6b5b} #b{display:flex;gap:8px;margin-top:8px}
      button{font:inherit;font-size:14px;padding:6px 14px;border-radius:6px;border:1px solid #8fa0b3;background:#fff;color:#1d2733;cursor:pointer}
      button:disabled{opacity:.4;cursor:default} #e{font-size:14px;opacity:.7}</style>
      <div id="l"></div><div id="t"></div><div id="e">No timer running. Start one from ClassCast.</div>
      <div id="b"><button id="p"></button><button id="c">Clear</button></div>`;
    d.getElementById("p").onclick = () => $("tPause").click();
    d.getElementById("c").onclick = () => $("tClear").click();
    const tick = setInterval(() => {
      if (w.closed) { clearInterval(tick); if (timerWin === w) timerWin = null; return; }
      const t = clockText();
      d.getElementById("e").style.display = t ? "none" : "";
      d.getElementById("l").textContent = t ? t.label : "";
      d.getElementById("t").textContent = t ? t.time : "";
      d.getElementById("t").className = t && t.done ? "done" : "";
      const pb = $("tPause");
      d.getElementById("p").textContent = pb.textContent; d.getElementById("p").disabled = pb.disabled;
      d.getElementById("c").disabled = $("tClear").disabled;
    }, 250);
  }
  const tw = $("timerWinBtn"); if (tw) tw.onclick = openTimerWindow;

  function closeToolbar(fromClose) {
    if (!popWin) return;
    const w = popWin; popWin = null; window.ccPopDoc = null;
    mirrors.forEach((m) => m.disconnect()); mirrors = [];
    for (const [k] of TB_PANELS) {
      const p = byId[k], h = home.get(k);
      p.classList.remove("inTb", "tbOn");
      if (h && h.next && h.next.parentNode === h.parent) h.parent.insertBefore(p, h.next); else desk.append(p);
    }
    home.clear();
    if (!fromClose) try { w.close(); } catch {}
    applyAll();
    const t = $("thread"); if (t) t.scrollTop = t.scrollHeight;
  }
  if (canPop) {
    for (const p of panels) { const b = p.querySelector(".pPop"); if (b) b.onclick = () => openToolbar(p.dataset.p); }
    // Starting to share opens the floating controls too, so the teacher can stay on the shared tab.
    // Added after the page's own handler, so Chrome's tab picker is asked for first.
    $("shareBtn").addEventListener("click", () => { if (!popWin) openToolbar(tbSel); });
    const fb = $("floatBtn"); if (fb) fb.onclick = () => openToolbar(tbSel);
  } else {
    const fb = $("floatBtn"); if (fb) fb.remove();
  }

  addEventListener("resize", () => { sizeDesk(); applyAll(); });
  new ResizeObserver(() => { sizeDesk(); applyAll(); }).observe(header);
  init(false);
})();
