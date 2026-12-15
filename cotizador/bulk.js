/* Varios paños -- quote many sizes in one go.

   A second tab in "Configurar paño". Pick the family and fabric once -- the
   standard for the list -- type ancho and alto for each window, and add them
   all to the quote together. Quantity is − / +. Everything else about a
   window is that window's own, behind its options button, out of sight until
   it is needed: familia and tela (when one window differs from the standard),
   montaje, apertura, motor, instalación, margen, complementos.

     - a new size starts with the options of the size above it, so a run of
       windows that are alike is set once, and a change part-way down carries
       on from there;
     - "Usar en todas" copies one size's options to every size;
     - a size whose options are not the plain ones says so under it.

   It never prices anything itself. Each row goes through
   CotizadorAPI.priceSpec, the form's own rules as a pure function, held to
   the form by tests/verify.js -- so a paño added here is the same quote line,
   to the cent, as one added through "Un paño". The "Un paño" tab is the form
   exactly as it was; this file only adds the tab next to it. */
(function () {
  "use strict";
  const A = window.CotizadorAPI;
  const config = document.querySelector(".config");
  if (!A || !config) return;
  const { money, escapeHtml: esc, toast } = A;
  const $ = id => document.getElementById(id);
  const STORE = "edecoration.cotizador.varios.v1";

  /* Panel Track needs a rail, panels and yards worked out per window: that
     stays in "Un paño", where each one gets that attention. */
  const FAMS = A.families().filter(f => f !== A.PT_FAMILY);
  const MOTOR_WARN = "Sin motor puedes cotizarlo igual, pero PRS no otorga garantía.";

  /* The plain options: what a window gets unless told otherwise. fam / fab
     null means "the standard chosen at the top". */
  const DEF = { fam: null, fab: null, mount: "Interior", install: false, ways: 1, margin: "",
                marginMode: "pct", motor: null, addons: [] };
  const clone = o => ({ ...DEF, ...o, addons: (o.addons || []).map(a => ({ ...a })) });

  let seq = 0;
  const mkRow = o => ({ id: ++seq, w: "", h: "", qty: 1, pc: null, pcKey: null, o: clone(o), touched: false });
  const newRow = () => mkRow(S.base);
  const fresh = () => ({ mode: "one", fam: FAMS[0], fab: "", unit: "in", base: clone(DEF),
                         rows: [mkRow(DEF), mkRow(DEF), mkRow(DEF)], open: null });
  let S = fresh();

  // ------------------------------------------------------------- markup ----
  const arrow = `<svg class="cs-arrow" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>`;
  const drop = (id, label, cls = "") => `
    <div class="custom-select ${cls}" id="${id}Drop">
      <button class="cs-trigger" type="button"><span class="cs-value">${label}</span>${arrow}</button>
      <div class="cs-menu" hidden></div>
    </div><select id="${id}Sel" hidden></select>`;
  const sliders = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h8M15 6h2M3 14h2M9 14h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="13" cy="6" r="2" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="7" cy="14" r="2" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>`;
  const trash = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M8 6V4.5h4V6M6 6l.7 9.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8L14 6" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const item = (label, body, id = "") => `
    <div class="mp-item"${id ? ` id="${id}"` : ""}><span class="mp-label">${label}</span><div class="mp-val">${body}</div></div>`;

  const title = config.querySelector(".panel-title");
  title.insertAdjacentHTML("afterend", `
    <div class="seg mode-tabs" id="modeTabs" role="tablist">
      <button type="button" data-mode="one" class="active" role="tab">Un paño</button>
      <button type="button" data-mode="many" role="tab">Varios paños</button>
    </div>
    <section class="multi" id="multi" hidden>
      <p class="m-lead">Elige la tela una vez y escribe las medidas de todas las ventanas.</p>
      <div class="field-grid">
        <div class="field"><span>Familia de producto</span>${drop("mFam", "—")}</div>
        <div class="field"><span>Tela</span>${drop("mFab", "—")}</div>
      </div>

      <div class="m-head">
        <span class="m-title">Medidas</span>
        <div class="seg seg-sm" id="mUnit">
          <button type="button" data-v="in" class="active">Pulgadas</button>
          <button type="button" data-v="cm">cm</button>
        </div>
      </div>
      <div class="m-cols" aria-hidden="true">
        <span></span><span>Ancho</span><span></span><span>Alto</span><span class="c">Cantidad</span><span class="r">Precio</span><span></span><span></span>
      </div>
      <ol class="m-rows" id="mRows"></ol>
      <button class="m-add" id="mAddRow" type="button">+ Agregar otra medida</button>

      <section class="req-alert" id="mMotor" hidden>
        <header class="ra-head">
          <span class="ra-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M13 2.5 4.8 13.2a.6.6 0 0 0 .47.97H11l-.9 7.3 8.2-10.7a.6.6 0 0 0-.47-.97H12l1-7.3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg></span>
          <div class="ra-headings"><h4>Requiere motorización</h4><p id="mMotorWhy"></p></div>
        </header>
        <div class="ra-field" id="mMotorField"><span>Motor para esas medidas</span>${drop("mMotor", "Elegir motor")}</div>
        <p class="ra-warn" id="mMotorWarn"></p>
      </section>

      <div class="live-price">
        <span class="lp-label" id="mTotalLabel">Total</span>
        <span class="lp-value" id="mTotal">—</span>
        <div class="lp-meta" id="mTotalMeta"></div>
      </div>
      <button class="primary-btn" id="mAddAll" type="button" disabled>Agregar a la cotización</button>

      <div class="m-panel" id="mPanel" hidden>
        <div class="mp-head">
          <strong id="mpTitle">Opciones</strong>
          <button class="mp-link" id="mpStd" type="button" hidden>Volver a la tela de arriba</button>
        </div>
        <div class="mp-list">
          ${item("Familia", drop("mRowFam", "—"))}
          ${item("Tela", drop("mRowFab", "—"))}
          ${item("Montaje", `<div class="seg seg-sm" id="mMount">
              <button type="button" data-v="Interior" class="active">Interior</button>
              <button type="button" data-v="Exterior">Exterior</button></div>`)}
          ${item("Apertura", `<div class="seg seg-sm" id="mWays">
              <button type="button" data-v="1" class="active">1 vía</button>
              <button type="button" data-v="2">2 vías</button></div>`, "mWaysField")}
          ${item("Motor", drop("mRowMotor", "Sin motor"), "mpMotorField")}
          ${item("Instalación", `<label class="mp-check"><input type="checkbox" id="mInstall"><span>Incluir instalación</span></label>`)}
          ${item("Margen", `<div class="mp-margin">
              <input type="number" id="mMargin" min="0" step="1" placeholder="0" inputmode="decimal">
              <div class="seg seg-sm" id="mMarginSeg">
                <button type="button" data-v="pct" class="active">%</button>
                <button type="button" data-v="fixed">US$</button>
              </div></div>`)}
          ${item("Complementos", `
              <div class="addon-picker">${drop("mKind", "Tipo")}${drop("mItem", "Ítem", "wide")}
                <input type="text" class="addon-name" id="mCustomName" placeholder="Nombre" hidden>
                <span class="addon-custom" id="mCustom" hidden><input type="number" id="mCustomPrice" placeholder="Precio" step="0.01" min="0" inputmode="decimal"></span>
              </div>
              <button class="ghost-btn mp-addbtn" id="mAddonAdd" type="button">+ Añadir complemento</button>
              <ul class="addon-list" id="mAddonList"></ul>`, "mpAddons")}
        </div>
        <div class="mp-foot">
          <button class="ghost-btn" id="mpAll" type="button">Usar en todas las medidas</button>
          <button class="mp-done" id="mpDone" type="button">Listo</button>
        </div>
      </div>
    </section>`);
  const panel = $("mPanel");

  // -------------------------------------------------------------- helpers ----
  const num = v => {
    const s = String(v ?? "").trim().replace(",", ".");
    if (!s) return null;
    return /^\d+(\.\d+)?$|^\.\d+$/.test(s) && +s > 0 ? +s : NaN;
  };
  const toIn = v => S.unit === "cm" ? v / 2.54 : v;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const blank = r => !String(r.w).trim() && !String(r.h).trim();
  const rowById = id => S.rows.find(r => r.id === id);
  const cur = () => rowById(S.open);
  const famOf = o => o.fam || S.fam;
  const fabOf = o => o.fab || S.fab;
  const fabLabel = (fam, fab) => (A.fabricOptions(fam).find(x => x.value === fab) || {}).label || "—";

  function evalRow(r) {
    if (blank(r)) return null;
    const w = num(r.w), h = num(r.h);
    if (w === null) return { error: "Falta el ancho" };
    if (h === null) return { error: "Falta el alto" };
    if (Number.isNaN(w)) return { error: `«${r.w}» no es un ancho válido` };
    if (Number.isNaN(h)) return { error: `«${r.h}» no es un alto válido` };
    const o = r.o;
    return A.priceSpec({
      fab: fabOf(o), w: toIn(w), h: toIn(h), qty: r.qty, mount: o.mount, install: o.install,
      ways: o.ways, motor: o.motor, margin: num(o.margin) || 0, marginMode: o.marginMode,
      pc: r.pc, pcKey: r.pcKey, addons: o.addons,
    });
  }

  /* When a window's family changes, what belonged to the old one goes, as it
     does in "Un paño": two ways for a non-curtain, the motor, complementos
     for the other kind of product. Says whether a complemento went. */
  function conform(o, from, to) {
    if (from === to) return false;
    if (!A.isDraperyFamily(to)) o.ways = 1;
    o.motor = null;
    if (A.appliesTo(from) === A.appliesTo(to)) return false;
    const keep = o.addons.filter(a => a.kind === A.CUSTOM_KIND);
    const dropped = keep.length !== o.addons.length;
    o.addons = keep;
    return dropped;
  }
  /* a window set to what the top says is simply following the top */
  function normalize(o) {
    if (o.fam && o.fam === S.fam && o.fab === S.fab) { o.fam = null; o.fab = null; }
  }

  /* What is set on a size, in words, so nothing changes a price unseen. */
  function addonName(a) {
    if (a.kind === A.CUSTOM_KIND) return a.label;
    const g = A.groupOf(a.kind), it = g && g.items[a.idx];
    return it ? it.label : "—";
  }
  function tags(r, e) {
    const o = r.o, bits = [];
    if (o.fab) bits.push(o.fam !== S.fam ? `${fabLabel(o.fam, o.fab)} (${o.fam})` : fabLabel(o.fam, o.fab));
    if (o.mount !== "Interior") bits.push("Exterior");
    if (o.ways === 2) bits.push("2 vías");
    if (e && e.motorInfo && o.motor != null) bits.push(A.MOTORS[o.motor].label);
    if (o.install) bits.push("Con instalación");
    if (num(o.margin) > 0) bits.push(`Margen ${o.marginMode === "fixed" ? money(num(o.margin)) : num(o.margin) + "%"}`);
    if (o.addons.length > 2) bits.push(plural(o.addons.length, "complemento", "complementos"));
    else o.addons.forEach(a => bits.push(addonName(a)));
    return bits;
  }

  // ------------------------------------------------------------- dropdowns ----
  const famOpts = FAMS.map(f => ({ value: f, label: esc(f) }));
  const fabOpts = fam => A.fabricOptions(fam).map(o => ({ value: o.value, label: esc(o.label) }));
  const motorOpts = [{ value: "", label: "Sin motor" }].concat(
    A.MOTORS.map((m, i) => ({ value: String(i), label: `${esc(m.label)} · ${money(m.price)}` })));
  const motorLabel = m => m == null ? "Sin motor" : `${esc(A.MOTORS[m].label)} · ${money(A.MOTORS[m].price)}`;

  // the standard, at the top
  A.customSelect("mFamDrop", $("mFamSel"), v => setFamily(v));
  A.customSelect("mFabDrop", $("mFabSel"), v => {
    S.fab = v;
    S.rows.forEach(r => normalize(r.o));
    if (cur()) syncPanel();
    refresh();
  });
  // one choice for every size that needs a motor
  A.customSelect("mMotorDrop", $("mMotorSel"), v => {
    const m = v === "" ? null : +v;
    S.rows.forEach(r => { if (needsMotor(r)) { r.o.motor = m; r.touched = true; } });
    refresh();
  });
  // a size's own
  A.customSelect("mRowFamDrop", $("mRowFamSel"), v => {
    const r = cur(); if (!r) return;
    const o = r.o, was = famOf(o);
    if (conform(o, was, v)) toast("Se quitaron complementos que no aplican a esta familia");
    o.fam = v;
    o.fab = v === S.fam ? S.fab : (A.fabricOptions(v)[0] || {}).value || "";
    normalize(o); r.touched = true;
    syncPanel(); refresh();
  });
  A.customSelect("mRowFabDrop", $("mRowFabSel"), v => {
    const r = cur(); if (!r) return;
    r.o.fam = famOf(r.o); r.o.fab = v;
    normalize(r.o); r.touched = true;
    refresh();
  });
  A.customSelect("mRowMotorDrop", $("mRowMotorSel"), v => {
    const r = cur(); if (!r) return;
    r.o.motor = v === "" ? null : +v; r.touched = true;
    refresh();
  });
  A.customSelect("mKindDrop", $("mKindSel"), () => buildItems());
  A.customSelect("mItemDrop", $("mItemSel"), null);

  $("mFamDrop")._rebuild(famOpts);
  $("mRowFamDrop")._rebuild(famOpts);
  $("mMotorDrop")._rebuild(motorOpts);
  $("mRowMotorDrop")._rebuild(motorOpts);

  function needsMotor(r) {
    const e = evalRow(r);
    return !!(e && e.motorInfo);
  }

  function buildFabrics(keep) {
    const opts = fabOpts(S.fam);
    $("mFabDrop")._rebuild(opts);
    const hit = opts.find(o => o.value === keep);
    S.fab = hit ? hit.value : (opts[0] ? opts[0].value : "");
    if (hit) $("mFabDrop")._setValue(hit.value, hit.label);
  }
  /* The standard family changes every window that follows it. */
  function setFamily(fam, keepFab) {
    const was = S.fam;
    S.fam = fam;
    $("mFamDrop")._setValue(fam, esc(fam));
    let dropped = false;
    [S.base, ...S.rows.map(r => r.o)].forEach(o => { if (!o.fam && conform(o, was, fam)) dropped = true; });
    if (dropped) toast("Se quitaron complementos que no aplican a esta familia");
    buildFabrics(keepFab);
    S.rows.forEach(r => normalize(r.o));
    if (cur()) syncPanel();
    refresh();
  }

  // ---------------------------------------------------------------- rows ----
  function drawRows(focus) {
    $("mRows").innerHTML = S.rows.map((r, i) => `
      <li class="m-row" data-id="${r.id}">
        <span class="m-n">${i + 1}</span>
        <input class="m-in m-w" type="text" inputmode="decimal" autocomplete="off" placeholder="Ancho" value="${esc(r.w)}" aria-label="Ancho, medida ${i + 1}">
        <span class="m-x">×</span>
        <input class="m-in m-h" type="text" inputmode="decimal" autocomplete="off" placeholder="Alto" value="${esc(r.h)}" aria-label="Alto, medida ${i + 1}">
        <div class="m-qty"><button type="button" data-q="-1" aria-label="Menos">−</button><span>${r.qty}</span><button type="button" data-q="1" aria-label="Más">+</button></div>
        <span class="m-price"></span>
        <button class="m-opt" type="button" title="Opciones de esta medida" aria-label="Opciones de la medida ${i + 1}">${sliders}</button>
        <button class="m-del" type="button" title="Quitar esta medida" aria-label="Quitar la medida ${i + 1}">${trash}</button>
        <div class="m-msg"></div>
      </li>`).join("");
    placePanel();
    refresh();
    if (focus) {
      const el = $("mRows").querySelector(`[data-id="${focus.id}"] ${focus.field === "h" ? ".m-h" : ".m-w"}`);
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }
  }

  /* Prices, messages and the total, without redrawing the inputs -- the
     cursor stays where it is while you type. */
  function refresh() {
    let total = 0, panos = 0, ready = 0, bad = 0;
    const need = [];
    let motorWhy = "", motorOffered = true;
    S.rows.forEach(r => {
      const li = $("mRows").querySelector(`[data-id="${r.id}"]`);
      if (!li) return;
      const e = evalRow(r);
      const price = li.querySelector(".m-price"), msg = li.querySelector(".m-msg");
      const t = tags(r, e);
      li.classList.remove("is-bad", "is-ok");
      li.classList.toggle("has-opts", t.length > 0);
      li.classList.toggle("is-open", S.open === r.id);
      msg.innerHTML = t.length && S.open !== r.id
        ? `<button type="button" class="m-tags" title="Cambiar las opciones">${t.map(esc).join(" · ")}</button>` : "";
      if (!e) { price.innerHTML = ""; return; }
      if (e.error) {
        bad++; li.classList.add("is-bad");
        price.textContent = "—";
        msg.insertAdjacentHTML("beforeend", `<span class="m-err">${esc(e.error)}</span>`);
        return;
      }
      if (e.motorInfo) {
        need.push(r);
        motorWhy = e.motorInfo.why;
        if (!e.motorInfo.offered) motorOffered = false;
      }
      // a price PRS probably misprinted: the row waits until one is chosen
      if (e.flag) {
        const f = e.flag;
        msg.insertAdjacentHTML("beforeend", `<div class="m-flag"><span>Precio a confirmar · probablemente un error de la lista PRS. Elige uno:</span>
          <button type="button" data-pc="list" data-key="${esc(f.key)}" class="${f.choice === "list" ? "on" : ""}">Lista · ${money(f.list)}</button>
          ${f.next != null ? `<button type="button" data-pc="next" data-key="${esc(f.key)}" class="${f.choice === "next" ? "on" : ""}">Medida siguiente (${f.nextH}") · ${money(f.next)}</button>` : ""}</div>`);
      }
      if (!e.line) {
        bad++; li.classList.add("is-bad");
        price.textContent = e.flag ? "Elegir ↓" : "—";
        const why = e.msgs.find(m => m.level === "error");
        if (why && !e.flag) msg.insertAdjacentHTML("beforeend", `<span class="m-err">${esc(why.text)}</span>`);
        return;
      }
      ready++; li.classList.add("is-ok");
      panos += e.line.qty;
      total += e.total;
      price.innerHTML = r.qty > 1
        ? `${money(e.total)}<small>${r.qty} × ${money(e.unit)}</small>` : money(e.total);
      // the motor has its own box below; other cautions go under the row
      const notes = e.msgs.filter(m => m.level === "warn" && !/motorización|no incluye un motor/i.test(m.text));
      if (notes.length) msg.insertAdjacentHTML("beforeend",
        notes.map(m => `<span class="m-warn">${esc(m.text.split(" · ")[0])}</span>`).join(""));
    });

    // the motor box appears only when a size needs one, and says which
    const box = $("mMotor");
    box.hidden = !need.length;
    if (need.length) {
      const nums = need.map(r => S.rows.indexOf(r) + 1);
      $("mMotorWhy").textContent = nums.length === 1
        ? `La medida ${nums[0]} lleva motor.` : `Las medidas ${nums.join(", ")} llevan motor.`;
      $("mMotorWhy").title = motorWhy;
      $("mMotorField").hidden = !motorOffered;
      const picks = [...new Set(need.map(r => r.o.motor))];
      const mixed = picks.length > 1;
      $("mMotorDrop")._setValue(mixed || picks[0] == null ? "" : String(picks[0]),
        mixed ? "Distinto en cada medida" : picks[0] == null ? "Elegir motor" : motorLabel(picks[0]));
      const missing = need.some(r => r.o.motor == null);
      $("mMotorWarn").hidden = motorOffered && !missing;
      $("mMotorWarn").textContent = motorOffered ? MOTOR_WARN
        : "La lista PRS no incluye un motor para esta familia: agrégalo en «Un paño» como complemento Personalizado.";
    }

    $("mTotalLabel").textContent = panos ? `Total · ${plural(panos, "paño", "paños")}` : "Total";
    $("mTotal").textContent = panos ? money(total) : "—";
    $("mTotalMeta").textContent = [
      ready ? "antes de ITBMS" : "Escribe ancho y alto para ver el precio",
      bad ? `${plural(bad, "medida necesita", "medidas necesitan")} revisión y no se ${bad === 1 ? "agregará" : "agregarán"}` : "",
    ].filter(Boolean).join(" · ");
    const btn = $("mAddAll");
    btn.disabled = !ready;
    btn.textContent = panos ? `Agregar ${plural(panos, "paño", "paños")} a la cotización` : "Agregar a la cotización";
    refreshPanel();
    save();
  }

  /* There is always one empty row at the end to type into. */
  function ensureBlank() {
    const last = S.rows[S.rows.length - 1];
    if (!last || !blank(last)) { S.rows.push(newRow()); return true; }
    return false;
  }
  /* A size typed into an untouched row starts with the options of the size
     above it: windows that are alike are set once. */
  function inherit(r) {
    const i = S.rows.indexOf(r);
    const above = S.rows.slice(0, i).reverse().find(x => !blank(x));
    if (above && !r.touched) r.o = clone(above.o);
  }

  const inPanel = el => !!el.closest(".m-panel");
  const rowOf = el => {
    const li = el.closest(".m-row");
    return li ? rowById(+li.dataset.id) : null;
  };
  $("mRows").addEventListener("input", e => {
    if (inPanel(e.target)) return;
    const r = rowOf(e.target);
    if (!r) return;
    const isH = e.target.classList.contains("m-h");
    if (blank(r)) inherit(r);
    if (isH) r.h = e.target.value; else r.w = e.target.value;
    if (ensureBlank()) drawRows({ id: r.id, field: isH ? "h" : "w" });
    else refresh();
  });
  /* Enter goes where your hand goes next: ancho → alto → next window. */
  $("mRows").addEventListener("keydown", e => {
    if (e.key !== "Enter" || !e.target.classList.contains("m-in")) return;
    e.preventDefault();
    if (e.target.classList.contains("m-w")) { e.target.closest(".m-row").querySelector(".m-h").focus(); return; }
    const i = S.rows.indexOf(rowOf(e.target));
    if (i === S.rows.length - 1) { S.rows.push(newRow()); drawRows({ id: S.rows[i + 1].id, field: "w" }); }
    else $("mRows").querySelector(`[data-id="${S.rows[i + 1].id}"] .m-w`).focus();
  });
  $("mRows").addEventListener("click", e => {
    if (inPanel(e.target)) return;
    const r = rowOf(e.target);
    if (!r) return;
    const q = e.target.closest("[data-q]");
    if (q) {
      r.qty = Math.max(1, Math.min(99, r.qty + +q.dataset.q));
      e.target.closest(".m-qty").querySelector("span").textContent = r.qty;
      return refresh();
    }
    const pc = e.target.closest("[data-pc]");
    if (pc) { r.pc = pc.dataset.pc; r.pcKey = pc.dataset.key; return refresh(); }
    if (e.target.closest(".m-opt, .m-tags")) return openPanel(S.open === r.id ? null : r.id);
    if (e.target.closest(".m-del")) {
      if (S.open === r.id) S.open = null;
      S.rows = S.rows.filter(x => x !== r);
      ensureBlank();
      while (S.rows.length < 3) S.rows.push(newRow());
      drawRows();
    }
  });

  /* Pasting several lines (from a spreadsheet, say) still fills a row per
     line -- a text column is skipped, a third number is the quantity -- but
     nothing on screen asks for it. */
  $("mRows").addEventListener("paste", e => {
    if (inPanel(e.target) || !e.target.classList.contains("m-in")) return;
    const text = (e.clipboardData || window.clipboardData).getData("text");
    if (!/[\n\t;]/.test(text.trim())) return;      // one value: an ordinary paste
    e.preventDefault();
    const pairs = text.replace(/\r/g, "").split("\n").filter(l => l.trim()).map(line => {
      let parts;
      if (/[\t;]/.test(line)) parts = line.split(/[\t;]/);
      else if (/\d\s*[x×*]\s*\d/i.test(line)) parts = line.split(/\s*[x×*]\s*/i);
      else if (/\s/.test(line.trim())) parts = line.trim().split(/\s+/);
      else parts = line.split(",");
      return parts.map(p => p.trim().replace(/["”]|cm|in\b/gi, "").trim().replace(",", "."))
                  .filter(p => /^\d+(\.\d+)?$/.test(p));
    }).filter(n => n.length >= 2);
    if (!pairs.length) return toast("No encontramos medidas en lo que pegaste");
    let i = S.rows.indexOf(rowOf(e.target));
    pairs.forEach(n => {
      if (!S.rows[i]) S.rows.push(newRow());
      const r = S.rows[i++];
      if (blank(r)) inherit(r);
      r.w = n[0]; r.h = n[1];
      if (n[2] && /^\d+$/.test(n[2]) && +n[2] >= 1 && +n[2] <= 99) r.qty = +n[2];
    });
    ensureBlank();
    drawRows();
    toast(plural(pairs.length, "medida pegada", "medidas pegadas"));
  });

  /* Always one more: open seven first and fill them after, if that is the way
     you work. */
  $("mAddRow").addEventListener("click", () => {
    const r = newRow();
    S.rows.push(r);
    drawRows({ id: r.id, field: "w" });
  });

  // ------------------------------------------------- a size's own options ----
  /* One panel, opened inside the size it belongs to. */
  function placePanel() {
    const li = S.open != null && $("mRows").querySelector(`[data-id="${S.open}"]`);
    if (li) { li.appendChild(panel); panel.hidden = false; }
    else { S.open = null; panel.hidden = true; $("multi").appendChild(panel); }
  }
  function openPanel(id) {
    S.open = id;
    placePanel();
    syncPanel();
    refresh();
  }
  function setSeg(id, v) {
    [...$(id).children].forEach(b => b.classList.toggle("active", b.dataset.v === String(v)));
  }
  /* the controls show the open size's options */
  function syncPanel() {
    const r = cur(); if (!r) return;
    const o = r.o, fam = famOf(o);
    $("mRowFamDrop")._setValue(fam, esc(fam));
    $("mRowFabDrop")._rebuild(fabOpts(fam));
    $("mRowFabDrop")._setValue(fabOf(o), esc(fabLabel(fam, fabOf(o))));
    $("mWaysField").hidden = !A.isDraperyFamily(fam);
    setSeg("mMount", o.mount);
    setSeg("mWays", o.ways);
    setSeg("mMarginSeg", o.marginMode);
    $("mInstall").checked = o.install;
    $("mMargin").value = o.margin;
    $("mCustomName").value = ""; $("mCustomPrice").value = "";
    buildKinds();
  }
  /* what can change while it is open: the size it names, the motor, the list */
  function refreshPanel() {
    const r = cur();
    if (!r) return;
    const i = S.rows.indexOf(r);
    $("mpTitle").textContent = blank(r) ? `Medida ${i + 1}` : `Medida ${i + 1} · ${r.w} × ${r.h}`;
    $("mpStd").hidden = !r.o.fab;
    const e = evalRow(r);
    $("mpMotorField").hidden = !(e && e.motorInfo && e.motorInfo.offered);
    $("mRowMotorDrop")._setValue(r.o.motor == null ? "" : String(r.o.motor), motorLabel(r.o.motor));
    drawAddons();
  }
  const edit = fn => { const r = cur(); if (!r) return; fn(r.o); r.touched = true; refresh(); };
  const seg = (id, apply) => $(id).addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    setSeg(id, b.dataset.v);
    apply(b.dataset.v);
  });
  seg("mMount", v => edit(o => { o.mount = v; }));
  seg("mWays", v => edit(o => { o.ways = +v; }));
  seg("mMarginSeg", v => edit(o => { o.marginMode = v; }));
  seg("mUnit", v => { S.unit = v; refresh(); });
  $("mInstall").addEventListener("change", e => edit(o => { o.install = e.target.checked; }));
  $("mMargin").addEventListener("input", e => edit(o => { o.margin = e.target.value; }));

  $("mpStd").addEventListener("click", () => {
    const r = cur(); if (!r) return;
    if (conform(r.o, famOf(r.o), S.fam)) toast("Se quitaron complementos que no aplican a esta familia");
    r.o.fam = null; r.o.fab = null; r.touched = true;
    syncPanel(); refresh();
  });
  $("mpAll").addEventListener("click", () => {
    const r = cur(); if (!r) return;
    S.rows.forEach(x => { if (x !== r) { x.o = clone(r.o); x.touched = true; } });
    S.base = clone(r.o);
    refresh();
    toast("Opciones aplicadas a todas las medidas");
  });
  $("mpDone").addEventListener("click", () => openPanel(null));

  // --------------------------------------------------------- complementos ----
  const kinds = () => A.kindsFor(cur() ? famOf(cur().o) : S.fam);
  function buildKinds() {
    $("mKindDrop")._rebuild(kinds().map(k => ({ value: k.kind, label: esc(k.label) })));
    buildItems();
  }
  function itemLabel(g, it) {
    if (g.pricing === "width") return `${esc(it.label)} · según el ancho`;
    if (g.pricing === "per_foot" && it.basis !== "each") return `${esc(it.label)} · ${money(it.price)}/pie`;
    return `${esc(it.label)} · ${money(it.price)}`;
  }
  const currentKind = () => kinds().find(k => k.kind === $("mKindSel").value) || kinds()[0];
  function buildItems() {
    const g = currentKind();
    const custom = g.kind === A.CUSTOM_KIND;
    $("mItemDrop").hidden = custom;
    $("mCustomName").hidden = !custom;
    $("mCustom").hidden = !custom;
    if (!custom) $("mItemDrop")._rebuild(g.items.map((it, i) => ({ value: String(i), label: itemLabel(g, it) })));
  }
  $("mAddonAdd").addEventListener("click", () => {
    const g = currentKind();
    if (g.kind === A.CUSTOM_KIND) {
      const name = $("mCustomName").value.trim();
      if (!name) return toast("Escribe el nombre del complemento");
      const price = parseFloat($("mCustomPrice").value) || 0;
      edit(o => o.addons.push({ kind: A.CUSTOM_KIND, label: name, detail: "", price, qty: 1 }));
      $("mCustomName").value = ""; $("mCustomPrice").value = "";
    } else {
      const idx = +$("mItemSel").value || 0;
      edit(o => o.addons.push({ kind: g.kind, idx, qty: 1 }));
    }
  });
  function drawAddons() {
    const r = cur();
    $("mAddonList").innerHTML = (r ? r.o.addons : []).map((a, i) => {
      const g = A.groupOf(a.kind), it = g && g.items[a.idx];
      const price = a.kind === A.CUSTOM_KIND ? money(a.price)
        : it && (g.pricing === "flat" || it.basis === "each") ? money(it.price) : "según la medida";
      return `<li><span class="ad-name">${esc(addonName(a))}</span><span class="ad-price">${price}</span>
        <button class="ad-del" data-i="${i}" type="button" title="Quitar">${trash}</button></li>`;
    }).join("");
  }
  $("mAddonList").addEventListener("click", e => {
    const b = e.target.closest(".ad-del");
    if (b) edit(o => o.addons.splice(+b.dataset.i, 1));
  });

  // ------------------------------------------------------------- add all ----
  /* Everything ready goes in together. A row that still needs something --
     a size off the table, a price to confirm -- stays here, marked, so it is
     neither lost nor quoted wrong. */
  $("mAddAll").addEventListener("click", () => {
    const take = [], keep = [];
    let lastTaken = null;
    S.rows.forEach(r => {
      const e = evalRow(r);
      if (e && e.line) { take.push(e.line); lastTaken = r; }
      else if (e) keep.push(r);
    });
    if (!take.length) return;
    A.addLines(take);
    // like "Un paño": montaje and instalación carry on; motor, margen and
    // complementos are chosen again for the next ones
    const o = lastTaken.o;
    S.base = clone({ mount: o.mount, install: o.install, ways: A.isDraperyFamily(S.fam) ? o.ways : 1, marginMode: o.marginMode });
    S.rows = keep;
    S.open = null;
    while (S.rows.length < 3) S.rows.push(newRow());
    ensureBlank();
    drawRows();
    const n = take.reduce((s, l) => s + l.qty, 0);
    toast(`${plural(n, "paño agregado", "paños agregados")} a la cotización`
      + (keep.length ? ` · ${plural(keep.length, "medida quedó", "medidas quedaron")} por revisar` : ""));
  });

  // ---------------------------------------------------------------- tabs ----
  function setMode(m) {
    S.mode = m;
    config.classList.toggle("is-multi", m === "many");
    $("multi").hidden = m !== "many";
    [...$("modeTabs").children].forEach(b => b.classList.toggle("active", b.dataset.mode === m));
    save();
  }
  $("modeTabs").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    setMode(b.dataset.mode);
    if (b.dataset.mode === "many") {
      const first = $("mRows").querySelector(".m-w");
      if (first && !first.value) first.focus();
    }
  });

  // ------------------------------------------------------------- storage ----
  /* The list being typed survives a reload, like the quote does. */
  let saveT = null;
  function save() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (err) { /* private window */ }
    }, 250);
  }
  function restore() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(STORE) || "null"); } catch (err) { d = null; }
    if (!d || !Array.isArray(d.rows)) return;
    S = { ...fresh(), ...d, open: null };
    if (!FAMS.includes(S.fam)) S.fam = FAMS[0];
    S.base = clone(S.base || DEF);
    seq = Math.max(0, ...S.rows.map(r => r.id || 0));
    S.rows.forEach(r => {
      if (!r.id) r.id = ++seq;
      r.qty = Math.max(1, +r.qty || 1);
      r.o = clone(r.o || DEF);
      if (r.o.motor != null && !A.MOTORS[r.o.motor]) r.o.motor = null;
      // a fabric the list no longer has: back to the standard
      if (r.o.fam && !(FAMS.includes(r.o.fam) && A.fabricOptions(r.o.fam).some(x => x.value === r.o.fab))) { r.o.fam = null; r.o.fab = null; }
    });
  }
  function paint() {
    setFamily(S.fam || FAMS[0], S.fab);
    setSeg("mUnit", S.unit);
    ensureBlank();
    drawRows();
    setMode(S.mode);
  }
  /* a new quote starts a clean list */
  document.addEventListener("cotizador:newquote", () => {
    const mode = S.mode;
    S = fresh(); S.mode = mode;
    paint();
  });

  restore();
  paint();

  // for the browser checks (tests/browser-battery.js)
  window.CotizadorVarios = { state: () => S, evalRow, DEF };
})();
