/* Jarvis – nur lesendes Dashboard. Die Daten liegen verschlüsselt (AES-256-GCM) in daten.bin;
   der Schlüssel steht nur im persönlichen Link (#k=…) und im Speicher dieses Geräts. */
(() => {
  "use strict";
  const KEY_STORE = "jv_k";
  const VIEW_STORE = "jv_view";
  const KANAL_STORE = "jv_kanal";
  let kanalWahl = "youtube";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* privat */ } },
  };

  /* ---------------- Schlüssel ---------------- */
  function keyFromText(t) {
    const m = String(t || "").match(/(?:#|^)k=([A-Za-z0-9_-]{40,})/) || String(t || "").trim().match(/^([A-Za-z0-9_-]{40,})$/);
    return m ? m[1] : null;
  }
  function b64u(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  }
  function currentKey() {
    const fromHash = keyFromText(location.hash);
    if (fromHash) { store.set(KEY_STORE, fromHash); return fromHash; }
    return store.get(KEY_STORE);
  }

  async function decrypt(buf, keyText) {
    const u8 = new Uint8Array(buf);
    if (u8[0] !== 74 || u8[1] !== 86 || u8[2] !== 49) throw new Error("Unbekanntes Datenformat");
    const iv = u8.slice(3, 15), ct = u8.slice(15);
    const key = await crypto.subtle.importKey("raw", b64u(keyText), "AES-GCM", false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode("jarvis-v1") }, key, ct);
    const ds = new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(ds).text());
  }

  /* ---------------- Zeit ---------------- */
  const D = (s) => (s ? new Date(s) : null);
  const pad = (n) => String(n).padStart(2, "0");
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function dayDiff(d) {
    const a = new Date(d); a.setHours(0, 0, 0, 0);
    const b = new Date(); b.setHours(0, 0, 0, 0);
    return Math.round((a - b) / 864e5);
  }
  function when(s) {
    const d = D(s); if (!d || isNaN(d)) return "–";
    const k = dayDiff(d);
    const tag = k === 0 ? "heute" : k === -1 ? "gestern" : k === 1 ? "morgen" : `${WT[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
    return `${tag} ${hm(d)}`;
  }
  function ago(s) {
    const d = D(s); if (!d) return "–";
    const m = Math.round((Date.now() - d) / 6e4);
    if (m < 1) return "gerade eben";
    if (m < 60) return `vor ${m} min`;
    const h = Math.round(m / 60);
    if (h < 36) return `vor ${h} h`;
    return `vor ${Math.round(h / 24)} Tagen`;
  }
  const nf = (x, d = 0, sign = false) => x == null || isNaN(x) ? "–" :
    (sign && x > 0 ? "+" : "") + Number(x).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const cls = (x) => (x > 0 ? "pos" : x < 0 ? "neg" : "");

  /* ---------------- SVG-Defs (einmal) ---------------- */
  document.body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="faceGrad" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#16294A"/><stop offset="1" stop-color="#0B1426"/></radialGradient>
    <linearGradient id="arcGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2E8FD0"/><stop offset="1" stop-color="#5FE1FF"/></linearGradient>
    <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3FB7E3"/><stop offset="1" stop-color="#1D4F7A"/></linearGradient>
    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5FE1FF" stop-opacity=".28"/><stop offset="1" stop-color="#5FE1FF" stop-opacity="0"/></linearGradient>
    <linearGradient id="areaNeg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FF5C7A" stop-opacity=".25"/><stop offset="1" stop-color="#FF5C7A" stop-opacity="0"/></linearGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="glowS" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs></svg>`);

  /* ---------------- Tagesuhr ---------------- */
  function dial(d, state) {
    const C = 170, R = 150, RIN = 126;
    const ang = (date) => ((date.getHours() * 60 + date.getMinutes()) / 1440) * 2 * Math.PI - Math.PI / 2;
    const pt = (a, r) => [C + r * Math.cos(a), C + r * Math.sin(a)];
    const now = new Date();
    let ticks = "";
    for (let h = 0; h < 24; h++) {
      const a = (h / 24) * 2 * Math.PI - Math.PI / 2;
      const major = h % 6 === 0;
      const [x1, y1] = pt(a, R + 8), [x2, y2] = pt(a, R + (major ? 16 : 12));
      ticks += `<line class="hour${major ? " major" : ""}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
      if (major) { const [lx, ly] = pt(a, R + 27); ticks += `<text class="hl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${pad(h)}</text>`; }
    }
    // Bogen von Mitternacht bis jetzt
    const a0 = -Math.PI / 2, a1 = ang(now);
    const [sx, sy] = pt(a0, R), [ex, ey] = pt(a1, R);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const arc = `<path class="past" d="M${sx} ${sy} A${R} ${R} 0 ${large} 1 ${ex.toFixed(2)} ${ey.toFixed(2)}"/>`;
    // Läufe der letzten 24 h (außen) und geplante Läufe (innen)
    const start = new Date(); start.setHours(0, 0, 0, 0);
    let runs = "";
    for (const r of (d.agenten?.ring || [])) {
      const t = D(r.t); if (!t || t < start) continue;
      const [x, y] = pt(ang(t), R);
      runs += `<circle class="${r.ok ? "run-ok" : "run-bad"}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.ok ? 3.6 : 4.6}"><title>${esc(r.agent)} ${hm(t)}</title></circle>`;
    }
    const until = new Date(start.getTime() + 864e5);
    for (const a of (d.agenten?.claude || [])) {
      const t = D(a.naechst); if (!t || t > until) continue;
      const [x, y] = pt(ang(t), RIN);
      runs += `<circle class="plan" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6"><title>${esc(a.name)} ${hm(t)}</title></circle>`;
    }
    const [hx, hy] = pt(a1, RIN - 14), [hx2, hy2] = pt(a1, R + 4);
    return `<div class="hero">
      <svg class="dial" viewBox="-12 -12 364 364" role="img" aria-label="Tagesuhr: Agenten-Läufe heute">
        <circle class="face" cx="${C}" cy="${C}" r="${R - 6}"/>
        <circle class="track" cx="${C}" cy="${C}" r="${R}"/>
        <circle class="track" cx="${C}" cy="${C}" r="${RIN}" stroke-dasharray="2 6"/>
        ${ticks}${arc}
        <g class="runs">${runs}</g>
        <line class="hand" x1="${hx.toFixed(1)}" y1="${hy.toFixed(1)}" x2="${hx2.toFixed(1)}" y2="${hy2.toFixed(1)}"/>
        <circle class="hand-dot" cx="${hx2.toFixed(1)}" cy="${hy2.toFixed(1)}" r="4"/>
      </svg>
      <div class="hero-center">
        <div class="hero-time">${hm(now)}</div>
        <div class="hero-state ${state.cls}">${esc(state.text)}</div>
        <div class="hero-sub">${esc(state.sub)}</div>
      </div>
    </div>`;
  }

  /* ---------------- Diagramme ---------------- */
  function bars(items, { h = 150, unit = "" } = {}) {
    const W = 340, top = 18, bottom = 22, n = items.length || 1;
    const max = Math.max(1, ...items.map((i) => i.v));
    const bw = (W / n) * 0.62, gap = W / n;
    let s = `<line class="grid" x1="0" x2="${W}" y1="${h - bottom}" y2="${h - bottom}"/>`;
    items.forEach((it, i) => {
      const bh = ((h - top - bottom) * it.v) / max;
      const x = i * gap + (gap - bw) / 2, y = h - bottom - bh;
      s += `<rect class="bar${it.hi ? " today" : ""}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, bh).toFixed(1)}" rx="4"/>`;
      s += `<text class="val" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}">${nf(it.v)}${unit}</text>`;
      s += `<text class="ax" x="${(x + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle">${esc(it.l)}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">${s}</svg>`;
  }

  function pnl(items, { h = 160 } = {}) {
    const W = 340, top = 16, bottom = 20, n = items.length || 1;
    const max = Math.max(1, ...items.map((i) => Math.abs(i.v)));
    const mid = top + (h - top - bottom) / 2, half = (h - top - bottom) / 2;
    const gap = W / n, bw = gap * 0.6;
    let s = `<line class="zero" x1="0" x2="${W}" y1="${mid}" y2="${mid}"/>`;
    items.forEach((it, i) => {
      const bh = Math.max(1.5, (half * Math.abs(it.v)) / max);
      const x = i * gap + (gap - bw) / 2, y = it.v >= 0 ? mid - bh : mid;
      s += `<rect class="bar ${it.v >= 0 ? "p" : "n"}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3"><title>${esc(it.l)}: ${nf(it.v, 0, true)} €</title></rect>`;
      if (i === 0 || i === n - 1 || n <= 8) s += `<text class="ax" x="${(x + bw / 2).toFixed(1)}" y="${h - 5}" text-anchor="middle">${esc(it.l)}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">${s}</svg>`;
  }

  function line(points, { h = 170, unit = " €" } = {}) {
    if (points.length < 2) return `<p class="empty">Zu wenige Berichte für eine Kurve.</p>`;
    const W = 340, padL = 4, padR = 46, top = 14, bottom = 22;
    const vals = points.map((p) => p.v);
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    const span = hi - lo || 1;
    const X = (i) => padL + (i / (points.length - 1)) * (W - padL - padR);
    const Y = (v) => top + ((hi - v) / span) * (h - top - bottom);
    const last = vals[vals.length - 1], neg = last < 0 ? " neg" : "";
    const d = points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(" ");
    const area = `${d} L${X(points.length - 1).toFixed(1)} ${Y(0).toFixed(1)} L${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z`;
    let s = `<line class="zero" x1="${padL}" x2="${W - padR}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}"/>`;
    s += `<text class="ax" x="${W - padR + 6}" y="${(Y(0) + 3).toFixed(1)}">0</text>`;
    s += `<text class="ax" x="${W - padR + 6}" y="${(Y(hi) + 4).toFixed(1)}">${nf(hi)}</text>`;
    if (lo < 0) s += `<text class="ax" x="${W - padR + 6}" y="${(Y(lo) + 4).toFixed(1)}">${nf(lo)}</text>`;
    s += `<path class="area${neg}" d="${area}"/><path class="line${neg}" d="${d}"/>`;
    points.forEach((p, i) => {
      if (i === points.length - 1 || i === 0) s += `<circle class="pt${neg}" cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.4"/>`;
    });
    s += `<text class="ax" x="${padL}" y="${h - 5}">${esc(points[0].l)}</text>`;
    s += `<text class="ax" x="${(W - padR).toFixed(1)}" y="${h - 5}" text-anchor="end">${esc(points[points.length - 1].l)}</text>`;
    return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img">${s}</svg>`;
  }

  /* ---------------- Zustand berechnen ---------------- */
  function lage(d) {
    const ag = d.agenten || {}, tr = d.trading || {};
    const offen = [];
    const bot = tr.live || {};
    if (bot.ok === false) offen.push("Trading-Bot");
    if (ag.anmeldung_ok === false) offen.push("Claude-Anmeldung");
    if ((ag.fehler24 || []).length) offen.push(`${ag.fehler24.length} Agenten-Fehler`);
    const ungesehen = (d.alarme || []).filter((a) => !a.gesehen).length;
    if (ungesehen) offen.push(`${ungesehen} Alarm${ungesehen > 1 ? "e" : ""}`);
    const fuerDich = (d.wartet || []).filter((w) => w.art === "wartet auf Simon").length;
    const alt = (Date.now() - D(d.stand)) / 6e4;
    let text, c;
    if (offen.length) { text = offen.length === 1 ? `${offen[0]} prüfen` : `${offen.length} Dinge prüfen`; c = "neg"; }
    else if (fuerDich) { text = fuerDich === 1 ? "Eine Sache wartet auf dich" : `${fuerDich} Sachen warten auf dich`; c = "wrn"; }
    else { text = "Alles läuft"; c = "pos"; }
    const laeuft = (ag.claude || []).filter((a) => a.laeuft).map((a) => a.name);
    const naechst = (ag.claude || []).find((a) => a.naechst && D(a.naechst) > new Date());
    const sub = laeuft.length ? `${laeuft.join(", ")} arbeitet gerade` : naechst ? `Als Nächstes ${naechst.name} ${when(naechst.naechst).replace("heute ", "um ")}` : "";
    return { text, cls: c, sub, alt };
  }

  /* ---------------- Manager-Board (pflegt der Manager; Antippen klappt auf) ---------------- */
  const BRAUCHT = { freigabe: "Freigabe", entscheidung: "Entscheidung", zugang: "Zugang", geld: "Geld", handgriff: "Handgriff" };
  const boardAuf = new Set();   // offene Einträge überstehen das Neuzeichnen jede Minute
  function renderBoard(b) {
    if (!b || !b.offen) return "";
    let h = `<h2>Manager-Board <small>${b.offen.length ? `${b.offen.length} offen` : "nichts offen"}${b.geprueft ? " · geprüft " + when(b.geprueft) : ""}</small></h2>`;
    if (!b.offen.length) return h + `<div class="panel"><span class="muted">Der Manager kommt gerade überall allein weiter.</span></div>`;
    h += `<div class="panel flush board"><p class="note">Das würde der Manager verbessern, kann es aber nicht allein. Tippe für den nächsten Schritt.</p>`;
    h += b.offen.map((e) => `<details data-board="${esc(e.id)}"${boardAuf.has(e.id) ? " open" : ""}>
        <summary><span class="dot ${e.prio === "hoch" ? "bad" : e.prio === "mittel" ? "warn" : "idle"}"></span><span class="t">${esc(e.titel)}</span><span class="tag">${esc(BRAUCHT[e.braucht] || e.braucht)}</span></summary>
        <div class="d"><p>${esc(e.warum)}</p><p><b>Dein Schritt:</b> ${esc(e.schritt)}</p><p class="faint">Priorität ${esc(e.prio)} · seit ${new Date(e.seit).toLocaleDateString("de-DE")}</p></div>
      </details>`).join("");
    return h + `</div>`;
  }
  $("#v-lage").addEventListener("toggle", (ev) => {
    const id = ev.target.dataset?.board; if (!id || !ev.target.isConnected) return;
    if (ev.target.open) boardAuf.add(id); else boardAuf.delete(id);
  }, true);

  /* ---------------- Ansichten ---------------- */
  function renderLage(d, st) {
    const ag = d.agenten || {}, tr = d.trading || {}, k = d.kanaele || {}, e = d.ertrag || {}, tk = d.tokens || {};
    const bot = tr.live || {};
    const f24 = ag.fehler24 || [];
    const light = (ok, warn, title, sub) =>
      `<div class="light ${ok ? "" : warn ? "warn" : "bad"}"><span class="dot ${ok ? "ok" : warn ? "warn" : "bad"}"></span><b>${title}</b><span>${esc(sub)}</span></div>`;
    let h = dial(d, st);
    if (st.alt > 30) h += `<div class="banner">Die Daten sind ${Math.round(st.alt)} Minuten alt. Der Server meldet sich normalerweise alle 10 Minuten.</div>`;
    h += `<div class="lights">
      ${light(bot.ok !== false, false, "Trading-Bot", bot.ok === false ? "prüfen" : `${bot.terminals ?? "–"} Terminals`)}
      ${light(ag.anmeldung_ok !== false, false, "Claude", ag.anmeldung_ok === false ? "neu anmelden" : `OK ${ago(ag.letzter_ok)}`)}
      ${light(!f24.length, f24.length === 1, "Fehler 24 h", f24.length ? `${f24.length} gemeldet` : "keine")}
    </div>`;

    const alarme = (d.alarme || []);
    const warten = (d.wartet || []).filter((w) => w.art === "wartet auf Simon");
    h += `<h2>Braucht dich <small>${warten.length + alarme.length ? "" : "nichts offen"}</small></h2>`;
    if (warten.length + alarme.length) {
      h += `<div class="panel flush"><ul class="list">` +
        alarme.map((a) => `<li class="task"><span class="dot ${a.gesehen ? "warn" : "bad"}"></span><span class="t">${esc(a.titel)}</span><span class="r">${a.gesehen ? "gesehen" : "neu"}</span><span class="d">${esc(a.text)}</span></li>`).join("") +
        warten.map((w) => `<li class="task"><span class="dot warn"></span><span class="t">${esc(w.titel)}</span><span class="r"></span><span class="d">${esc(w.text)}</span></li>`).join("") +
        `</ul></div>`;
    } else {
      h += `<div class="panel"><span class="muted">Keine offenen Fragen und keine Alarme. Die Agenten arbeiten selbstständig.</span></div>`;
    }

    h += renderBoard(d.board);

    // Als Nächstes: Agenten + Veröffentlichungen gemischt
    const next = [];
    for (const a of ag.claude || []) if (a.naechst) next.push({ t: a.naechst, title: a.name, sub: "Claude-Agent", dot: "idle" });
    for (const p of k.plan || []) next.push({ t: p.termin, title: p.titel, sub: p.kanal === "youtube" ? "YouTube" : "TikTok", dot: "ok" });
    next.sort((a, b) => D(a.t) - D(b.t));
    h += `<h2>Als Nächstes</h2><div class="panel flush"><ul class="list compact">` +
      next.slice(0, 6).map((n) => `<li><span class="dot ${n.dot}"></span><span class="t">${esc(n.title)}</span><span class="r">${when(n.t)}</span><span class="d">${n.sub}</span></li>`).join("") +
      `</ul></div>`;

    // Ertrags-Agent + Token
    if (e.max_tage) {
      const pct = Math.max(0, Math.min(100, (e.rest_tage / e.max_tage) * 100));
      const m = e.rest_tage < 5 ? "bad" : e.rest_tage < 10 ? "warn" : "";
      h += `<h2>Ertrags-Agent <small>${esc(e.status || "")}</small></h2><div class="panel">
        <div class="row-sb"><span><span class="num" style="font-size:26px">${nf(e.rest_tage, 1)}</span> <span class="muted">Tage Laufzeit übrig</span></span><span class="faint">von ${nf(e.max_tage, 1)}</span></div>
        <div class="meter ${m}"><i style="width:${pct}%"></i></div>
        <p class="note">Einnahmen bisher ${nf(e.einnahmen_eur, 2)} € · durch Aufrufe +${nf(e.aufrufe_stunden)} h, durch Abos +${nf(e.abo_stunden)} h${e.simon_tage ? `, von dir +${nf(e.simon_tage)} Tage` : ""}. Ohne neue Gutschrift Ende am ${e.ende ? new Date(e.ende).toLocaleDateString("de-DE") : "–"}.</p>
        ${e.manager?.text ? `<p class="note">Manager ${when(e.manager.t)}: ${esc(e.manager.text)}</p>` : ""}
      </div>`;
    }
    if (tk.woche_pct != null) {
      const m = tk.prognose_pct > 100 ? "warn" : "";
      h += `<h2>Claude-Kontingent <small>${tk.modus ? "Modus " + esc(tk.modus) : ""}</small></h2><div class="panel">
        <div class="row-sb"><span><span class="num" style="font-size:26px">${nf(tk.woche_pct, 0)} %</span> <span class="muted">der Woche verbraucht</span></span><span class="faint">Reset ${when(tk.reset)}</span></div>
        <div class="meter ${m}"><i style="width:${Math.min(100, tk.woche_pct)}%"></i></div>
        <p class="note">Hochrechnung bis zum Reset: ${nf(tk.prognose_pct, 0)} %. Aktuelles 5-Stunden-Fenster: ${nf(tk.fenster5h_pct, 0)} %.</p>
      </div>`;
    }
    return h;
  }

  function agentDot(a) {
    if (a.laeuft) return "run";
    if (a.ergebnis === "FEHLER") return "bad";
    if (a.ergebnis === "OK") return "ok";
    return "idle";
  }
  const TAGE = { taeglich: "täglich", "mo-fr": "Mo–Fr", sa: "samstags", so: "sonntags", mi: "mittwochs" };

  function renderAgenten(d) {
    const ag = d.agenten || {};
    const cl = ag.claude || [];
    const ok = cl.filter((a) => a.ergebnis === "OK").length;
    let h = `<h2>Claude-Agenten <small>${ok} von ${cl.length} zuletzt erfolgreich</small></h2><div class="panel flush"><ul class="list">`;
    h += cl.map((a) => `<li>
        <span class="dot ${agentDot(a)}"></span>
        <span class="t">${esc(a.name)}</span>
        <span class="r">${a.laeuft ? "läuft gerade" : "nächster " + when(a.naechst)}</span>
        <span class="d">${a.letzt ? `${when(a.letzt)}: ${esc(a.text || (a.ergebnis === "OK" ? "ok" : ""))}` : "noch kein Lauf im Protokoll"} <span class="faint">· ${TAGE[a.tage] || esc(a.tage)}</span></span>
      </li>`).join("");
    h += `</ul></div>`;

    const wt = ag.windows || [];
    h += `<h2>Windows-Aufgaben <small>laufen ohne Claude</small></h2><div class="panel flush"><ul class="list compact">`;
    h += wt.map((w) => `<li><span class="dot ${w.status === "ok" ? "ok" : w.status === "laeuft" ? "run" : "bad"}"></span><span class="t">${esc(w.name)}</span><span class="r">${w.status === "fehlt" ? "fehlt" : when(w.letzt)}</span>${w.status === "fehler" ? `<span class="d">Letzter Lauf mit Code ${esc(w.code)}</span>` : ""}</li>`).join("");
    h += `</ul></div>`;

    const v = ag.verlauf || [];
    h += `<h2>Protokoll <small>neueste oben</small></h2><div class="panel flush"><ul class="list compact">`;
    h += v.map((e) => `<li><span class="dot ${e.ok ? "ok" : "bad"}"></span><span class="t">${esc(e.agent)}</span><span class="r">${when(e.t)}</span>${e.text ? `<span class="d">${esc(e.text)}</span>` : ""}</li>`).join("");
    h += `</ul></div>`;
    return h;
  }

  function renderKanaele(d) {
    const k = d.kanaele || {}, yt = k.kanal?.youtube || {}, tt = k.kanal?.tiktok || {}, v = k.vorrat || {};
    const st = (x) => x.status === "aktiv" ? `<span class="pos">aktiv</span>` : `<span class="wrn">${esc(x.status || "–")}</span>`;
    const puf = (x) => x.puffer ? `${x.puffer.geplant}/${x.puffer.bedarf} für morgen` : "–";
    let h = `<h2>NopeMyth</h2><div class="kpis four">
      <div class="kpi"><div class="v">${nf(yt.gesamt)}</div><div class="l">YouTube ${st(yt)}</div><div class="s">${puf(yt)}</div></div>
      <div class="kpi"><div class="v">${nf(tt.gesamt)}</div><div class="l">TikTok ${st(tt)}</div><div class="s">${puf(tt)}</div></div>
      <div class="kpi"><div class="v ${v.status === "ok" ? "" : "wrn"}">${nf(v.tage)}<span class="muted" style="font-size:15px"> Tage</span></div><div class="l">Videovorrat</div><div class="s">${nf(v.in_produktion)} in Produktion · Ziel ${nf(v.ziel)}</div></div>
      <div class="kpi"><div class="v">${nf(k.qa_frei)}</div><div class="l">QA freigegeben</div><div class="s">von ${nf(k.produziert)} produziert</div></div>
    </div>`;
    const pf = [yt, tt].filter((x) => x.puffer && !x.puffer.ok);
    if (pf.length) h += `<div class="banner">Für morgen ist noch nicht alles eingeplant: ${pf.map((x) => (x === yt ? "YouTube " : "TikTok ") + puf(x)).join(", ")}.</div>`;

    // Aufrufe: YouTube oder TikTok (Umschalter, Wahl bleibt gespeichert)
    const tk = kanalWahl === "tiktok";
    const verlauf = (tk ? k.tt_verlauf : k.verlauf) || [], vids = (tk ? k.tt_videos : k.videos) || [];
    const name = tk ? "TikTok" : "YouTube";
    const tage = [];
    for (let i = 6; i >= 0; i--) { const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - i); tage.push({ t, v: 0 }); }
    for (const p of verlauf) {
      const t = D(p.t); const x = new Date(t); x.setHours(0, 0, 0, 0);
      const slot = tage.find((s) => s.t.getTime() === x.getTime()); if (slot) slot.v += p.neu;
    }
    const seit = verlauf.length ? D(verlauf[0].t) : null;
    const kurz = !seit || Date.now() - seit < 6 * 864e5;
    const nachPub = tk && kurz;   // TikTok-Zählung noch jung: Aufrufe nach Veröffentlichungstag zeigen
    if (nachPub) {
      tage.forEach((s) => { s.v = 0; });
      for (const x of vids) {
        const p = D(x.pub); if (!p) continue; p.setHours(0, 0, 0, 0);
        const slot = tage.find((s) => s.t.getTime() === p.getTime()); if (slot) slot.v += x.views;
      }
    }
    const sum7 = tage.reduce((a, b) => a + b.v, 0);
    h += `<div class="row-sb" style="margin-top:26px"><div class="seg" role="tablist" aria-label="Plattform">
        <button type="button" data-kanal="youtube" class="${tk ? "" : "on"}">YouTube</button>
        <button type="button" data-kanal="tiktok" class="${tk ? "on" : ""}">TikTok</button>
      </div><span class="faint" style="font-size:12px">${nf(sum7)} ${nachPub ? "Aufrufe" : "neue Aufrufe"} in 7 Tagen</span></div>`;
    h += `<h2 style="margin-top:14px">${nachPub ? `${name}-Aufrufe nach Posting-Tag` : `${name}-Aufrufe pro Tag`}</h2><div class="panel">${bars(tage.map((s, i) => ({ v: s.v, l: i === 6 ? "heute" : WT[s.t.getDay()], hi: i === 6 })))}
      ${nachPub ? `<p class="note">Jeder Balken zeigt alle Aufrufe der TikToks, die an diesem Tag gepostet wurden. Ab ${seit ? "dem " + new Date(seit.getTime() + 6 * 864e5).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "nächster Woche"} zeigt das Diagramm wie bei YouTube die neuen Aufrufe pro Tag.</p>` : ""}</div>`;

    if (vids.length) {
      const max = Math.max(...vids.map((x) => x.views), 1);
      const summe = vids.reduce((a, x) => a + x.views, 0);
      h += `<h2>Neueste ${tk ? "TikToks" : "Shorts"} <small>${nf(summe)} Aufrufe gesamt · Aufrufe · Likes</small></h2><div class="panel flush"><ul class="list compact">` +
        vids.slice(0, 12).map((x) => `<li><span class="dot ${x.views >= 500 ? "ok" : "idle"}"></span><span class="t">${esc(x.titel)}</span><span class="r"><span class="num" style="color:var(--text)">${nf(x.views)}</span> · ${nf(x.likes)}</span><span class="d"><span class="meter" style="margin-top:6px;height:5px"><i style="width:${(x.views / max) * 100}%"></i></span>${when(x.pub)}${x.komm ? ` · ${nf(x.komm)} Kommentar${x.komm > 1 ? "e" : ""}` : ""}</span></li>`).join("") +
        `</ul></div>`;
    } else {
      h += `<div class="panel"><span class="muted">Noch keine ${name}-Zahlen. Sie kommen mit der nächsten stündlichen Messung.</span></div>`;
    }

    const plan = k.plan || [];
    h += `<h2>Eingeplant <small>${plan.length} Termine</small></h2><div class="panel flush"><ul class="list compact">` +
      (plan.length ? plan.map((p) => `<li><span class="dot idle"></span><span class="t">${esc(p.titel)}</span><span class="r">${when(p.termin)}</span><span class="d">${p.kanal === "youtube" ? "YouTube" : "TikTok über Buffer"}</span></li>`).join("")
        : `<li class="empty">Keine Termine eingeplant.</li>`) + `</ul></div>`;
    return h;
  }

  function renderTrading(d) {
    const t = d.trading || {}, bot = t.live || {};
    let h = `<h2>Demo-Konten <small>nur lesend · Bericht ${when(t.stand?.replace(" ", "T"))}</small></h2>`;
    h += `<div class="lights">
      <div class="light ${bot.ok === false ? "bad" : ""}"><span class="dot ${bot.ok === false ? "bad" : "ok"}"></span><b>Bot</b><span>${bot.bot >= 1 ? "läuft" : "läuft nicht"}</span></div>
      <div class="light"><span class="dot ${bot.terminals >= 2 ? "ok" : "bad"}"></span><b>Terminals</b><span>${nf(bot.terminals)} offen</span></div>
      <div class="light ${bot.handelszeit && bot.log_min > 15 ? "bad" : ""}"><span class="dot ${!bot.handelszeit ? "idle" : bot.log_min <= 15 ? "ok" : "bad"}"></span><b>Log</b><span>${bot.handelszeit ? (bot.log_min <= 15 ? "frisch" : `${bot.log_min} min still`) : "außerhalb der Handelszeit"}</span></div>
    </div>`;
    const kv = t.kurve || [];
    if (kv.length) {
      const last = kv[kv.length - 1];
      const tage = kv.filter((p) => p.heute !== 0).slice(-14);
      const sum14 = tage.reduce((a, p) => a + p.heute, 0);
      h += `<h2>Ergebnis <small>alle Demo-Konten, nach Kosten</small></h2><div class="panel">
        <div class="row-sb"><span><span class="big-r ${cls(last.summe)}" style="margin:0">${nf(last.summe, 0, true)} €</span><br><span class="muted" style="font-size:12.5px">seit Start der laufenden Tests</span></span><span class="muted" style="text-align:right">letzter Handelstag<br><span class="num ${cls(last.heute)}" style="font-size:17px">${nf(last.heute, 0, true)} €</span></span></div>
        <div style="margin-top:14px">${pnl(tage.map((p) => ({ v: p.heute, l: new Date(p.tag).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) })))}</div>
        <p class="note">Tagesergebnis der letzten ${tage.length} Berichte, zusammen <span class="${cls(sum14)}">${nf(sum14, 0, true)} €</span>.</p>
      </div>`;
    }
    for (const x of t.tests || []) {
      const g = x.gesamt || {}, hh = x.heute || {};
      h += `<div class="panel">
        <div class="test-head"><span><b class="num">${esc(x.id)}</b> <span class="muted">${esc(x.ea)} · ${esc(x.slot)}</span></span><span class="tag ${x.status === "LAEUFT" ? "arc" : ""}">${esc(x.status === "LAEUFT" ? "läuft" : (x.status || "").toLowerCase())}</span></div>
        <div class="muted" style="font-size:13px;margin-top:4px">${esc(x.name)}</div>
        <div class="row-sb"><span class="big-r ${cls(g.Rc)}">${nf(g.Rc, 1, true)} R</span><span class="muted">heute <span class="${cls(hh.Rc)}">${nf(hh.Rc, 1, true)} R</span> · ${nf(hh.n)} Trades</span></div>
        <div class="stats">
          <div><b>${nf(g.n)}</b><span>Trades</span></div>
          <div><b>${nf(g.wr)} %</b><span>Trefferquote</span></div>
          <div><b>${nf(g.pf, 2)}</b><span>Profitfaktor</span></div>
          <div><b class="${cls(g.dd_pct)}">${nf(g.dd_pct, 1)} %</b><span>Max. Rückgang</span></div>
        </div>
        ${x.notiz ? `<p class="note">${esc(x.notiz)}</p>` : ""}
      </div>`;
    }
    const eas = t.eas || [];
    if (eas.length) {
      h += `<h2>EA-Zustand</h2><div class="panel flush"><ul class="list compact">` +
        eas.map((e) => `<li><span class="dot ${e.gestoppt ? "bad" : e.pausiert || e.grund ? "warn" : "ok"}"></span><span class="t">${esc(e.ea)}</span><span class="r">${esc(e.slot)}</span>${e.grund ? `<span class="d">${esc(e.grund)}</span>` : ""}</li>`).join("") +
        `</ul></div>`;
    }
    if ((t.naechster_schritt || []).length) {
      h += `<h2>Nächster Schritt</h2><div class="panel flush"><ul class="list compact">` +
        t.naechster_schritt.map((s) => `<li><span class="dot idle"></span><span class="t" style="font-weight:500">${esc(s)}</span></li>`).join("") + `</ul></div>`;
    }
    const lab = t.labor || {};
    if ((lab.top || []).length) {
      h += `<h2>Signal-Labor <small>${lab.kandidaten?.length ? "Kandidaten: " + esc(lab.kandidaten.join(", ")) : "noch kein Kandidat"}</small></h2><div class="panel flush"><ul class="list compact">` +
        lab.top.map((x) => `<li><span class="dot ${x.ev > 0 ? "ok" : "idle"}"></span><span class="t">${esc(x.name)}</span><span class="r ${cls(x.ev)}">${nf(x.ev, 2, true)} R</span><span class="d">${nf(x.n)} Signale · ${esc(x.status)}</span></li>`).join("") + `</ul></div>`;
    }
    return h;
  }

  /* ---------------- Ziele (Plan zum Abhaken; Haken bleiben auf diesem Gerät) ---------------- */
  const HAKEN_STORE = "jv_haken";
  const haken = (() => { try { return JSON.parse(store.get(HAKEN_STORE) || "{}"); } catch { return {}; } })();
  const istErledigt = (planId, p) => (haken[planId + ":" + p.id] ?? p.erledigt);
  const geld = (lo, hi) => (lo == null ? "–" : lo === hi ? `${Math.round(lo).toLocaleString("de-DE")} $` : `${Math.round(lo).toLocaleString("de-DE")}–${Math.round(hi).toLocaleString("de-DE")} $`);

  function renderZiele(d) {
    const z = d.ziele || {};
    let h = `<h2>Große Ziele</h2><div class="panel flush"><ul class="list">`;
    h += (z.ziele || []).map((g, i) => `<li><span class="dot ok"></span><span class="t">${i + 1}. ${esc(g.titel)}</span><span class="r"></span><span class="d">${esc(g.text)}</span></li>`).join("") || `<li><span class="t muted">Keine Ziele im Vault gefunden.</span></li>`;
    h += `</ul></div>`;
    for (const pl of z.plaene || []) {
      const alle = pl.abschnitte.flatMap((a) => a.punkte);
      const pflicht = alle.filter((p) => !p.optional);
      const fertig = pflicht.filter((p) => istErledigt(pl.id, p)).length;
      const offen = pflicht.filter((p) => !istErledigt(pl.id, p) && p.lo != null);
      const lo = offen.reduce((s, p) => s + p.lo, 0), hi = offen.reduce((s, p) => s + p.hi, 0);
      const pct = pflicht.length ? Math.round((fertig / pflicht.length) * 100) : 0;
      h += `<h2>${esc(pl.titel)} <small>${fertig} von ${pflicht.length} erledigt</small></h2>
        <div class="panel"><div class="row-sb"><span class="muted">Fortschritt</span><span class="num">${pct} %</span></div>
        <div class="meter"><i style="width:${pct}%"></i></div>
        <div class="row-sb" style="margin-top:12px"><span class="muted">Noch offen (ohne Optionales)</span><span class="num">${geld(lo, hi)}</span></div>
        <p class="note">Tippe einen Punkt an, um ihn abzuhaken. Der Haken bleibt auf diesem Gerät; im Vault zusätzlich abhaken, damit die Agenten es wissen.</p></div>`;
      for (const a of pl.abschnitte) {
        h += `<h3 class="sub">${esc(a.titel)}</h3><div class="panel flush"><ul class="list check">`;
        h += a.punkte.map((p) => {
          const ok = istErledigt(pl.id, p);
          return `<li class="${ok ? "done" : ""}" data-plan="${esc(pl.id)}" data-id="${esc(p.id)}" data-vault="${p.erledigt ? 1 : 0}" role="checkbox" aria-checked="${ok}" tabindex="0">
            <span class="box">${ok ? "✓" : ""}</span><span class="t">${esc(p.titel)}</span><span class="r">${esc(p.kosten)}</span>
            <span class="d">${esc(p.warum)}</span></li>`;
        }).join("");
        h += `</ul></div>`;
      }
    }
    return h;
  }
  function umschalten(li) {
    const k = li.dataset.plan + ":" + li.dataset.id;
    const jetzt = li.getAttribute("aria-checked") !== "true";
    if (jetzt === (li.dataset.vault === "1")) delete haken[k]; else haken[k] = jetzt;
    store.set(HAKEN_STORE, JSON.stringify(haken));
    $("#v-ziele").innerHTML = renderZiele(data);
  }
  $("#v-ziele").addEventListener("click", (ev) => { const li = ev.target.closest("li[data-id]"); if (li) umschalten(li); });
  $("#v-ziele").addEventListener("keydown", (ev) => { const li = ev.target.closest("li[data-id]"); if (li && (ev.key === " " || ev.key === "Enter")) { ev.preventDefault(); umschalten(li); } });

  /* ---------------- Reiseführer (Orte + Events; Ort und Datum nach der Uhr dieses Geräts) ---------------- */
  const REISE_STORE = "jv_reise_lage";
  const LAGE_NAME = { drinnen: "drinnen", schatten: "Schatten", draussen: "draußen" };
  let reiseFilter = store.get(REISE_STORE) === "kuehl" ? "kuehl" : "alle";
  let reiseStadt = null;   // null = automatisch nach Etappe
  const tagStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const tagDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const link = (u) => (/^https:\/\//.test(u || "") ? esc(u) : "");

  function etappe(r) {
    const alle = [...(r.etappen || [])].sort((a, b) => a.von.localeCompare(b.von));
    const heute = tagStr(new Date());
    const i = Math.max(0, alle.findLastIndex ? alle.findLastIndex((e) => e.von <= heute) : alle.filter((e) => e.von <= heute).length - 1);
    return { jetzt: alle[i], danach: alle[i + 1] };
  }
  /* nächster Tag, an dem das Event stattfindet (Wochentage, Ausnahmen und Uhrzeit beachtet), sonst null */
  function naechsterTag(e) {
    const now = new Date(), heute = tagStr(now);
    const d = tagDate(e.von > heute ? e.von : heute);
    for (let i = 0; i < 400 && tagStr(d) <= e.bis; i++, d.setDate(d.getDate() + 1)) {
      const s = tagStr(d);
      if (e.wochentage?.length && !e.wochentage.includes(WT[d.getDay()])) continue;
      if (e.ausser?.includes(s)) continue;
      if (s === heute && e.ende && hm(now) > e.ende) continue;
      return s;
    }
    return null;
  }
  function tagName(s) {
    const d = tagDate(s), k = dayDiff(d);
    return k === 0 ? "heute" : k === 1 ? "morgen" : `${WT[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
  }
  function route(adresse) {   // Start ist immer der aktuelle Standort, Bus und Bahn voreingestellt
    const ziel = encodeURIComponent(adresse);
    return { google: `https://www.google.com/maps/dir/?api=1&destination=${ziel}&travelmode=transit`, apple: `https://maps.apple.com/?daddr=${ziel}&dirflg=r` };
  }
  function eintrag({ titel, lage, wann, text, adresse, quelle }) {
    const r = route(adresse), q = link(quelle);
    return `<div class="trip"><div class="row-sb"><span class="t">${esc(titel)}</span><span class="tag ${lage === "draussen" ? "" : "arc"}">${LAGE_NAME[lage] || esc(lage)}</span></div>
      <div class="when">${wann}</div><p class="d">${esc(text)}</p>
      <div class="acts"><a class="act go" href="${r.google}" target="_blank" rel="noopener">Navigation</a><a class="act" href="${r.apple}" target="_blank" rel="noopener">Apple Karten</a>${q ? `<a class="act" href="${q}" target="_blank" rel="noopener">Mehr</a>` : ""}</div></div>`;
  }

  function renderReise(d) {
    const r = d.reise || {};
    if (!r.staedte || !(r.etappen || []).length) return `<h2>Reiseführer</h2><div class="panel"><span class="muted">Noch keine Daten vom Server.</span></div>`;
    const { jetzt, danach } = etappe(r);
    const sid = r.staedte[reiseStadt] ? reiseStadt : jetzt.stadt;
    const stadt = r.staedte[sid] || { name: jetzt.ort, orte: [] };
    const hier = sid === jetzt.stadt;
    const passt = (x) => reiseFilter === "alle" || x.lage !== "draussen";

    let h = `<h2>Reiseführer <small>Stand ${when(r.stand)}</small></h2>`;
    if (Date.now() - D(r.stand) > 3 * 864e5) h += `<div class="banner">Der Reiseführer wurde seit ${ago(r.stand).replace("vor ", "")} nicht aktualisiert. Bitte Zeiten vorher prüfen.</div>`;
    h += `<div class="panel"><div class="row-sb"><span><span class="num" style="font-size:20px">${esc(hier ? jetzt.ort : stadt.name)}</span></span><span class="faint" style="font-size:12.5px">${hier ? "du bist hier" : ""}</span></div>
      ${stadt.anreise ? `<p class="note">${esc(stadt.anreise)}</p>` : ""}
      ${hier && danach ? `<p class="note">Ab ${tagName(danach.von)} wechselt der Reiseführer automatisch zu ${esc(danach.ort)}.</p>` : ""}
      ${hier && jetzt.adresse ? `<div class="acts"><a class="act go" href="${route(jetzt.adresse).google}" target="_blank" rel="noopener">Zurück zur Unterkunft</a></div>` : ""}</div>`;
    const staedte = Object.entries(r.staedte);
    h += `<div class="segs">`;
    h += `<div class="seg" role="group" aria-label="Filter"><button type="button" data-lage="alle" class="${reiseFilter === "alle" ? "on" : ""}">Alles</button><button type="button" data-lage="kuehl" class="${reiseFilter === "kuehl" ? "on" : ""}">Drinnen/Schatten</button></div>`;
    if (staedte.length > 1) h += `<div class="seg" role="group" aria-label="Stadt">${staedte.map(([k, s]) => `<button type="button" data-stadt="${esc(k)}" class="${k === sid ? "on" : ""}">${esc(s.name)}</button>`).join("")}</div>`;
    h += `</div>`;

    const ev = (r.events || []).filter((e) => e.stadt === sid && passt(e)).map((e) => ({ ...e, tag: naechsterTag(e) })).filter((e) => e.tag)
      .sort((a, b) => a.tag.localeCompare(b.tag) || a.bis.localeCompare(b.bis));
    const gruppe = (titel, liste) => liste.length ? `<h2>${titel} <small>${liste.length} ${liste.length === 1 ? "Event" : "Events"}</small></h2><div class="panel flush">` +
      liste.map((e) => {
        const mehr = e.wochentage?.length ? ` · immer ${e.wochentage.join(", ")}` : e.bis > e.tag ? ` · bis ${tagName(e.bis)}` : "";
        return eintrag({ titel: e.titel, lage: e.lage, wann: `${tagName(e.tag)}${e.zeit ? ", " + esc(e.zeit) : ""}${mehr} · ${esc(e.kosten)}`, text: `${e.text} Ort: ${e.ort}.`, adresse: e.adresse, quelle: e.quelle });
      }).join("") + `</div>` : "";
    const k = (e) => dayDiff(tagDate(e.tag));
    h += gruppe("Heute", ev.filter((e) => k(e) === 0)) + gruppe("Nächste 7 Tage", ev.filter((e) => k(e) > 0 && k(e) <= 7)) + gruppe("Später", ev.filter((e) => k(e) > 7));
    if (!ev.length) h += `<h2>Events</h2><div class="panel"><span class="muted">${reiseFilter === "alle" ? "Gerade keine Events eingetragen." : "Keine Events drinnen oder im Schatten. Tippe auf „Alles“ für den Rest."}</span></div>`;

    const rang = { drinnen: 0, schatten: 1, draussen: 2 };
    const orte = (stadt.orte || []).filter(passt).sort((a, b) => rang[a.lage] - rang[b.lage]);
    h += `<h2>Orte <small>${orte.length} Tipps</small></h2><div class="panel flush">` +
      (orte.map((o) => eintrag({ titel: o.name, lage: o.lage, wann: `${esc(o.kategorie)} · ${esc(o.kosten)}`, text: `${o.text} Zeiten: ${o.zeiten}.`, adresse: o.adresse, quelle: o.quelle })).join("") || `<p class="empty">Noch keine Orte eingetragen.</p>`) + `</div>`;
    return h;
  }
  $("#v-reise").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-lage],[data-stadt]"); if (!b || !data) return;
    if (b.dataset.lage) { reiseFilter = b.dataset.lage; store.set(REISE_STORE, reiseFilter); } else reiseStadt = b.dataset.stadt;
    $("#v-reise").innerHTML = renderReise(data);
  });

  /* ---------------- Steuerung ---------------- */
  let data = null, first = true;
  function render() {
    if (!data) return;
    const st = lage(data);
    $("#v-lage").innerHTML = renderLage(data, st);
    $("#v-agenten").innerHTML = renderAgenten(data);
    $("#v-kanaele").innerHTML = renderKanaele(data);
    $("#v-trading").innerHTML = renderTrading(data);
    $("#v-ziele").innerHTML = renderZiele(data);
    $("#v-reise").innerHTML = renderReise(data);
    const dot = $("#stamp-dot");
    dot.className = "dot " + (st.alt > 30 ? "warn" : st.cls === "neg" ? "bad" : "ok");
    $("#stamp-text").textContent = "Stand " + hm(D(data.stand));
    if (first) { document.body.classList.add("boot"); setTimeout(() => document.body.classList.remove("boot"), 2500); first = false; }
  }

  async function load() {
    const key = currentKey();
    if (!key) { $("#lock").hidden = false; return; }
    const btn = $("#refresh"); btn.classList.add("busy");
    try {
      const r = await fetch(`daten.bin?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) throw new Error(`Server antwortet mit ${r.status}`);
      data = await decrypt(await r.arrayBuffer(), key);
      $("#lock").hidden = true;
      render();
    } catch (e) {
      if (e && e.name === "OperationError") {
        try { localStorage.removeItem(KEY_STORE); } catch { /* */ }
        $("#lock").hidden = false;
        const er = $("#lock-err"); er.textContent = "Der Schlüssel passt nicht. Öffne den aktuellen Link aus dem Chat."; er.hidden = false;
      } else if (!data) {
        $("#v-lage").innerHTML = `<div class="banner bad" style="margin-top:16px">Keine Verbindung: ${esc(e.message)}. Tippe oben rechts zum erneuten Laden.</div>`;
      }
      $("#stamp-dot").className = "dot warn";
    } finally { btn.classList.remove("busy"); }
  }

  function show(v) {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.v === v));
    document.querySelectorAll(".view").forEach((s) => { s.hidden = s.id !== "v-" + v; });
    store.set(VIEW_STORE, v);
    window.scrollTo(0, 0);
  }
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.v)));
  $("#refresh").addEventListener("click", load);
  kanalWahl = store.get(KANAL_STORE) === "tiktok" ? "tiktok" : "youtube";
  $("#v-kanaele").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-kanal]"); if (!b || !data) return;
    kanalWahl = b.dataset.kanal; store.set(KANAL_STORE, kanalWahl);
    $("#v-kanaele").innerHTML = renderKanaele(data);
  });
  $("#lock-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const k = keyFromText($("#lock-input").value);
    if (!k) { const er = $("#lock-err"); er.textContent = "Darin steht kein Schlüssel. Kopiere den ganzen Link mit #k=…"; er.hidden = false; return; }
    store.set(KEY_STORE, k); $("#lock-err").hidden = true; load();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
  setInterval(() => { if (data && !document.hidden) render(); }, 60 * 1000);

  const saved = store.get(VIEW_STORE);
  if (saved && document.getElementById("v-" + saved)) show(saved);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  load();
})();
