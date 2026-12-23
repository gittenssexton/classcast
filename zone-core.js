// ClassCast Zones: shared code for the teacher page and the student page.
// A Wikipedia zone shows articles inside ClassCast. Articles come from Wikipedia's
// public API and are cleaned before they're shown, so only article text, images
// and tables appear. Links inside the zone stay inside ClassCast; links out are blocked.
// Highlights are saved as the words themselves, so they land on the same text on
// every screen size.
(function () {
  const BAD_TAGS = "script,style,link,meta,iframe,object,embed,form,input,button,textarea,select,noscript,base,audio,video,source,track";
  const NON_ARTICLE = /^(File|Image|Media|Special|Help|Category|Template|Template talk|Talk|User|User talk|Wikipedia|Wikipedia talk|Portal|Draft|Module|MediaWiki|TimedText|Book):/i;
  const cache = new Map();

  const norm = (t) => {
    t = String(t || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
    return t ? t[0].toUpperCase() + t.slice(1) : "";
  };
  const lang = (z) => (z && typeof z.lang === "string" && /^[a-z]{2,3}(-[a-z]{2,8})?$/.test(z.lang) ? z.lang : "en");

  // Is this article inside the zone?
  function allowed(zone, title) {
    title = norm(title);
    if (!title || NON_ARTICLE.test(title)) return false;
    if (zone.scope === "one") return title === norm(zone.start);
    if (zone.scope === "list") return [zone.start, ...(zone.list || [])].map(norm).includes(title);
    return true; // "any": any Wikipedia article
  }

  function safeImg(u) {
    if (!u) return null;
    if (u.startsWith("//")) u = "https:" + u;
    try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)wikimedia\.org$|(^|\.)wikipedia\.org$/.test(x.hostname) ? x.href : null; } catch { return null; }
  }

  // Fetch one article and turn it into clean, safe HTML.
  async function fetchArticle(zone, title) {
    title = norm(title);
    const key = lang(zone) + ":" + title;
    if (cache.has(key)) return cache.get(key).cloneNode(true);
    const url = `https://${lang(zone)}.wikipedia.org/api/rest_v1/page/html/${encodeURIComponent(title.replace(/ /g, "_"))}?redirect=true`;
    const res = await fetch(url, { headers: { Accept: "text/html" } });
    if (!res.ok) throw new Error(res.status === 404 ? `There's no Wikipedia article called “${title}”.` : `Wikipedia didn't answer (${res.status}).`);
    // Clean the article inside the parsed copy first: nothing in it loads or runs until it's clean.
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const src = doc.createElement("article");
    for (const n of [...doc.body.childNodes]) src.append(n);
    src.querySelectorAll(BAD_TAGS).forEach((e) => e.remove());
    src.querySelectorAll(".mw-editsection, .navbox, .metadata, .mw-empty-elt, [role=navigation]").forEach((e) => e.remove());
    for (const el of src.querySelectorAll("*")) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n.startsWith("on") || n === "style" || n === "srcset" || n === "data-mw" || n === "about" || n === "typeof" || n === "resource" || n === "background" || n === "poster") el.removeAttribute(a.name);
      }
      if (el.tagName === "IMG") {
        const s = safeImg(el.getAttribute("src"));
        if (s) { el.setAttribute("src", s); el.setAttribute("loading", "lazy"); el.removeAttribute("width"); el.removeAttribute("height"); } else el.remove();
        continue;
      }
      if (el.tagName === "A") {
        const href = el.getAttribute("href") || "";
        el.removeAttribute("target");
        if (href.startsWith("./")) {
          const [p, frag] = href.slice(2).split("#");
          let t; try { t = norm(decodeURIComponent(p)); } catch { t = norm(p); }
          el.setAttribute("data-zt", t); if (frag) el.setAttribute("data-zf", frag);
        } else if (href.startsWith("#")) {
          el.setAttribute("data-zf", href.slice(1));
        } else {
          el.setAttribute("data-zx", "1"); el.setAttribute("title", "This link leaves the zone. Ask your teacher.");
        }
        el.setAttribute("href", "#");
      } else if (el.hasAttribute("href") || el.hasAttribute("src")) { el.removeAttribute("href"); el.removeAttribute("src"); }
    }
    const art = document.createElement("article");
    art.className = "zArticle";
    const h = document.createElement("h1"); h.textContent = title; art.append(h);
    for (const n of [...src.childNodes]) art.append(document.importNode(n, true));
    cache.set(key, art.cloneNode(true));
    return art;
  }

  // Mark links: inside the zone they work; outside they're greyed out.
  function markLinks(zone, art) {
    for (const a of art.querySelectorAll("a[data-zt], a[data-zx]")) {
      const ok = a.dataset.zt && allowed(zone, a.dataset.zt);
      a.classList.toggle("zOff", !ok);
      if (!ok && a.dataset.zt) a.title = "Not part of this zone";
    }
  }

  // ----- highlights: stored as {t: the words, n: which time they appear, c: color} -----
  function textNodes(root) {
    const out = [], w = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    return out;
  }
  function flat(root) {
    const nodes = textNodes(root); let s = ""; const starts = [];
    for (const n of nodes) { starts.push(s.length); s += n.data; }
    return { nodes, starts, s };
  }
  function locate(f, pos) {
    let i = 0; while (i + 1 < f.starts.length && f.starts[i + 1] <= pos) i++;
    return { node: f.nodes[i], off: pos - f.starts[i] };
  }
  function rangeToHl(root, range, color) {
    if (!range || range.collapsed || !root.contains(range.commonAncestorContainer)) return null;
    const f = flat(root);
    const at = (node, off) => {
      if (node.nodeType !== 3) { const r = root.ownerDocument.createRange(); r.selectNodeContents(root); r.setEnd(node, off); return r.toString().length; }
      const i = f.nodes.indexOf(node); return i < 0 ? -1 : f.starts[i] + off;
    };
    const a = at(range.startContainer, range.startOffset), b = at(range.endContainer, range.endOffset);
    if (a < 0 || b <= a) return null;
    const t = f.s.slice(a, b);
    if (!t.trim() || t.length > 600) return null;
    let n = 0, i = -1; while ((i = f.s.indexOf(t, i + 1)) !== -1 && i < a) n++;
    return { t, n, c: color };
  }
  const COLORS = { yellow: "#fff176", green: "#b9f6ca", pink: "#f8bbd0", blue: "#bbdefb" };
  function applyHighlights(root, list) {
    const W = root.ownerDocument.defaultView || window;   // the page, or the floating controls window
    if (!(W.CSS && W.CSS.highlights && W.Highlight)) return;
    const sets = {};
    for (const c of Object.keys(COLORS)) sets[c] = new W.Highlight();
    if (list && list.length) {
      const f = flat(root);
      for (const h of list) {
        if (!h || typeof h.t !== "string" || !h.t) continue;
        let i = -1; for (let k = 0; k <= (h.n | 0); k++) { i = f.s.indexOf(h.t, i + 1); if (i < 0) break; }
        if (i < 0) continue;
        const s = locate(f, i), e = locate(f, i + h.t.length);
        const r = root.ownerDocument.createRange();
        try { r.setStart(s.node, s.off); r.setEnd(e.node, e.off); } catch { continue; }
        (sets[h.c] || sets.yellow).add(r);
      }
    }
    for (const [c, hl] of Object.entries(sets)) W.CSS.highlights.set("cc-" + c, hl);
  }
  function clearHighlights() { if (window.CSS && CSS.highlights) for (const c of Object.keys(COLORS)) CSS.highlights.delete("cc-" + c); }

  // Clean a zone that arrived over the network or from a shared link.
  function clean(z) {
    if (!z || typeof z !== "object") return null;
    const s = (v, n) => String(v == null ? "" : v).slice(0, n);
    const out = { name: s(z.name, 60) || "Zone", kind: z.kind === "link" ? "link" : "wiki" };
    if (out.kind === "link") {
      try { const u = new URL(s(z.url, 500)); if (!/^https?:$/.test(u.protocol)) return null; out.url = u.href; } catch { return null; }
      out.label = s(z.label, 80) || out.name; out.note = s(z.note, 200);
    } else {
      out.lang = lang(z); out.start = norm(s(z.start, 200)) || "Main Page";
      out.scope = ["any", "one", "list"].includes(z.scope) ? z.scope : "any";
      out.list = Array.isArray(z.list) ? z.list.slice(0, 60).map((t) => norm(s(t, 200))).filter(Boolean) : [];
      out.highlights = {};
      if (z.highlights && typeof z.highlights === "object") {
        for (const [t, arr] of Object.entries(z.highlights).slice(0, 60)) {
          if (!Array.isArray(arr)) continue;
          out.highlights[norm(s(t, 200))] = arr.slice(0, 80).filter((h) => h && typeof h.t === "string").map((h) => ({ t: s(h.t, 600), n: Math.max(0, Math.min(500, h.n | 0)), c: COLORS[h.c] ? h.c : "yellow" }));
        }
      }
    }
    return out;
  }

  window.ccZoneCore = { norm, allowed, fetchArticle, markLinks, rangeToHl, applyHighlights, clearHighlights, clean, COLORS };
})();
