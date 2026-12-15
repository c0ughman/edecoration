/* Runs inside the real cotizador page (see browser.mjs). Each check is one
   "PASS|FAIL name :: detail" line in <pre id="battery">. */
(async () => {
  const R = [], errs = [];
  addEventListener("error", e => errs.push(e.message));
  const ok = (name, cond, detail = "") => R.push([!!cond, name, String(detail)]);
  const $ = id => document.getElementById(id);
  const vis = id => { const el = $(id); return !!el && getComputedStyle(el).display !== "none" && !el.closest("[hidden]"); };
  const shown = el => el && getComputedStyle(el).display !== "none";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const money = n => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pm = s => parseFloat(String(s).replace(/[$,]/g, ""));
  const near = (a, b) => Math.abs(a - b) < 0.005;
  const pick = (drop, val) => { const o = document.querySelector(`#${drop} .cs-option[data-value="${CSS.escape(String(val))}"]`); if (!o) throw new Error(`no ${drop}=${val}`); o.click(); };
  const set = (id, v) => { const el = $(id); el.value = v; el.dispatchEvent(new Event("input")); };
  const size = (w, h) => { set("heightInp", String(h)); set("widthInp", String(w)); };
  const C = window.PRS_CATALOG;
  window.confirm = () => true;
  try { localStorage.clear(); } catch (e) {}

  try {
    // ---- families, field visibility, every fabric priced against the catalogue ----
    const fams = [...document.querySelectorAll("#familyDrop .cs-option")].map(b => b.dataset.value);
    ok("families listed", fams.length === 9, fams.join(" | "));
    let priced = 0, wrong = [];
    for (const fam of fams) {
      pick("familyDrop", fam);
      const isPT = fam === "Panel Track", isDrape = fam === "Cortinas de Tela";
      ok(`[${fam}] apertura visible only for curtains`, vis("waysField") === isDrape, vis("waysField"));
      ok(`[${fam}] panel track fields visible only for Panel Track`, vis("ptFields") === isPT, vis("ptFields"));
      const opts = [...document.querySelectorAll("#fabricDrop .cs-option")].map(b => b.dataset.value);
      if (isPT) continue;
      for (const v of opts) {
        const [ti, fi] = v.split(":").map(Number); const t = C[ti];
        let cell = null;
        for (let i = 0; i < t.heights_in.length && !cell; i++)
          for (let j = 0; j < t.widths_in.length; j++)
            if (t.prices[i][j] != null && !t.requirements[i][j] && !(t.price_checks && t.price_checks[i][j])) { cell = [t.widths_in[j], t.heights_in[i], t.prices[i][j]]; break; }
        pick("fabricDrop", v); size(cell[0], cell[1]);
        priced++;
        if ($("lpValue").textContent !== money(cell[2])) wrong.push(`${t.fabrics[fi]} ${cell}: ${$("lpValue").textContent}`);
      }
    }
    ok("every fabric option prices exactly its catalogue cell", wrong.length === 0 && priced === 162, `${priced} priced, wrong: ${wrong.slice(0,3).join("; ")}`);

    // ---- panel track: every fabric and every rail system ----
    pick("familyDrop", "Panel Track");
    const PT = C.find(t => t.type === "panel_track");
    let ptBad = [];
    PT.telas.forEach((tela, i) => {
      pick("fabricDrop", `pt:${i}`);
      PT.rails.forEach((r, ri) => {
        pick("ptSystemDrop", ri);
        const j = r.prices.findIndex(p => p != null);
        set("ptPanels", "2"); set("ptYards", "3.25"); size(r.widths_in[j], 96);
        const want = Math.round((r.prices[j] + Math.round(3.25 * tela.price_per_yard * 100) / 100) * 100) / 100;
        if ($("lpValue").textContent !== money(want)) ptBad.push(`${tela.name} ${ri}: ${$("lpValue").textContent} want ${money(want)}`);
      });
    });
    ok("panel track: 31 fabrics × 5 rail systems all price rail + yards", ptBad.length === 0, ptBad.slice(0, 3).join("; ") || "155 combinations");
    set("ptYards", "");
    ok("panel track: no yards keeps Agregar disabled", $("addBtn").disabled && $("lpValue").textContent === "—", $("lpMeta").textContent);
    pick("fabricDrop", "pt:" + PT.telas.findIndex(t => t.name === "Zakros")); pick("ptSystemDrop", "0");
    set("ptPanels", "2"); set("ptYards", "1.2"); size(50, 96);
    ok("panel track: too few yards to cover the panels is refused", $("addBtn").disabled && $("lpValue").textContent === "Revisar yardas", $("lpMeta").textContent);
    set("ptYards", "6");
    ok("panel track: the rail printed twice warns and quotes the higher", !$("addBtn").disabled && $("lpValue").textContent === "$91.90" && $("reqBadges").textContent.includes("dos precios"), $("reqBadges").textContent);

    // ---- a suspect price: the alert box, real clicks on its two choices ----
    pick("familyDrop", "Horizontales");
    const pw = C.findIndex(t => t.type === "fabric_matrix" && t.name.includes("Pure Wood"));
    pick("fabricDrop", `${pw}:0`); size(60, 84);
    ok("suspect price: alert visible and Agregar disabled", vis("priceAlert") && $("addBtn").disabled && vis("priceAlertWarn"), $("priceAlertWhy").textContent);
    $("priceChoiceNext").click();
    ok("suspect price: 'medida siguiente' quotes $365.48 and enables Agregar", $("lpValue").textContent === "$365.48" && !$("addBtn").disabled && !vis("priceAlertWarn") && $("priceChoiceNext").classList.contains("active"), $("lpValue").textContent);
    $("priceChoiceList").click();
    ok("suspect price: 'precio de la lista' quotes $565.74", $("lpValue").textContent === "$565.74" && !$("addBtn").disabled, $("lpValue").textContent);
    size(36, 36);
    ok("suspect price: the alert goes away on an ordinary cell", !vis("priceAlert") && !$("addBtn").disabled, $("lpValue").textContent);

    // ---- motor notice visibility (computed) ----
    const findCell = (pred, req) => { for (let ti = 0; ti < C.length; ti++) { const t = C[ti]; if (t.type !== "fabric_matrix" || !pred(t)) continue;
      for (let i = 0; i < t.heights_in.length; i++) for (let j = 0; j < t.widths_in.length; j++) if (t.requirements[i][j] === req) return { ti, w: t.widths_in[j], h: t.heights_in[i], p: t.prices[i][j], t }; } };
    const roller = findCell(t => t.category === "Roller Shades", "motorization");
    pick("familyDrop", "Roller Shades"); pick("fabricDrop", `${roller.ti}:0`); size(roller.w, roller.h);
    ok("roller motor cell: notice and picker visible", shown($("motorNotice")) && vis("motorField"), "");
    pick("motorDrop", "3");
    const M = C.find(t => t.type === "motor_options").items;
    ok("roller motor cell: motor priced in", $("lpValue").textContent === money(roller.p + M[3].price), $("lpValue").textContent);
    const hz = findCell(t => t.category === "Horizontales", "motorization");
    pick("familyDrop", "Horizontales"); pick("fabricDrop", `${hz.ti}:0`); size(hz.w, hz.h);
    ok("horizontales motor cell: notice visible, picker hidden, no motor charged",
       shown($("motorNotice")) && !vis("motorField") && $("lpValue").textContent === money(hz.p), $("motorWarn").textContent);

    // ---- complemento custom fields only for Personalizado ----
    pick("familyDrop", "Roller Shades"); size(60, 72);
    ok("custom description/price hidden for catalogue kinds", !vis("panoCustom"), getComputedStyle($("panoCustom")).display);
    pick("panoKindDrop", "personalizado");
    ok("custom description/price shown for Personalizado", vis("panoCustom") && vis("panoCustomTitle"), "");
    pick("panoKindDrop", "motor");

    // ---- curtain complementos and two-way ----
    pick("familyDrop", "Cortinas de Tela");
    const kinds = [...document.querySelectorAll("#panoKindDrop .cs-option")].map(b => b.dataset.value);
    ok("curtain complementos offered", kinds.join(",") === "riel_cortina,riel_motorizado,accesorio_cortina,control_cortina,personalizado", kinds.join(","));
    const flo = C.findIndex(t => t.name === "Cortinas de Tela - FLO / CIELO / BRISA / AURA (Onda o Ripplefold)");
    pick("fabricDrop", `${flo}:0`);
    document.querySelector('#waysSeg button[data-ways="2"]').click();
    size(128, 100);
    ok("2 vías: 2 × $71 = $142", $("lpValue").textContent === "$142.00", $("lpMeta").textContent);

  } catch (e) { errs.push("BATTERY: " + e.message); }

  try {
    $("newQuote").click(); await sleep(50);
    $("cfgTax").value = "7"; $("cfgTax").dispatchEvent(new Event("input"));
    const added = [];
    const add = () => { const v = $("lpValue").textContent; $("addBtn").click(); added.push(v); };
    // curtain 2 vías with a rail
    pick("familyDrop", "Cortinas de Tela");
    const flo = C.findIndex(t => t.name === "Cortinas de Tela - FLO / CIELO / BRISA / AURA (Onda o Ripplefold)");
    pick("fabricDrop", `${flo}:1`); document.querySelector('#waysSeg button[data-ways="2"]').click(); size(128, 100);
    pick("panoKindDrop", "riel_cortina"); pick("panoItemDrop", "1"); $("panoAddonAdd").click();
    add();
    // panel track
    pick("familyDrop", "Panel Track"); pick("fabricDrop", "pt:0"); pick("ptSystemDrop", "1"); set("ptYards", "6.25"); set("ptPanels", "3"); size(90, 96); add();
    // horizontales red cell
    const red = (() => { for (let ti = 0; ti < C.length; ti++) { const t = C[ti]; if (t.type !== "fabric_matrix") continue; for (let i = 0; i < t.heights_in.length; i++) for (let j = 0; j < t.widths_in.length; j++) if (t.requirements[i][j] === "exceeds_capacity") return { ti, w: t.widths_in[j], h: t.heights_in[i] }; } })();
    pick("familyDrop", "Horizontales"); pick("fabricDrop", `${red.ti}:0`); size(red.w, red.h); add();
    // roman with motor, qty 2, 10% line margin
    const rm = (() => { for (let ti = 0; ti < C.length; ti++) { const t = C[ti]; if (t.category !== "Roman Shades") continue; for (let i = 0; i < t.heights_in.length; i++) for (let j = 0; j < t.widths_in.length; j++) if (t.requirements[i][j] === "motorization") return { ti, w: t.widths_in[j], h: t.heights_in[i] }; } })();
    pick("familyDrop", "Roman Shades"); pick("fabricDrop", `${rm.ti}:0`); size(rm.w, rm.h); set("qtyInp", "2"); pick("motorDrop", "2"); set("lineMargin", "10"); add();
    set("qtyInp", "1");
    // extra item
    pick("extraKindDrop", "personalizado"); $("extraCustomTitle").value = "Flete"; $("extraCustomPrice").value = "40"; $("extraAddonAdd").click();

    const rows = [...$("qdItems").querySelectorAll("tr")];
    const totals = rows.map(r => pm(r.querySelector('td[data-label="Total"]')?.textContent));
    const sum = totals.reduce((a, b) => a + b, 0);
    const sub = pm($("qdSubtotal").textContent), tax = pm($("qdTax").textContent), tot = pm($("qdTotal").textContent);
    ok("quote: 4 paños + motor row + extra row", rows.length === 6, rows.length);
    ok("quote: subtotal = sum of row totals", near(sum, sub), `${sum.toFixed(2)} vs ${sub}`);
    ok("quote: ITBMS 7% and total", near(tax, sub * 0.07) && near(tot, sub * 1.07), `${sub} ${tax} ${tot}`);
    const html = $("qdItems").innerHTML;
    ok("quote: curtain line names both paños", html.includes("2 paños · tabla 64\"×108\"") && html.includes("Cielo (Onda o Ripplefold)"), "");
    ok("quote: panel track line shows exact yards, no PRS cost", html.includes("tela 6.25 yd") && !html.includes("yd ×"), "");
    ok("quote: exceeds-capacity tag is styled", (() => { const t = $("qdItems").querySelector(".tag.range"); return t && getComputedStyle(t).backgroundColor !== "rgba(0, 0, 0, 0)"; })(), "");
    const notes = $("qdNotes").textContent;
    ok("quote notes: capacity + motorization, no supplier wording", /exceden la capacidad/.test(notes) && /motorización/.test(notes) && !/sombread|rojo|amarill/i.test(notes), notes.slice(0, 160));

    // ---- text export ----
    let blob = null; const orig = URL.createObjectURL; URL.createObjectURL = b => { blob = b; return "blob:x"; };
    HTMLAnchorElement.prototype.click = function () {};
    $("exportTxt").click(); await sleep(50);
    const txt = blob ? await blob.text() : "";
    ok("text export: every line and the total", txt.includes("Cielo (Onda o Ripplefold)") && txt.includes("tela 6.25 yd") && txt.includes("Motorización") && txt.includes("Flete") && txt.includes("TOTAL:") && txt.includes($("qdTotal").textContent), txt.split("\n").length + " lines");

    // ---- PDF export through the real html2canvas + jsPDF ----
    if (window.html2canvas && window.jspdf) {
      let pages = 0; const J = window.jspdf.jsPDF;
      window.jspdf.jsPDF = function (...x) { const d = new J(...x); d.save = () => { pages = d.getNumberOfPages(); }; return d; };
      $("exportPdf").click();
      for (let k = 0; k < 100 && !pages; k++) await sleep(100);
      ok("PDF export renders", pages >= 1, `${pages} page(s) · toast "${$("toast").textContent}"`);
    } else ok("PDF export renders (CDN libraries unavailable offline — skipped)", true, "skipped");
    URL.createObjectURL = orig;

    // ---- draft saved, then Nueva cotización clears ----
    await sleep(400);
    let d = null; try { d = JSON.parse(localStorage.getItem("edecoration.cotizador.draft.v1")); } catch (e) {}
    ok("draft saved with all 4 lines and the extra", d && d.lines.length === 4 && d.extras.length === 1, d ? d.lines.length : "no storage");
    $("newQuote").click(); await sleep(50);
    ok("Nueva cotización clears the quote", $("qdItems").querySelectorAll("tr.qd-empty").length === 1 && $("qdSubtotal").textContent === "$0.00", $("qdSubtotal").textContent);
  } catch (e) { errs.push("BATTERY2: " + e.message); }

  // ================= varios paños, with real events =================
  try {
    const V = window.CotizadorVarios, API = window.CotizadorAPI;
    const canon = v => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.keys(x).sort().map(kk => [kk, x[kk]])) : x);
    const row = i => document.querySelectorAll("#mRows .m-row")[i];
    const type = (i, w, h) => {
      for (const [cls, v] of [[".m-w", w], [".m-h", h]]) {
        const el = row(i).querySelector(cls); el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };
    const price = i => row(i).querySelector(".m-price").textContent;
    const tagsOf = i => (row(i).querySelector(".m-tags") || {}).textContent || "";
    const S = () => V.state();
    // the engine, asked directly with the row's own options
    const specOf = r => ({ fab: r.o.fab || S().fab, w: +r.w, h: +r.h, qty: r.qty, mount: r.o.mount, install: r.o.install,
      ways: r.o.ways, motor: r.o.motor, margin: +r.o.margin || 0, marginMode: r.o.marginMode, pc: r.pc, pcKey: r.pcKey, addons: r.o.addons });
    const sameAsEngine = i => { const r = S().rows[i], e = V.evalRow(r), w = API.priceSpec(specOf(r));
      return e && e.line && w.line && canon(e.line) === canon(w.line) && near(e.total, w.total); };
    const opts = i => { row(i).querySelector(".m-opt").click(); };
    const WELL = C.findIndex(t => t.name.includes("Wellington"));
    // on screen: laid out, so hidden by a parent counts as hidden
    const vis = id => { const el = $(id); return !!el && el.checkVisibility({ contentVisibilityAuto: true }); };

    $("newQuote").click(); await sleep(30);
    ok("varios: «Un paño» is the tab open at the start", !vis("multi") && vis("widthInp") && vis("addBtn"), "");
    document.querySelector('#modeTabs [data-mode="many"]').click(); await sleep(20);
    ok("varios: the tab hides the single form and shows the list", vis("multi") && !vis("widthInp") && !vis("addBtn") && !vis("lpValue"),
       `${document.querySelectorAll("#mRows .m-row").length} rows`);
    ok("varios: three empty sizes to start, nothing priced", document.querySelectorAll("#mRows .m-row").length === 3 && $("mAddAll").disabled && $("mTotal").textContent === "—", "");
    ok("varios: nothing about Excel on screen", !/excel/i.test($("multi").textContent), "");

    // ---- product: chosen from lists, never typed ----
    const mf = [...document.querySelectorAll("#mFamDrop .cs-option")].map(b => b.dataset.value);
    ok("varios: every family but Panel Track", mf.length === 8 && !mf.includes("Panel Track"), mf.join(" | "));
    pick("mFamDrop", "Roller Shades"); pick("mFabDrop", `${WELL}:0`);
    ok("varios: options are out of sight at the start", !vis("mPanel") && !vis("mMount") && !vis("mInstall") && !document.querySelector("#mRows .m-tags"), "");
    ok("varios: no motor box until a size needs one", !vis("mMotor"), "");

    // ---- type two sizes ----
    type(0, 60, 72);
    const unit0 = API.priceSpec(specOf(S().rows[0]));
    ok("varios: a size prices exactly like the engine", sameAsEngine(0) && price(0) === money(unit0.total), `${price(0)} want ${money(unit0.total)}`);
    ok("varios: an empty row is always waiting at the end", (() => { const rs = S().rows; return !rs[rs.length - 1].w && !rs[rs.length - 1].h; })(), S().rows.length);
    row(0).querySelector('[data-q="1"]').click(); row(0).querySelector('[data-q="1"]').click();
    ok("varios: + + makes 3, priced 3 × the unit", S().rows[0].qty === 3 && price(0).startsWith(money(unit0.unit * 3)) && price(0).includes(`3 × ${money(unit0.unit)}`), price(0));
    row(0).querySelector('[data-q="-1"]').click();
    ok("varios: − takes one away, never below 1", S().rows[0].qty === 2, S().rows[0].qty);
    row(1).querySelector(".m-w").focus();
    row(1).querySelector(".m-w").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    ok("varios: Enter goes from ancho to alto", document.activeElement === row(1).querySelector(".m-h"), document.activeElement.className);

    // ---- one size's own options ----
    opts(0); await sleep(10);
    ok("varios: Opciones opens under its own size", vis("mPanel") && row(0).contains($("mPanel")) && $("mpTitle").textContent === "Medida 1 · 60 × 72", $("mpTitle").textContent);
    ok("varios: Apertura hidden for rollers", !vis("mWaysField"), "");
    $("mMount").querySelector('[data-v="Exterior"]').click();
    $("mInstall").click();
    ok("varios: the panel changes only that size", S().rows[0].o.mount === "Exterior" && S().rows[0].o.install && S().rows[1].o.mount === "Interior" && !S().rows[1].o.install, "");
    ok("varios: that size is re-priced like the engine", sameAsEngine(0) && V.evalRow(S().rows[0]).line.install, price(0));
    $("mpDone").click(); await sleep(10);
    ok("varios: Listo closes it, and the size says what is set on it", !vis("mPanel") && tagsOf(0) === "Exterior · Con instalación" && row(0).classList.contains("has-opts"), tagsOf(0));
    ok("varios: no × to take a size away, and none to close the options", !/×/.test(row(0).querySelector(".m-del").textContent) && ![...$("mPanel").querySelectorAll("button")].some(b => b.textContent.trim() === "×"), "");

    // ---- a new size starts like the one above ----
    type(1, 40, 50);
    ok("varios: a new size takes the options of the size above", S().rows[1].o.mount === "Exterior" && S().rows[1].o.install && tagsOf(1) === "Exterior · Con instalación" && sameAsEngine(1), tagsOf(1));
    opts(1); $("mMount").querySelector('[data-v="Interior"]').click(); $("mInstall").click(); $("mpDone").click();
    type(2, 30, 40);
    ok("varios: change one part-way down and the next ones follow it", S().rows[2].o.mount === "Interior" && !S().rows[2].o.install && !tagsOf(2) && S().rows[0].o.mount === "Exterior",
       S().rows.slice(0, 3).map(r => r.o.mount).join(","));

    // ---- pasting several lines still works, and the pasted sizes follow too ----
    const pi = S().rows.findIndex(r => !r.w && !r.h);
    const dt = new DataTransfer(); dt.setData("text/plain", "Sala\t36\t42\t2\nCuarto 1\t48\t60\n");
    row(pi).querySelector(".m-w").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(20);
    let rs = S().rows;
    ok("varios: pasting two lines fills two sizes", +rs[pi].w === 36 && +rs[pi].h === 42 && rs[pi].qty === 2 && +rs[pi + 1].w === 48 && +rs[pi + 1].h === 60 && rs[pi + 1].qty === 1,
       rs.slice(pi, pi + 2).map(r => `${r.w}x${r.h}×${r.qty}`).join(" "));
    ok("varios: every pasted size prices like the engine", sameAsEngine(pi) && sameAsEngine(pi + 1) && rs[pi].o.mount === "Interior", "");

    // ---- "Usar en todas" ----
    opts(0);
    set("mMargin", "10");
    pick("mKindDrop", "personalizado");
    $("mCustomName").value = "Galería"; $("mCustomPrice").value = "15"; $("mAddonAdd").click(); await sleep(10);
    ok("varios: margin and a complemento on one size", S().rows[0].o.addons.length === 1 && S().rows[1].o.addons.length === 0 && sameAsEngine(0), "");
    $("mpAll").click(); $("mpDone").click(); await sleep(10);
    ok("varios: its line says so", tagsOf(0) === "Exterior · Con instalación · Margen 10% · Galería", tagsOf(0));
    rs = S().rows;
    ok("varios: «Usar en todas» copies them to every size", rs.every(r => r.o.mount === "Exterior" && r.o.install && r.o.margin === "10" && r.o.addons.length === 1) && [0, 1, 2, 3, 4].every(sameAsEngine),
       rs.map(r => r.o.mount).join(","));
    rs[1].o.addons[0].label = "x";   // each size has its own copy
    ok("varios: each size keeps its own copy", rs[0].o.addons[0].label === "Galería", "");
    rs[1].o.addons[0].label = "Galería";

    // ---- one size on another tela, or another familia ----
    const otherFab = [...document.querySelectorAll("#mFabDrop .cs-option")].map(b => b.dataset.value).find(v => v !== S().fab);
    opts(1); pick("mRowFabDrop", otherFab); await sleep(10);
    ok("varios: a size can take another tela, priced like the engine", S().rows[1].o.fab === otherFab && S().rows[0].o.fab == null && sameAsEngine(1) && vis("mpStd"), S().rows[1].o.fab);
    pick("mRowFamDrop", "Cortinas de Tela"); await sleep(10);
    ok("varios: …or another familia, with what applies to it", S().rows[1].o.fam === "Cortinas de Tela" && vis("mWaysField") && S().rows[1].o.addons.every(a => a.kind === "personalizado"), S().rows[1].o.fab);
    $("mWays").querySelector('[data-v="2"]').click();
    ok("varios: two ways on that curtain only", S().rows[1].o.ways === 2 && S().rows[0].o.ways === 1 && (!V.evalRow(S().rows[1]).line || sameAsEngine(1)), "");
    $("mpStd").click(); await sleep(10);
    ok("varios: «Volver a la tela de arriba» puts it back", S().rows[1].o.fab == null && S().rows[1].o.fam == null && S().rows[1].o.ways === 1 && !vis("mWaysField") && !vis("mpStd") && sameAsEngine(1), "");
    $("mpDone").click();
    pick("mRowFabDrop", otherFab);   // not open: nothing to change
    ok("varios: with no size open, the size pickers change nothing", S().rows.every(r => r.o.fab == null), "");

    // ---- + Agregar otra medida always adds one, empty or not ----
    const n0 = S().rows.length;
    $("mAddRow").click(); $("mAddRow").click(); await sleep(10);
    ok("varios: «+ Agregar otra medida» adds one every time", S().rows.length === n0 + 2 && document.activeElement === row(n0 + 1).querySelector(".m-w"), `${n0} → ${S().rows.length}`);

    // ---- a size that cannot be quoted says why, and is kept out ----
    const bi = S().rows.findIndex(r => !r.w && !r.h);
    type(bi, "abc", 40);
    ok("varios: a bad number is marked on its row", row(bi).classList.contains("is-bad") && /no es un ancho válido/.test(row(bi).textContent), row(bi).querySelector(".m-msg").textContent);
    type(bi, 9999, 40);
    ok("varios: a size off the table says so", /Fuera de rango/.test(row(bi).querySelector(".m-msg").textContent), row(bi).querySelector(".m-msg").textContent);
    ok("varios: the total counts only good sizes", $("mTotalLabel").textContent === "Total · 7 paños" && /necesita revisión/.test($("mTotalMeta").textContent) && $("mAddAll").textContent === "Agregar 7 paños a la cotización",
       `${$("mTotalLabel").textContent} · ${$("mTotalMeta").textContent}`);
    const wantTotal = [0, 1, 2, 3, 4].reduce((s, i) => s + V.evalRow(S().rows[i]).total, 0);
    ok("varios: total = sum of the rows", $("mTotal").textContent === money(wantTotal), `${$("mTotal").textContent} want ${money(wantTotal)}`);

    // ---- sizes that need a motor bring the motor box ----
    const mcells = [];
    { const t = C[WELL];
      for (let i = 0; i < t.heights_in.length; i++) for (let j = 0; j < t.widths_in.length; j++)
        if (t.requirements[i][j] === "motorization" && !(t.price_checks && t.price_checks[i][j])) mcells.push({ w: t.widths_in[j], h: t.heights_in[i], p: t.prices[i][j] }); }
    if (mcells.length >= 2) {
      const [m1, m2] = mcells;
      const a = S().rows.findIndex(r => !r.w && !r.h); type(a, m1.w, m1.h);
      const b = S().rows.findIndex(r => !r.w && !r.h); type(b, m2.w, m2.h);
      ok("varios: the motor box names the sizes that need one", vis("mMotor") && $("mMotorWhy").textContent === `Las medidas ${a + 1}, ${b + 1} llevan motor.` && vis("mMotorWarn"), $("mMotorWhy").textContent);
      ok("varios: without a motor it is still quotable, like the form", V.evalRow(S().rows[a]).line && sameAsEngine(a), price(a));
      pick("mMotorDrop", "3");
      ok("varios: one pick sets the motor on every size that needs it", S().rows[a].o.motor === 3 && S().rows[b].o.motor === 3 && sameAsEngine(a) && sameAsEngine(b) && !vis("mMotorWarn"), "");
      ok("varios: the motor applies only to sizes that need it", !V.evalRow(S().rows[0]).line.motor && S().rows[0].o.motor == null, "");
      opts(b);
      ok("varios: a size that needs a motor shows it in its options", vis("mpMotorField"), "");
      pick("mRowMotorDrop", "1"); $("mpDone").click();
      ok("varios: a size can have its own motor", S().rows[b].o.motor === 1 && S().rows[a].o.motor === 3 && sameAsEngine(b) && /Distinto/.test($("mMotorDrop").textContent), $("mMotorDrop").textContent);
      opts(0);
      ok("varios: a size that needs no motor has no motor field", !vis("mpMotorField"), "");
      $("mpDone").click();
      row(b).querySelector(".m-del").click(); await sleep(10);
      const a2 = S().rows.findIndex(r => +r.w === m1.w && +r.h === m1.h);
      row(a2).querySelector(".m-del").click(); await sleep(10);
      ok("varios: removing those sizes hides the motor box", !vis("mMotor"), "");
    } else ok("varios: motor case (no Wellington motor cells)", false, mcells.length);

    // ---- add them all ----
    const expect = [0, 1, 2, 3, 4].map(i => canon(V.evalRow(S().rows[i]).line));
    $("mAddAll").click(); await sleep(40);
    const got = API.getLines();
    ok("varios: five lines in the quote, the same as the engine's", got.length === 5 && got.every((l, i) => canon(l) === expect[i]), got.length);
    const qtot = [...$("qdItems").querySelectorAll("tr")].map(r => pm(r.querySelector('td[data-label="Total"]')?.textContent)).filter(n => !isNaN(n)).reduce((a, b) => a + b, 0);
    ok("varios: quote subtotal = sum of its rows", near(qtot, pm($("qdSubtotal").textContent)), `${qtot} vs ${$("qdSubtotal").textContent}`);
    ok("varios: the size that needs fixing stays behind, with its options", S().rows.some(r => +r.w === 9999 && r.o.addons.length === 1) && !S().rows.some(r => +r.w === 60), S().rows.map(r => r.w).join(","));
    const nb = S().rows.find(r => !r.w && !r.h).o;
    ok("varios: like the form, new sizes keep montaje and instalación, not margin or complementos", nb.mount === "Exterior" && nb.install && nb.margin === "" && nb.addons.length === 0 && nb.motor == null, JSON.stringify(nb));

    // ---- a suspect PRS price: choose one, row by row ----
    const pw = C.findIndex(t => t.type === "fabric_matrix" && t.name.includes("Pure Wood"));
    pick("mFamDrop", "Horizontales"); pick("mFabDrop", `${pw}:0`);
    S().rows.forEach((r, i) => { if (+r.w === 9999) row(i).querySelector(".m-del").click(); });
    opts(0); $("mMount").querySelector('[data-v="Interior"]').click(); $("mInstall").click(); $("mpAll").click(); $("mpDone").click();
    type(0, 60, 84); type(1, 36, 36);
    ok("varios: a suspect price asks, and that size waits", row(0).querySelector('[data-pc="next"]') && !V.evalRow(S().rows[0]).line && $("mAddAll").textContent === "Agregar 1 paño a la cotización",
       row(0).querySelector(".m-msg").textContent.slice(0, 80));
    row(0).querySelector('[data-pc="next"]').click(); await sleep(10);
    ok("varios: «medida siguiente» quotes $365.48", price(0) === "$365.48" && row(0).querySelector('[data-pc="next"]').classList.contains("on"), price(0));
    row(0).querySelector('[data-pc="list"]').click(); await sleep(10);
    ok("varios: «lista» quotes $565.74", price(0) === "$565.74" && sameAsEngine(0), price(0));
    $("mAddAll").click(); await sleep(30);
    const last = API.getLines().slice(-2);
    ok("varios: the chosen price goes to the quote", API.getLines().length === 7 && last[0].priceChoice === "list" && last[0].unitPrice === 565.74, API.getLines().length);

    // ---- nothing spills out of its box, at any width the panel can have ----
    {
      const cfg = document.querySelector(".config");
      opts(0); pick("mKindDrop", "personalizado"); await sleep(10);
      const spills = () => [...document.querySelectorAll("#multi *")].filter(el => {
        if (!el.checkVisibility() || el.closest(".cs-menu") || /^(path|circle|OPTION)$/i.test(el.tagName)) return false;
        const r = el.getBoundingClientRect(), q = el.parentElement.getBoundingClientRect();
        return r.width > 0 && (r.right > q.right + 1 || r.left < q.left - 1);
      }).map(el => el.id || el.className).slice(0, 5);
      const bad = [];
      for (const w of [330, 380, 440, 490, 560, 700]) {
        cfg.style.width = w + "px"; await sleep(30);
        const sp = spills(); if (sp.length) bad.push(`${w}px: ${sp.join(", ")}`);
      }
      cfg.style.width = ""; $("mpDone").click();
      ok("varios: nothing spills out of its box, panel 330–700px wide, options open", bad.length === 0, bad.join(" | "));
    }

    // ---- back to one paño: the form is as it was ----
    document.querySelector('#modeTabs [data-mode="one"]').click(); await sleep(10);
    ok("varios: back on «Un paño» the form is there again", vis("widthInp") && vis("addBtn") && !vis("multi"), "");
    await sleep(400);
    let st = null; try { st = JSON.parse(localStorage.getItem("edecoration.cotizador.varios.v1")); } catch (e) {}
    ok("varios: the list is kept between visits", st && st.fam === "Horizontales" && st.mode === "one" && st.rows.every(r => r.o), st && st.fam);

    // ---- a new quote starts a clean list ----
    document.querySelector('#modeTabs [data-mode="many"]').click();
    type(0, 50, 50);
    $("newQuote").click(); await sleep(40);
    ok("varios: Nueva cotización empties the list too", S().rows.every(r => !r.w && !r.h && r.o.mount === "Interior" && !r.o.install) && $("mTotal").textContent === "—" && API.getLines().length === 0, "");
    document.querySelector('#modeTabs [data-mode="one"]').click();
  } catch (e) { errs.push("VARIOS: " + e.message + " " + (e.stack || "").split("\n")[1]); }

  ok("no JavaScript errors", errs.length === 0, errs.join(" | "));
  const pre = document.createElement("pre"); pre.id = "battery";
  pre.textContent = "BATTERY_START\n" + R.map(([o, n, d]) => `${o ? "PASS" : "FAIL"} ${n} :: ${d}`).join("\n") + "\nBATTERY_END";
  document.body.appendChild(pre);
})();
