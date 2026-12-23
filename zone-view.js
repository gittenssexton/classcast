// ClassCast student page: Zones. When the teacher sends the class to a zone,
// it covers the shared screen. In a Wikipedia zone students read and click
// through articles inside ClassCast; links that leave the zone don't work.
// Students' current article is reported to the teacher's roster.
(function () {
  const Z = window.ccZoneCore;
  const stage = document.getElementById("stage");
  const css = document.createElement("style");
  css.textContent = `
  #zoneView { position: absolute; inset: 0; z-index: 3; display: none; flex-direction: column; background: #fbfaf7; }
  #zoneView.on { display: flex; }
  #zoneBar { flex-shrink: 0; display: flex; align-items: center; gap: 10px; padding: 8px 14px; background: #1f4e79; color: #fff; font-weight: 600; }
  #zoneBar .zName { opacity: .8; font-weight: 500; white-space: nowrap; }
  #zoneBar .zTitle { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #zoneBar button { padding: 4px 10px; background: rgba(255,255,255,.12); color: #fff; border: 1px solid rgba(255,255,255,.35); border-radius: 6px; }
  #zoneBar button:disabled { opacity: .4; }
  #zoneBody { flex: 1; overflow-y: auto; }
  #zoneMsg { padding: 30px; text-align: center; color: #59636e; }
  .zArticle { max-width: 860px; margin: 0 auto; padding: 18px 24px 80px; font: 17px/1.6 Georgia, "Times New Roman", serif; color: #202122; }
  .zArticle h1 { font: 700 32px/1.2 Georgia, serif; border-bottom: 1px solid #c8ccd1; padding-bottom: 6px; }
  .zArticle h2 { font: 600 24px/1.3 Georgia, serif; border-bottom: 1px solid #eaecf0; margin-top: 1.4em; }
  .zArticle h3 { font: 700 18px/1.3 system-ui, sans-serif; }
  .zArticle img { max-width: 100%; height: auto; }
  .zArticle figure, .zArticle .infobox, .zArticle .thumb { max-width: 100%; }
  .zArticle .infobox { float: right; clear: right; width: 300px; margin: 0 0 12px 16px; font: 13px/1.4 system-ui, sans-serif; border: 1px solid #c8ccd1; background: #f8f9fa; padding: 4px; }
  .zArticle figure[typeof], .zArticle figure { float: right; clear: right; margin: 4px 0 12px 16px; max-width: 280px; font: 13px/1.4 system-ui, sans-serif; color: #54595d; }
  .zArticle table { border-collapse: collapse; display: block; overflow-x: auto; max-width: 100%; font: 14px/1.4 system-ui, sans-serif; }
  .zArticle td, .zArticle th { border: 1px solid #eaecf0; padding: 3px 6px; vertical-align: top; }
  .zArticle a { color: #3366cc; text-decoration: none; cursor: pointer; }
  .zArticle a:hover { text-decoration: underline; }
  .zArticle a.zOff { color: #72777d; cursor: not-allowed; text-decoration: none; }
  .zArticle sup.reference, .zArticle .mw-ref { font-size: 11px; }
  .zArticle .reflist, .zArticle .references { font-size: 13px; }
  ::highlight(cc-yellow) { background-color: #fff176; }
  ::highlight(cc-green) { background-color: #b9f6ca; }
  ::highlight(cc-pink) { background-color: #f8bbd0; }
  ::highlight(cc-blue) { background-color: #bbdefb; }
  .zGo { max-width: 460px; margin: 12vh auto; background: #fff; border-radius: 16px; padding: 30px; text-align: center; box-shadow: 0 8px 30px rgba(0,0,0,.15); font: 16px/1.5 system-ui, sans-serif; }
  .zGo .big { font-size: 54px; } .zGo h2 { margin: 8px 0; }
  .zGo a.btn { display: inline-block; margin-top: 14px; padding: 12px 22px; background: #1f4e79; color: #fff; border-radius: 10px; font-weight: 700; text-decoration: none; }
  .zToast { position: absolute; left: 50%; bottom: 24px; transform: translateX(-50%); background: #1d2733; color: #fff; padding: 8px 14px; border-radius: 999px; font: 14px system-ui, sans-serif; opacity: 0; transition: opacity .2s; pointer-events: none; z-index: 5; }
  .zToast.on { opacity: .95; }`;
  document.head.append(css);

  const view = document.createElement("div");
  view.id = "zoneView";
  view.innerHTML = `<div id="zoneBar"><button id="zBack" title="Back">←</button><span class="zName"></span><span class="zTitle"></span></div><div id="zoneBody"></div><div class="zToast"></div>`;
  stage.append(view);
  const body = view.querySelector("#zoneBody"), back = view.querySelector("#zBack");
  const toast = (t) => { const e = view.querySelector(".zToast"); e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 2200); };

  let zone = null, title = "", history = [], loadSeq = 0;
  const tell = (t) => { try { if (typeof conn !== "undefined" && conn && conn.open) conn.send({ type: "where", title: t }); } catch {} };

  async function show(t, push) {
    t = Z.norm(t);
    if (!zone || zone.kind !== "wiki") return;
    if (!Z.allowed(zone, t)) { toast("That article isn't part of this zone."); return; }
    if (push && title) history.push(title);
    title = t;
    back.disabled = !history.length;
    view.querySelector(".zTitle").textContent = t;
    body.innerHTML = '<div id="zoneMsg">Loading…</div>';
    const seq = ++loadSeq;
    try {
      const art = await Z.fetchArticle(zone, t);
      if (seq !== loadSeq) return;
      Z.markLinks(zone, art);
      body.innerHTML = ""; body.append(art); body.scrollTop = 0;
      Z.applyHighlights(art, (zone.highlights || {})[t] || []);
      tell(t);
    } catch (e) {
      if (seq !== loadSeq) return;
      body.innerHTML = ""; const m = document.createElement("div"); m.id = "zoneMsg";
      m.textContent = "Couldn't load this page. " + (e && e.message ? e.message : "") + " Your school network may be blocking Wikipedia.";
      body.append(m);
    }
  }

  body.addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    e.preventDefault();
    if (a.dataset.zx) return toast("That link leaves the zone. Ask your teacher.");
    if (a.dataset.zt && Z.norm(a.dataset.zt) !== title) return show(a.dataset.zt, true);
    if (a.dataset.zf) { const el = body.querySelector("#" + CSS.escape(a.dataset.zf)); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  back.onclick = () => { if (history.length) { const t = history.pop(); show(t, false); } };

  function start(z, goto) {
    zone = Z.clean(z); if (!zone) return;
    history = []; title = "";
    view.querySelector(".zName").textContent = "📍 " + zone.name + " ·";
    view.classList.add("on");
    if (zone.kind === "link") {
      back.style.display = "none"; view.querySelector(".zTitle").textContent = "";
      body.innerHTML = "";
      const box = document.createElement("div"); box.className = "zGo";
      box.innerHTML = `<div class="big">🧭</div><h2></h2><p></p><a class="btn" target="_blank" rel="noopener noreferrer"></a>`;
      box.querySelector("h2").textContent = zone.name;
      box.querySelector("p").textContent = zone.note || "Your teacher wants you to open this. Come back to this tab when you're done.";
      const a = box.querySelector("a"); a.href = zone.url; a.textContent = "Open " + (zone.label || "it");
      a.onclick = () => tell("opened " + zone.label);
      body.append(box); tell("zone: " + zone.label);
      if (typeof sys === "function") sys(`Your teacher sent the class to ${zone.name}.`);
      return;
    }
    back.style.display = "";
    if (typeof sys === "function") sys(`Your teacher sent the class to a zone: ${zone.name}. You can explore inside it.`);
    show(goto || zone.start, false);
  }
  function end(quiet) {
    if (!zone) return;
    zone = null; history = []; title = ""; loadSeq++;
    view.classList.remove("on"); body.innerHTML = ""; Z.clearHighlights();
    if (!quiet && typeof sys === "function") sys("Your teacher brought the class back.");
    tell("");
  }

  window.ccZone = {
    onMsg(msg) {
      if (msg.type === "zone") start(msg.zone, msg.goto);
      else if (msg.type === "zoneEnd") end(false);
      else if (msg.type === "zoneGo" && zone) { show(msg.title, true); toast("Your teacher moved everyone here."); }
      else if (msg.type === "zoneHl" && zone && zone.kind === "wiki") {
        const t = Z.norm(msg.title), list = Array.isArray(msg.list) ? msg.list : [];
        const clean = Z.clean({ kind: "wiki", start: t, highlights: { [t]: list } });
        zone.highlights = zone.highlights || {}; zone.highlights[t] = clean.highlights[t] || [];
        const art = body.querySelector(".zArticle");
        if (art && t === title) Z.applyHighlights(art, zone.highlights[t]);
      }
    },
    end,
  };
})();
