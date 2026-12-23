// ClassCast teacher page: Zones. A zone is a saved place to send the class:
// a Wikipedia zone (explore articles inside ClassCast, with your highlights)
// or a launch zone (a button that opens a site such as Schoology).
// Zones are saved in this browser and can be shared as a link or a file.
(function () {
  const Z = window.ccZoneCore;
  const KEY = "classcast_zones_v1";
  const BUILTIN = [
    { id: "b-wiki", builtin: true, name: "Wikipedia explorer", kind: "wiki", lang: "en", start: "Silk Road", scope: "any", list: [], highlights: {} },
    { id: "b-schoology", builtin: true, name: "Schoology", kind: "link", url: "https://learningsebrsd.schoology.com/home/course-dashboard", label: "Schoology",
      note: "Open Schoology to find today's assignment. Come back to this tab when you're done." },
  ];
  const el = (id) => $(id);   // finds elements on the page or in the floating controls window
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch { saved = []; }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const all = () => BUILTIN.concat(saved);
  let cur = JSON.parse(JSON.stringify(BUILTIN[0]));   // the zone being edited
  let active = null;                                  // the zone the class is in now
  let pvTitle = "", pvSeq = 0, hlColor = "yellow";

  // ---------- panel ----------
  function fillSelect() {
    const s = el("zSel"); s.innerHTML = "";
    for (const z of all()) { const o = document.createElement("option"); o.value = z.id; o.textContent = (z.kind === "wiki" ? "📖 " : "🧭 ") + z.name + (z.builtin ? "" : " ★"); s.append(o); }
    s.value = cur.id || "";
  }
  function showFields() {
    const wiki = cur.kind === "wiki";
    el("zWiki").hidden = !wiki; el("zLink").hidden = wiki;
    el("zName").value = cur.name;
    if (wiki) {
      el("zStart").value = cur.start; el("zScope").value = cur.scope;
      el("zList").value = (cur.list || []).join("\n"); el("zListRow").hidden = cur.scope !== "list";
    } else { el("zUrl").value = cur.url || ""; el("zNote").value = cur.note || ""; }
    el("zDel").disabled = !!cur.builtin;
    renderHlList();
    refreshActive();
  }
  function readFields() {
    cur.name = el("zName").value.trim().slice(0, 60) || cur.name;
    if (cur.kind === "wiki") {
      cur.start = Z.norm(el("zStart").value) || "Silk Road";
      cur.scope = el("zScope").value;
      cur.list = el("zList").value.split("\n").map(Z.norm).filter(Boolean).slice(0, 60);
      el("zListRow").hidden = cur.scope !== "list";
    } else {
      let u = el("zUrl").value.trim(); if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
      cur.url = u; cur.label = cur.name; cur.note = el("zNote").value.trim().slice(0, 200);
    }
  }
  function refreshActive() {
    const on = !!active;
    el("zState").textContent = on ? `Class is in: ${active.name}` : "Class is not in a zone.";
    el("zState").className = "zState" + (on ? " on" : "");
    el("zEnd").disabled = !on;
    el("zBring").disabled = !(on && active.kind === "wiki" && pvTitle && Z.allowed(active, pvTitle));
  }

  // ---------- preview (Wikipedia) ----------
  async function preview(t) {
    t = Z.norm(t); if (!t || cur.kind !== "wiki") { el("zPv").innerHTML = ""; return; }
    pvTitle = t; el("zPvTitle").textContent = t + (Z.allowed(cur, t) ? "" : " (outside this zone)");
    el("zPv").innerHTML = '<div class="zMsg">Loading…</div>';
    const seq = ++pvSeq;
    try {
      const art = await Z.fetchArticle(cur, t);
      if (seq !== pvSeq) return;
      Z.markLinks(cur, art);
      el("zPv").innerHTML = ""; el("zPv").append(art); el("zPv").scrollTop = 0;
      Z.applyHighlights(art, cur.highlights[t] || []);
    } catch (e) { if (seq === pvSeq) el("zPv").innerHTML = `<div class="zMsg"></div>`, (el("zPv").firstChild.textContent = "Couldn't load: " + (e.message || e)); }
    renderHlList(); refreshActive();
  }
  el("zPv")?.addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return; e.preventDefault();
    if (a.dataset.zt) preview(a.dataset.zt);
    else if (a.dataset.zf) { const t = el("zPv").querySelector("#" + CSS.escape(a.dataset.zf)); if (t) t.scrollIntoView({ block: "start" }); }
  });

  // ---------- highlights ----------
  function renderHlList() {
    const ul = el("zHls"); if (!ul) return; ul.innerHTML = "";
    const list = (cur.highlights || {})[pvTitle] || [];
    el("zHlCount").textContent = list.length ? `${list.length} on this article` : "Select words in the article, then pick a color.";
    list.forEach((h, i) => {
      const li = document.createElement("li");
      const sw = document.createElement("i"); sw.style.background = Z.COLORS[h.c] || "#fff176";
      const sp = document.createElement("span"); sp.textContent = h.t.length > 70 ? h.t.slice(0, 70) + "…" : h.t;
      const x = document.createElement("button"); x.className = "small danger"; x.textContent = "✕"; x.title = "Remove highlight";
      x.onclick = () => { list.splice(i, 1); afterHl(); };
      li.append(sw, sp, x); ul.append(li);
    });
  }
  function afterHl() {
    const art = el("zPv").querySelector(".zArticle");
    if (art) Z.applyHighlights(art, cur.highlights[pvTitle] || []);
    renderHlList(); autosave();
    if (active && active.id === cur.id) { active.highlights = cur.highlights; broadcast({ type: "zoneHl", title: pvTitle, list: cur.highlights[pvTitle] || [] }); }
  }
  function addHl(color) {
    hlColor = color;
    const art = el("zPv").querySelector(".zArticle"), sel = el("zPv").ownerDocument.getSelection();
    if (!art || !sel.rangeCount) { alert("Select some words in the article first."); return; }
    const h = Z.rangeToHl(art, sel.getRangeAt(0), color);
    if (!h) { alert("Select some words inside the article (up to a few sentences)."); return; }
    (cur.highlights[pvTitle] = cur.highlights[pvTitle] || []).push(h);
    sel.removeAllRanges(); afterHl();
  }
  document.querySelectorAll("#p_zones [data-hl]").forEach((b) => (b.onclick = () => addHl(b.dataset.hl)));

  // ---------- save / load / share ----------
  function autosave() { if (!cur.builtin) { const i = saved.findIndex((z) => z.id === cur.id); if (i >= 0) { saved[i] = JSON.parse(JSON.stringify(cur)); store(); } } }
  function saveAs() {
    readFields();
    const name = prompt("Name for this zone:", cur.builtin ? cur.name + " (my copy)" : cur.name);
    if (!name) return;
    const z = JSON.parse(JSON.stringify(cur)); z.id = "z" + Date.now().toString(36); z.builtin = false; z.name = name.slice(0, 60);
    saved.push(z); store(); cur = z; fillSelect(); showFields();
    addSystem(`Zone saved: ${z.name}`);
  }
  const shareable = (z) => { const c = Z.clean(z); return c; };
  const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
  async function shareLink() {
    readFields();
    const url = location.href.split("#")[0] + "#zone=" + b64(JSON.stringify(shareable(cur)));
    try { await navigator.clipboard.writeText(url); el("zShare").textContent = "Link copied"; } catch { prompt("Copy this link:", url); }
    setTimeout(() => (el("zShare").textContent = "🔗 Copy share link"), 1800);
  }
  function exportFile() {
    readFields();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ classcastZone: 1, zone: shareable(cur) }, null, 2)], { type: "application/json" }));
    a.download = (cur.name || "zone").replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-") + ".classcast-zone.json";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function importZone(obj, from) {
    const z = Z.clean(obj && obj.zone ? obj.zone : obj);
    if (!z) { alert("That isn't a ClassCast zone."); return; }
    if (!confirm(`Add the zone “${z.name}” ${from}?`)) return;
    z.id = "z" + Date.now().toString(36); z.builtin = false;
    saved.push(z); store(); cur = JSON.parse(JSON.stringify(z)); fillSelect(); showFields(); if (cur.kind === "wiki") preview(cur.start);
    addSystem(`Zone added: ${z.name}`);
  }

  // ---------- sending the class ----------
  function zoneMsg(goto) { return { type: "zone", zone: Z.clean(active), goto }; }
  function launch() {
    readFields();
    if (cur.kind === "link" && !/^https?:\/\//.test(cur.url || "")) { alert("Type the web address for this zone."); return; }
    if (cur.kind === "wiki" && !Z.allowed(cur, cur.start)) { alert("The starting article has to be inside the zone."); return; }
    active = JSON.parse(JSON.stringify(cur));
    broadcast(zoneMsg());
    addSystem(`Class sent to the zone: ${active.name}${active.kind === "wiki" ? ` (starting at “${active.start}”)` : ""}.`);
    refreshActive();
  }
  function endZone() {
    if (!active) return;
    broadcast({ type: "zoneEnd" }); addSystem(`Class brought back from ${active.name}.`);
    active = null; students.forEach((s) => (s.where = "")); renderRoster(); refreshActive();
  }
  function bringHere() {
    if (!active || !pvTitle) return;
    broadcast({ type: "zoneGo", title: pvTitle }); addSystem(`Everyone moved to “${pvTitle}”.`);
  }

  // ---------- wire up ----------
  el("zSel").onchange = () => {
    const z = all().find((x) => x.id === el("zSel").value); if (!z) return;
    cur = JSON.parse(JSON.stringify(z)); if (!cur.highlights) cur.highlights = {};
    showFields(); if (cur.kind === "wiki") preview(cur.start); else { el("zPv").innerHTML = ""; el("zPvTitle").textContent = ""; pvTitle = ""; }
  };
  ["zName", "zStart", "zList", "zUrl", "zNote"].forEach((id) => el(id).addEventListener("change", () => { readFields(); autosave(); if (id === "zStart") preview(cur.start); else if (cur.kind === "wiki") { const a = el("zPv").querySelector(".zArticle"); if (a) Z.markLinks(cur, a); } }));
  el("zScope").onchange = () => { readFields(); autosave(); const a = el("zPv").querySelector(".zArticle"); if (a) Z.markLinks(cur, a); el("zPvTitle").textContent = pvTitle + (Z.allowed(cur, pvTitle) ? "" : " (outside this zone)"); };
  el("zAddList").onclick = () => { if (!pvTitle) return; readFields(); if (!cur.list.includes(pvTitle) && pvTitle !== cur.start) cur.list.push(pvTitle); el("zList").value = cur.list.join("\n"); autosave(); const a = el("zPv").querySelector(".zArticle"); if (a) Z.markLinks(cur, a); };
  el("zGoStart").onclick = () => preview(el("zStart").value);
  el("zLaunch").onclick = launch;
  el("zEnd").onclick = endZone;
  el("zBring").onclick = bringHere;
  el("zSave").onclick = saveAs;
  el("zShare").onclick = shareLink;
  el("zExport").onclick = exportFile;
  el("zImport").onclick = () => el("zFile").click();
  el("zFile").onchange = async () => { const f = el("zFile").files[0]; el("zFile").value = ""; if (!f) return; try { importZone(JSON.parse(await f.text()), "from this file"); } catch { alert("That file isn't a ClassCast zone."); } };
  el("zDel").onclick = () => {
    if (cur.builtin || !confirm(`Delete the zone “${cur.name}” from this computer?`)) return;
    saved = saved.filter((z) => z.id !== cur.id); store(); cur = JSON.parse(JSON.stringify(BUILTIN[0])); fillSelect(); showFields(); preview(cur.start);
  };
  el("zNewWiki").onclick = () => { cur = { id: "", name: "New Wikipedia zone", kind: "wiki", lang: "en", start: "Silk Road", scope: "list", list: [], highlights: {} }; fillSelect(); showFields(); preview(cur.start); };
  el("zNewLink").onclick = () => { cur = { id: "", name: "New site", kind: "link", url: "", label: "", note: "" }; fillSelect(); showFields(); el("zPv").innerHTML = ""; pvTitle = ""; };

  // A zone shared as a link: #zone=...
  const m = location.hash.match(/zone=([\w-]+)/);
  if (m) { try { importZone(JSON.parse(unb64(m[1])), "from the link you opened"); } catch { alert("That zone link is damaged."); } history.replaceState(null, "", location.href.split("#")[0]); }

  window.ccZones = {
    onJoin(s) { if (active) { try { s.conn.send(zoneMsg()); } catch {} } },
  };
  fillSelect(); showFields(); preview(cur.start);
})();
