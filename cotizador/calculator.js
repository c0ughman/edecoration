/* Edecoration / PRS internal quoting calculator
   Data comes from data/catalog.js (window.PRS_CATALOG).               */
(function () {
  "use strict";

  const CATALOG = window.PRS_CATALOG || [];
  const FABRICS = CATALOG.filter(t => t.type === "fabric_matrix" && t.prices.length);

  // ---- element refs ----
  const $ = id => document.getElementById(id);
  const familySel = $("familySel"), fabricSel = $("fabricSel");
  const widthInp = $("widthInp"), heightInp = $("heightInp"), qtyInp = $("qtyInp");
  const mountSel = $("mountSel"), installChk = $("installChk");
  const lineMarginInp = $("lineMargin");
  const lpValue = $("lpValue"), lpMeta = $("lpMeta"), reqBadges = $("reqBadges");
  const addBtn = $("addBtn");
  const cfg = { tax: $("cfgTax"), clutch: $("cfgClutch"),
                install: $("cfgInstall"), margin: $("cfgMargin") };

  /* Motors, with PRS's own prices. A motorised paño used to add whatever was
     typed into a settings box -- which shipped at 0, so a quote could say
     "requires motorization" and charge nothing for it. The motor is now an
     explicit choice from the price list. */
  const MOTOR_BLOCK = CATALOG.find(t => t.type === "motor_options") || {};
  const MOTORS = MOTOR_BLOCK.items || [];
  let motor = null;                 // the motor chosen for the current paño
  /* PRS heads the motor list "MOTORES PARA ROLLER, SHEER, MANHATTAN Y
     ROMANAS". A family outside that list (Horizontales, whose grey cells also
     say "motorizar") has no motor in the price list at all, and offering it a
     roller tube motor would quote the wrong product. With no heading the list
     is open to every family, as it always was. */
  const MOTOR_FAMILIES = MOTOR_BLOCK.families || null;
  const motorsServe = category => !MOTOR_FAMILIES || MOTOR_FAMILIES.includes(category);
  const MOTOR_WARN = "Sin motor puedes cotizarlo igual, pero PRS no otorga garantía.";
  const NO_MOTOR_WARN = "La lista PRS no incluye un motor para esta familia: "
    + "agrégalo como complemento Personalizado con el precio que indique fábrica.";

  /* Panel Track is no longer a table per fabric. It is the rail, priced by
     width for its vías and canales, plus the fabric sold by the yard. PRS does
     not say how many yards a panel track takes, so that figure is entered by
     the person quoting -- the tool never guesses it. */
  const PT = CATALOG.find(t => t.type === "panel_track"
    && (t.telas || []).length && (t.rails || []).length) || null;
  const PT_FAMILY = PT ? PT.category : null;

  /* Cortinas de tela are priced per one-way curtain. PRS: "Si quieres cotizar
     una cortina de dos vías, divide el ancho total en 2 y cotiza como si
     fueran 2 cortinas" -- so a two-way curtain looks up half the width and
     counts twice. */
  let draperyWays = 1;

  /* A price PRS printed far out of sequence with the next size up (see
     extract.py, price_checks) is probably a typo in the list. The paño is not
     added on it until the person quoting picks a price: the list's own figure,
     or the price of the next size up -- a real PRS price for a size that also
     covers the measurement. The choice belongs to that one cell and is
     forgotten the moment the size or fabric moves. */
  let priceChoice = null, priceChoiceKey = null;

  /* Add-ons: everything that hangs off a paño or off the job. The extractor
     normalises three pricing modes so the UI does not need to know how each
     table was laid out in the PDF:
       flat      price as-is
       width     looked up by the paño's width, like the fabric
       per_foot  price x feet of the paño's height or width
     "Personalizado" is a free-text line for anything not in the price list. */
  const ADDONS = (CATALOG.find(t => t.type === "addon_options") || {}).groups || [];
  const CUSTOM_KIND = "personalizado";
  const groupOf = kind => ADDONS.find(g => g.kind === kind);
  const CUSTOM_GROUP = { kind: CUSTOM_KIND, label: "Personalizado",
                         pricing: "flat", items: [] };
  /* A shade and a cortina de tela take different hardware: a curtain is not
     offered a cenefa or a tube motor, and a roller is not offered a curtain
     track. Groups that predate the split carry no applies_to and are shade
     hardware, which is what they always were. */
  const kindsFor = (scope, applies) => [
    ...ADDONS.filter(g => g.scope === scope && (g.applies_to || "shade") === applies),
    CUSTOM_GROUP];
  const isDraperyFamily = fam => FABRICS.some(t => t.category === fam && t.drapery);
  const appliesTo = fam => isDraperyFamily(fam) ? "drapery" : "shade";

  /* The extra-items list under the quote is for things that belong to no paño.
     Only flat-priced kinds can appear: a cenefa, riel or perfil is priced from
     a paño's width or height, so without one there is nothing to price it
     against. Personalizado leads, since that is what the list is mostly for. */
  const extraKinds = () => [CUSTOM_GROUP,
                            ...ADDONS.filter(g => g.pricing === "flat")];

  /* Unit price of one add-on for a given paño, or null if it cannot be priced
     at that size. Frozen onto the line when added, like the paño itself. */
  function addonUnitPrice(group, item, dims) {
    if (group.kind === CUSTOM_KIND) return item.price;
    if (group.pricing === "flat") return item.price;
    if (group.pricing === "width") {
      if (!dims) return null;
      const i = pickIndex(item.widths_in, dims.w);
      return i < 0 ? null : item.prices[i];
    }
    if (group.pricing === "per_foot") {
      if (item.basis === "each") return item.price;
      if (!dims) return null;
      const inches = item.basis === "height_ft" ? dims.h : dims.w;
      return item.price * Math.ceil(inches / 12);   // extrusion sells by the foot
    }
    return null;
  }

  /* What to print under the add-on so the number is explainable. */
  function addonDetail(group, item, dims) {
    if (group.pricing === "width" && dims) {
      const i = pickIndex(item.widths_in, dims.w);
      if (i < 0) return "";
      // PRS printed this row twice at different prices; the higher is used
      return conflictAt(item, item.widths_in[i])
        ? `tabla ${item.widths_in[i]}" · mayor de 2 precios en la lista`
        : `tabla ${item.widths_in[i]}"`;
    }
    if (group.pricing === "per_foot" && item.basis !== "each" && dims) {
      const inches = item.basis === "height_ft" ? dims.h : dims.w;
      const ft = Math.ceil(inches / 12);
      return `${ft} pie${ft === 1 ? "" : "s"} de ${item.basis === "height_ft" ? "alto" : "ancho"}`;
    }
    return "";
  }

  /* Shaded-cell requirements.
     The extractor decides what a shading colour means per table (the same
     yellow is "clutch Large" on Roller pages and "bottomrail (Delfin)" on Axio
     pages) and emits a stable key plus PRS's own wording in
     table.requirement_legend. Everything the UI does with a requirement is
     driven from here -- an unknown key still renders a badge and still reaches
     the quote rather than disappearing. */
  const REQUIREMENTS = {
    clutch_large: {
      label: "clutch Large", cls: "clutch",
      cost: () => num(cfg.clutch.value),
    },
    motorization: {
      label: "motorización", cls: "motor",
      cost: () => 0,               // priced by the chosen motor, not a guess
    },
    bottomrail_delfin: {
      label: "bottomrail (Delfin) · sólo por pedido", cls: "order",
      cost: () => 0,
    },
    thin_fabric_smiles: {
      label: "tela delgada · puede presentar sonrisas", cls: "warn",
      cost: () => 0,
    },
    /* Horizontales. Yellow: the lift system works at its limit, cords wear
       fast and lifting is heavy -- PRS recommends splitting it in two or
       motorising. Red: neither manual nor motor can lift it, there is no
       warranty, and PRS recommends splitting it in two. Both are warranty
       conditions in PRS's words, so like motorisation they warn and do not
       block; red warns in the out-of-range colour. */
    capacity_limit: {
      label: "sistema al límite de su capacidad", cls: "warn",
      cost: () => 0,
      badge: "Sistema al límite de su capacidad · se recomienda dividir en dos o motorizar",
      quote: "Una o más medidas operan al <b>límite de capacidad del sistema</b>; "
           + "se recomienda dividirlas en dos o motorizarlas.",
    },
    exceeds_capacity: {
      label: "excede la capacidad del sistema", cls: "range",
      cost: () => 0,
      badge: "Excede la capacidad del sistema · sin garantía · se recomienda dividir en dos",
      quote: "Una o más medidas <b>exceden la capacidad del sistema</b> y no tienen "
           + "garantía de fábrica; se recomienda dividirlas en dos.",
    },
  };
  const reqInfo = key => key
    ? (REQUIREMENTS[key] || { label: key, cls: "warn", cost: () => 0 })
    : null;

  // ---- custom dropdowns ----
  function initCustomSelect(dropId, hiddenSel, onChange) {
    const drop = $(dropId);
    const trigger = drop.querySelector(".cs-trigger");
    const valueEl = drop.querySelector(".cs-value");
    const menu = drop.querySelector(".cs-menu");

    function open() {
      menu.hidden = false;
      drop.classList.add("open");
      document.addEventListener("click", outsideClick, true);
    }
    function close() {
      menu.hidden = true;
      drop.classList.remove("open");
      document.removeEventListener("click", outsideClick, true);
    }
    function outsideClick(e) {
      if (!drop.contains(e.target)) close();
    }
    trigger.addEventListener("click", e => {
      e.stopPropagation();
      drop.classList.contains("open") ? close() : open();
    });
    drop._setValue = function(val, label) {
      valueEl.textContent = label;
      hiddenSel.value = val;
      menu.querySelectorAll(".cs-option").forEach(o =>
        o.classList.toggle("selected", o.dataset.value === val));
    };
    drop._rebuild = function(opts) { // opts = [{value, label}]
      // sync hidden select so .value reads back correctly
      hiddenSel.innerHTML = opts.map(o =>
        `<option value="${o.value}">${o.label}</option>`).join("");
      menu.innerHTML = opts.map(o =>
        `<button class="cs-option" data-value="${o.value}" type="button">${o.label}</button>`
      ).join("");
      menu.querySelectorAll(".cs-option").forEach(btn => {
        btn.addEventListener("click", () => {
          drop._setValue(btn.dataset.value, btn.textContent);
          close();
          if (onChange) onChange(btn.dataset.value);
        });
      });
      if (opts.length) drop._setValue(opts[0].value, opts[0].label);
    };
    // static options (mount): wire existing buttons
    menu.querySelectorAll(".cs-option").forEach(btn => {
      btn.addEventListener("click", () => {
        drop._setValue(btn.dataset.value, btn.textContent);
        close();
        if (onChange) onChange(btn.dataset.value);
      });
    });
  }

  initCustomSelect("familyDrop", familySel, val => { familySel.value = val; onFamilyChange(); });
  initCustomSelect("ptSystemDrop", $("ptSystemSel"), () => compute());
  initCustomSelect("fabricDrop", fabricSel, val => { fabricSel.value = val; compute(); });
  initCustomSelect("mountDrop", mountSel, () => compute());
  initCustomSelect("motorDrop", $("motorSel"), val => {
    motor = val === "" ? null : MOTORS[+val];
    compute();
  });
  // remove native-select change listeners — custom dropdowns handle changes above

  let unit = "in";
  let marginMode = "pct";      // universal margin: "pct" or "fixed"
  let lineMarginMode = "pct";  // per-paño margin: "pct" or "fixed"
  let current = null;          // current computed line preview
  const lines = [];            // quote line items
  const panoAddons = [];       // complementos for the paño being configured
  const extraAddons = [];      // items that belong to no paño, listed under the quote
  let panoPicker = null, extraPicker = null;

  // ---------- helpers ----------
  const money = n => "$" + (n || 0).toLocaleString("en-US",
                      { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toIn = v => unit === "cm" ? v / 2.54 : v;

  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // round UP to the next listed size; returns index or -1 if over range
  function pickIndex(sortedVals, target) {
    for (let i = 0; i < sortedVals.length; i++)
      if (sortedVals[i] >= target - 1e-6) return i;
    return -1;
  }

  // ---------- populate selectors ----------
  /* Families in price-list order. The cortinas de tela tables are read after
     the rest of the list, so catalogue order alone would put them last. */
  function familyList() {
    const first = new Map();
    FABRICS.forEach(t => {
      if (!first.has(t.category) || t.page < first.get(t.category))
        first.set(t.category, t.page);
    });
    if (PT && !first.has(PT_FAMILY)) first.set(PT_FAMILY, PT.page);
    return [...first.keys()].sort((a, b) => first.get(a) - first.get(b));
  }
  function buildFamilies() {
    const fams = familyList();
    $("familyDrop")._rebuild(fams.map(f => ({ value: f, label: f })));
    familySel.value = fams[0] || "";
    onFamilyChange();
  }

  /* The fields and complementos that only some families have follow the
     family. Complementos already on the paño that belong to the other kind of
     product (a cenefa on what is now a curtain) are dropped, with a toast. */
  let familyApplies = null;
  function onFamilyChange() {
    const fam = familySel.value;
    const applies = appliesTo(fam);
    if (familyApplies !== null && applies !== familyApplies && panoAddons.length) {
      panoAddons.length = 0;
      toast("Se quitaron complementos que no aplican a esta familia");
    }
    familyApplies = applies;
    $("waysField").hidden = applies !== "drapery";
    $("ptFields").hidden = fam !== PT_FAMILY;
    if (applies !== "drapery") setWays(1);
    if (panoPicker) { panoPicker.setKinds(); panoPicker.render(); }
    buildFabrics();
  }

  function setWays(n) {
    draperyWays = n;
    [...$("waysSeg").children].forEach(b =>
      b.classList.toggle("active", +b.dataset.ways === n));
  }
  /* One PRS table often prices several fabrics that happen to cost the same
     ("Zakros 110” / Stratos 110” / Paros 110”"). They are separate products,
     so each gets its own entry and a quote names only the one chosen. The
     option value is "<table index>:<fabric index>". */
  function buildFabrics() {
    const opts = fabricOptions(familySel.value);
    $("fabricDrop")._rebuild(opts);
    fabricSel.value = opts[0]?.value || "";
    compute();
  }
  function fabricOptions(fam) {
    const opts = [];
    if (PT && fam === PT_FAMILY) {
      PT.telas.forEach((t, i) => opts.push({
        value: `pt:${i}`,
        label: `${t.name} · ${t.bolt_width_in}" · ${money(t.price_per_yard)}/yd` }));
    }
    CATALOG.forEach((t, ti) => {
      if (t.type !== "fabric_matrix" || t.category !== fam || !t.prices.length) return;
      (t.fabrics && t.fabrics.length ? t.fabrics : [t.name])
        .forEach((name, fi) => opts.push({ value: `${ti}:${fi}`, label: name }));
    });
    opts.sort((a, b) => a.label.localeCompare(b.label, "es"));
    return opts;
  }

  /* "12:3" -> the table and the single fabric selected within it. */
  function selectedFabric() {
    const parts = String(fabricSel.value || "").split(":");
    const table = parts[0] === "" ? null : CATALOG[+parts[0]];
    if (!table || table.type !== "fabric_matrix") return { table: null, name: "" };
    const list = table.fabrics && table.fabrics.length ? table.fabrics : [table.name];
    return { table, name: list[+(parts[1] || 0)] || list[0] };
  }

  // ---------- compute current preview ----------
  function compute() {
    current = null;
    reqBadges.innerHTML = "";
    if (PT && familySel.value === PT_FAMILY) return computePanelTrack();
    const { table, name: fabricName } = selectedFabric();
    const w = toIn(parseFloat(widthInp.value));
    const h = toIn(parseFloat(heightInp.value));
    const qty = Math.max(1, parseInt(qtyInp.value) || 1);
    // a two-way curtain is two one-way curtains of half the width each
    const ways = table && table.drapery ? draperyWays : 1;

    // covers the early-return paths below; re-run with the requirement once the
    // cell is known, so a shading caveat appears only when it applies
    renderFabricNotes(table, null, w);
    renderMotorNotice(false);
    $("priceAlert").hidden = true;
    $("ptInfo").textContent = "";

    if (!table || !w || !h) {
      lpValue.textContent = "—"; lpMeta.textContent = ""; addBtn.disabled = true;
      return;
    }

    const wi = pickIndex(table.widths_in, w / ways);
    const hi = pickIndex(table.heights_in, h);

    if (wi < 0 || hi < 0) {
      const maxW = Math.max(...table.widths_in);
      lpValue.textContent = "Fuera de rango";
      lpMeta.textContent = ways > 1
        ? `Máximo ${maxW * ways}" ancho total (${ways} paños de ${maxW}") × ${Math.max(...table.heights_in)}" alto`
        : `Máximo ${maxW}" ancho × ${Math.max(...table.heights_in)}" alto`;
      reqBadges.innerHTML = `<span class="badge range">⚠ Medida fuera de tabla · cotizar manualmente</span>`;
      addBtn.disabled = true;
      return;
    }

    if (table.prices[hi][wi] == null) {
      lpValue.textContent = "Consultar";
      lpMeta.textContent = "Celda sin precio en la lista";
      addBtn.disabled = true;
      return;
    }

    const checks = table.price_checks || [];
    const flagged = !!(checks[hi] && checks[hi][wi]);
    let priceRow = hi, next = -1;           // the row whose price is quoted
    if (flagged) {
      for (let k = hi + 1; k < table.heights_in.length; k++)
        if (table.prices[k][wi] != null && !(checks[k] && checks[k][wi])) { next = k; break; }
      const key = `${fabricSel.value}|${hi}|${wi}`;
      if (key !== priceChoiceKey) { priceChoiceKey = key; priceChoice = null; }
      if (priceChoice === "next" && next >= 0) priceRow = next;
      if (priceChoice === "next" && next < 0) priceChoice = null;
    } else {
      priceChoiceKey = null; priceChoice = null;
    }
    renderPriceAlert(flagged, table, hi, wi, next);
    const cellPrice = table.prices[priceRow][wi];
    const unitPrice = cellPrice * ways;

    const req = table.requirements[hi][wi];
    const needsMotor = req === "motorization";
    // only where PRS lists a motor for this family
    const motorOffered = needsMotor && motorsServe(table.category);
    // moving off a motorised cell must drop the motor, not carry it silently
    if (!motorOffered) clearMotor();
    renderMotorNotice(needsMotor, table, req, qty, motorOffered);

    // the size may have changed since a complemento was added
    repriceAddons(panoAddons, { w, h });
    if (panoPicker) { panoPicker.render(); panoPicker.refresh(); }

    const tableSize = `${table.widths_in[wi]}"×${table.heights_in[priceRow]}"`;
    current = {
      table, fabric: fabricName, category: table.category,
      reqWidth: table.widths_in[wi], reqHeight: table.heights_in[priceRow],
      askW: round1(w), askH: round1(h), qty, unitPrice, req,
      motor: motorOffered ? motor : null,
      addons: panoAddons.map(a => ({ ...a })),
      mount: mountSel.value, install: installChk.checked,
      lineMargin: num(lineMarginInp.value), lineMarginMode,
    };
    if (ways > 1) {
      current.ways = ways;
      current.tableLabel = `${ways} paños · tabla ${tableSize}`;
      current.detail = `Apertura a ${ways} vías · ${ways} paños de ${round1(w / ways)}"`;
    }
    // kept on the line so a saved quote shows which price was chosen
    if (flagged) current.priceChoice = priceChoice;

    const finalUnit = lineUnit(current) + motorUnit(current);
    lpValue.textContent = money(finalUnit);
    const bits = [`Tabla ${table.widths_in[wi]}" × ${table.heights_in[priceRow]}"`];
    if (ways > 1) bits.push(`${ways} paños de ${round1(w / ways)}" × ${money(cellPrice)}`);
    bits.push(`${qty} ud`);
    if (current.motor) bits.push(`tela ${money(unitPrice)} + motor ${money(current.motor.price)}`);
    bits.push(`${money(finalUnit * qty)} subtotal`);
    if (flagged && !priceChoice) bits.push("elige qué precio usar");
    lpMeta.textContent = bits.join(" · ");

    const info = reqInfo(req);
    // the motor notice says this far more loudly; a pill as well is just noise
    if (info && !needsMotor) addBadge(info.cls, info.badge || "Requiere " + info.label);
    renderFabricNotes(table, req, w);
    // PRS's requirement is a warranty condition, not a physical one: the paño
    // can be sold manual, it just loses its warranty. So warn loudly, but let
    // it through -- the notice above is what stops the motor being forgotten.
    // A price that may be a typo is different: nothing is added on it until a
    // price has been chosen.
    addBtn.disabled = flagged && !priceChoice;
  }

  function renderPriceAlert(show, table, hi, wi, next) {
    $("priceAlert").hidden = !show;
    if (!show) return;
    const w = table.widths_in[wi], h = table.heights_in[hi];
    const list = table.prices[hi][wi];
    const nextH = next >= 0 ? table.heights_in[next] : null;
    const nextP = next >= 0 ? table.prices[next][wi] : null;
    $("priceAlertWhy").textContent = `La lista PRS trae ${money(list)} para ${w}" × ${h}", `
      + (next >= 0
        ? `más que la medida siguiente (${w}" × ${nextH}": ${money(nextP)}). `
        : "muy por encima de las medidas vecinas. ")
      + "Probablemente es un error de la lista.";
    const a = $("priceChoiceList"), b = $("priceChoiceNext");
    a.textContent = `Precio de la lista · ${money(list)}`;
    b.textContent = next >= 0 ? `Precio de la medida siguiente (${nextH}") · ${money(nextP)}` : "";
    b.hidden = next < 0;
    a.classList.toggle("active", priceChoice === "list");
    b.classList.toggle("active", priceChoice === "next");
    $("priceAlertWarn").hidden = !!priceChoice;
  }

  /* A Panel Track paño: the rail from PRS's table (by width, for the chosen
     vías and canales) plus the fabric at PRS's price per yard. The yards are
     the quoter's figure -- the list gives the price per yard and the rule that
     each panel takes 2" of overlap, not a cutting formula -- so the paño cannot
     be added until they are entered. The rail column is picked the same way
     every table is (round up to the next listed width), and a blank cell is
     "Consultar", never the next column over. */
  function computePanelTrack() {
    renderFabricNotes(null, null, null);
    renderMotorNotice(false);
    clearMotor();
    const w = toIn(parseFloat(widthInp.value));
    const h = toIn(parseFloat(heightInp.value));
    const qty = Math.max(1, parseInt(qtyInp.value) || 1);
    const tela = PT.telas[+String(fabricSel.value).split(":")[1]];
    const rail = PT.rails[+$("ptSystemSel").value];
    // to the thousandth: the figure charged is the figure printed on the quote
    const yards = Math.round(parseFloat($("ptYards").value) * 1000) / 1000;
    const panels = parseInt($("ptPanels").value);
    const overlap = PT.overlap_per_panel_in || 0;
    const info = $("ptInfo");
    info.textContent = "";
    // PRS's rail note and sizing rule, shown on the panel like any table's notes
    const ptNotes = [PT.rail_includes ? `El riel incluye ${PT.rail_includes}.` : null,
                     ...(PT.notes || [])].filter(Boolean);
    $("fabricNotes").innerHTML = ptNotes.length
      ? `<ul>${ptNotes.map(n => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : "";

    $("priceAlert").hidden = true;

    const fail = (value, meta) => {
      lpValue.textContent = value; lpMeta.textContent = meta; addBtn.disabled = true;
    };
    if (!tela || !rail || !w || !h) return fail("—", "");
    if (!(panels > 0)) return fail("—", "Indica el número de paneles");

    /* Yardage guard rails. PRS gives no cutting formula, so the yards stay
       the quoter's figure, but geometry gives a floor no cut can beat: the
       fabric has to cover every panel, overlap included (area ÷ bolt width).
       Below that the paño is refused. The two standard cuts -- one length of
       fabric per panel, or the fabric turned (railroaded) when the height
       fits the bolt -- give a reference: under the cheaper one, or far over
       the dearer one, is flagged as a probable typo. No hems or waste are
       added, so real needs sit above the reference, never below the floor. */
    const bolt = tela.bolt_width_in;
    const panelW = w / panels + overlap, fabricW = w + overlap * panels;
    const minYards = Math.ceil(fabricW * h / (bolt * 36) * 100) / 100;
    const vertical = panels * Math.ceil(panelW / bolt) * h / 36;
    const railroad = h <= bolt ? fabricW / 36 : null;
    const lowRef = Math.ceil(Math.min(vertical, railroad ?? Infinity) * 100) / 100;
    const highRef = Math.ceil(Math.max(vertical, railroad ?? 0) * 100) / 100;
    info.textContent = `Cada panel: ${round1(panelW)}" de ancho `
      + `(${round1(w)}" ÷ ${panels}${overlap ? ` + ${overlap}" de traslape` : ""})`
      + ` · tela de ${bolt}" de ancho · referencia sin bastas: `
      + (lowRef === highRef ? `${lowRef} yd` : `${lowRef}–${highRef} yd`);

    const wi = pickIndex(rail.widths_in, w);
    if (wi < 0) {
      reqBadges.innerHTML = `<span class="badge range">⚠ Medida fuera de tabla · cotizar manualmente</span>`;
      return fail("Fuera de rango", `Máximo ${Math.max(...rail.widths_in)}" de ancho para este riel`);
    }
    const railPrice = rail.prices[wi];
    if (railPrice == null)
      return fail("Consultar", `Sin precio de riel ${railName(rail)} a ${rail.widths_in[wi]}"`);
    if (!(yards > 0)) return fail("—", "Ingresa las yardas de tela");
    if (yards < minYards) {
      reqBadges.innerHTML = `<span class="badge range">⚠ La tela no alcanza para estas medidas</span>`;
      return fail("Revisar yardas",
        `Con ${panels} paneles de ${round1(panelW)}" × ${round1(h)}" se necesitan al menos ${minYards} yd`);
    }
    if (yards < lowRef)
      addBadge("warn", `Menos yardas que el corte más corto (${lowRef} yd sin bastas) · verifica`);
    else if (yards > highRef * 2)
      addBadge("warn", `Yardas muy por encima de lo normal (${highRef} yd sin bastas) · verifica`);
    // PRS prints this rail twice at different prices; the higher is quoted
    const alt = conflictAt(rail, rail.widths_in[wi]);
    if (alt) addBadge("warn", `La lista PRS trae dos precios para este riel (${alt}) · se cotiza el mayor`);

    // to the cent, so the line and the quote total add up exactly
    const telaCost = Math.round(yards * tela.price_per_yard * 100) / 100;
    const unitPrice = Math.round((railPrice + telaCost) * 100) / 100;

    repriceAddons(panoAddons, { w, h });
    if (panoPicker) { panoPicker.render(); panoPicker.refresh(); }

    current = {
      kind: "panel_track", fabric: tela.name, category: PT.category,
      reqWidth: rail.widths_in[wi], reqHeight: null,
      askW: round1(w), askH: round1(h), qty, unitPrice, req: null, motor: null,
      addons: panoAddons.map(a => ({ ...a })),
      mount: mountSel.value, install: installChk.checked,
      lineMargin: num(lineMarginInp.value), lineMarginMode,
      tableLabel: `riel ${rail.widths_in[wi]}"`,
      // the client sees what is being built, not PRS's cost of each part
      detail: `Riel ${railName(rail)} · tela ${yards} yd`,
      pt: { ways: rail.ways, channels: rail.channels, railPrice,
            yards, pricePerYard: tela.price_per_yard, telaCost },
    };
    const finalUnit = lineUnit(current);
    lpValue.textContent = money(finalUnit);
    lpMeta.textContent = [
      `Riel ${railName(rail)} · tabla ${rail.widths_in[wi]}" ${money(railPrice)}`,
      `tela ${yards} yd × ${money(tela.price_per_yard)} = ${money(telaCost)}`,
      `${qty} ud`, `${money(finalUnit * qty)} subtotal`].join(" · ");
    addBtn.disabled = false;
  }

  const railName = r => `${r.ways} vía${r.ways > 1 ? "s" : ""} · ${r.channels} canales`;

  /* ---------- pricing a paño without the form (varios paños) ----------

     The bulk sheet prices dozens of paños at once, so it cannot drive the
     form. This is compute() and computePanelTrack() restated as a pure
     function of one paño's spec: the same lookups, the same rules, the same
     refusals, and a line built field for field as addLine() would store it.
     tests/verify.js holds the two to each other on every family -- if one
     moves, the other has to move with it.

     spec: { fab "ti:fi" | "pt:i", w, h (inches), qty, mount, install,
             ways, rail, panels, yards, motor (index), margin, marginMode,
             pc "list"|"next", pcKey, addons [{kind, idx, qty} |
             {kind:"personalizado", label, detail, price, qty}] }

     Returns { level: "ok"|"warn"|"error", msgs, line, value, meta, notes,
               flag, motorInfo, ptInfo, table }. `line` is null on error. */
  function priceSpec(spec) {
    const msgs = [];
    const res = { level: "ok", msgs, line: null, value: "—", meta: "", notes: [],
                  flag: null, motorInfo: null, ptInfo: "", table: null };
    const err = (text, value) => {
      msgs.push({ level: "error", text });
      res.level = "error";
      if (value) res.value = value;
      return res;
    };
    const warn = text => {
      msgs.push({ level: "warn", text });
      if (res.level === "ok") res.level = "warn";
    };
    const fab = String(spec.fab || "");
    const w = spec.w, h = spec.h;
    const qty = spec.qty;
    if (!fab) return err("Falta la tela");
    if (!(w > 0)) return err("Falta el ancho");
    if (!(h > 0)) return err("Falta el alto");
    if (!(qty >= 1) || qty !== Math.floor(qty)) return err("Cantidad inválida");
    const base = {
      mount: spec.mount || "Interior", install: !!spec.install,
      lineMargin: num(spec.margin), lineMarginMode: spec.marginMode === "fixed" ? "fixed" : "pct",
    };

    /* complementos, priced against this paño exactly as repriceAddons does */
    function addonsFor(family, dims) {
      const out = [];
      const applies = appliesTo(family);
      for (const a of spec.addons || []) {
        const q = Math.max(1, parseInt(a.qty) || 1);
        if (a.kind === CUSTOM_KIND) {
          out.push({ kind: CUSTOM_KIND, label: a.label, price: num(a.price), qty: q,
                     detail: a.detail || "" });
          continue;
        }
        const g = groupOf(a.kind), item = g && g.items[a.idx];
        if (!item) { err("Un complemento ya no existe en la lista"); return null; }
        if (g.scope !== "pano" || (g.applies_to || "shade") !== applies) {
          err(`«${item.label}» no aplica a ${family}`); return null;
        }
        const p = addonUnitPrice(g, item, dims);
        if (p == null) { err(`«${item.label}» no tiene precio para esta medida`); return null; }
        out.push({ kind: a.kind, label: item.label, price: p, qty: q,
                   detail: addonDetail(g, item, dims), ref: { kind: a.kind, idx: a.idx } });
      }
      return out;
    }

    if (fab.startsWith("pt:")) {
      const tela = PT && PT.telas[+fab.slice(3)];
      if (!tela) return err("Tela no encontrada");
      const rail = spec.rail == null || spec.rail === "" ? null : PT.rails[+spec.rail];
      if (!rail) return err("Elige el riel (vías · canales)");
      const yards = Math.round(parseFloat(spec.yards) * 1000) / 1000;
      const panels = parseInt(spec.panels);
      const overlap = PT.overlap_per_panel_in || 0;
      res.notes = [PT.rail_includes ? `El riel incluye ${PT.rail_includes}.` : null,
                   ...(PT.notes || [])].filter(Boolean);
      if (!(panels > 0)) return err("Indica el número de paneles");
      const bolt = tela.bolt_width_in;
      const panelW = w / panels + overlap, fabricW = w + overlap * panels;
      const minYards = Math.ceil(fabricW * h / (bolt * 36) * 100) / 100;
      const vertical = panels * Math.ceil(panelW / bolt) * h / 36;
      const railroad = h <= bolt ? fabricW / 36 : null;
      const lowRef = Math.ceil(Math.min(vertical, railroad ?? Infinity) * 100) / 100;
      const highRef = Math.ceil(Math.max(vertical, railroad ?? 0) * 100) / 100;
      res.ptInfo = `Cada panel: ${round1(panelW)}" de ancho `
        + `(${round1(w)}" ÷ ${panels}${overlap ? ` + ${overlap}" de traslape` : ""})`
        + ` · tela de ${bolt}" de ancho · referencia sin bastas: `
        + (lowRef === highRef ? `${lowRef} yd` : `${lowRef}–${highRef} yd`);
      const wi = pickIndex(rail.widths_in, w);
      if (wi < 0) return err(`Fuera de rango · máximo ${Math.max(...rail.widths_in)}" de ancho para este riel`,
                             "Fuera de rango");
      const railPrice = rail.prices[wi];
      if (railPrice == null)
        return err(`Sin precio de riel ${railName(rail)} a ${rail.widths_in[wi]}" · consultar`, "Consultar");
      if (!(yards > 0)) return err("Ingresa las yardas de tela");
      if (yards < minYards)
        return err(`La tela no alcanza: con ${panels} paneles de ${round1(panelW)}" × ${round1(h)}" se necesitan al menos ${minYards} yd`,
                   "Revisar yardas");
      if (yards < lowRef) warn(`Menos yardas que el corte más corto (${lowRef} yd sin bastas) · verifica`);
      else if (yards > highRef * 2) warn(`Yardas muy por encima de lo normal (${highRef} yd sin bastas) · verifica`);
      const alt = conflictAt(rail, rail.widths_in[wi]);
      if (alt) warn(`La lista PRS trae dos precios para este riel (${alt}) · se cotiza el mayor`);
      const telaCost = Math.round(yards * tela.price_per_yard * 100) / 100;
      const unitPrice = Math.round((railPrice + telaCost) * 100) / 100;
      const addons = addonsFor(PT.category, { w, h });
      if (!addons) return res;
      res.line = {
        kind: "panel_track", fabric: tela.name, category: PT.category,
        reqWidth: rail.widths_in[wi], reqHeight: null,
        askW: round1(w), askH: round1(h), qty, unitPrice, req: null, motor: null,
        addons, ...base,
        tableLabel: `riel ${rail.widths_in[wi]}"`,
        detail: `Riel ${railName(rail)} · tela ${yards} yd`,
        pt: { ways: rail.ways, channels: rail.channels, railPrice,
              yards, pricePerYard: tela.price_per_yard, telaCost },
      };
      res.meta = [`Riel ${railName(rail)} · tabla ${rail.widths_in[wi]}" ${money(railPrice)}`,
                  `tela ${yards} yd × ${money(tela.price_per_yard)} = ${money(telaCost)}`].join(" · ");
      return finish(res, spec);
    }

    const [ti, fi] = fab.split(":").map(Number);
    const table = CATALOG[ti];
    if (!table || table.type !== "fabric_matrix" || !table.prices.length) return err("Tela no encontrada");
    res.table = table;
    const names = table.fabrics && table.fabrics.length ? table.fabrics : [table.name];
    const fabricName = names[fi || 0] || names[0];
    const ways = table.drapery ? (spec.ways === 2 ? 2 : 1) : 1;
    res.notes = relevantNotes(table, null, w);

    const wi = pickIndex(table.widths_in, w / ways);
    const hi = pickIndex(table.heights_in, h);
    if (wi < 0 || hi < 0) {
      const maxW = Math.max(...table.widths_in), maxH = Math.max(...table.heights_in);
      return err(ways > 1
        ? `Fuera de rango · máximo ${maxW * ways}" ancho total (${ways} paños de ${maxW}") × ${maxH}" alto`
        : `Fuera de rango · máximo ${maxW}" ancho × ${maxH}" alto`, "Fuera de rango");
    }
    if (table.prices[hi][wi] == null) return err("Celda sin precio en la lista · consultar", "Consultar");

    const checks = table.price_checks || [];
    const flagged = !!(checks[hi] && checks[hi][wi]);
    let priceRow = hi, next = -1, choice = null;
    if (flagged) {
      for (let k = hi + 1; k < table.heights_in.length; k++)
        if (table.prices[k][wi] != null && !(checks[k] && checks[k][wi])) { next = k; break; }
      const key = `${fab}|${hi}|${wi}`;
      choice = spec.pcKey === key ? spec.pc || null : null;
      if (choice === "next" && next < 0) choice = null;
      if (choice === "next") priceRow = next;
      const listP = table.prices[hi][wi];
      res.flag = {
        key, choice, list: listP,
        next: next >= 0 ? table.prices[next][wi] : null,
        nextH: next >= 0 ? table.heights_in[next] : null,
        why: `La lista PRS trae ${money(listP)} para ${table.widths_in[wi]}" × ${table.heights_in[hi]}", `
          + (next >= 0
            ? `más que la medida siguiente (${table.widths_in[wi]}" × ${table.heights_in[next]}": ${money(table.prices[next][wi])}). `
            : "muy por encima de las medidas vecinas. ")
          + "Probablemente es un error de la lista.",
      };
    }
    const cellPrice = table.prices[priceRow][wi];
    const unitPrice = cellPrice * ways;
    const req = table.requirements[hi][wi];
    const needsMotor = req === "motorization";
    const motorOffered = needsMotor && motorsServe(table.category);
    const motorPick = motorOffered && spec.motor != null && spec.motor !== ""
      ? MOTORS[+spec.motor] || null : null;
    res.notes = relevantNotes(table, req, w).filter(n =>
      !(needsMotor && n === (table.requirement_legend || {})[req]));
    if (needsMotor) {
      res.motorInfo = { offered: motorOffered, why: (table.requirement_legend || {})[req] || "" };
      if (!motorOffered) warn(NO_MOTOR_WARN);
      else if (!motorPick) warn("Requiere motorización · " + MOTOR_WARN);
    }
    const info = reqInfo(req);
    if (info && !needsMotor) warn(info.badge || "Requiere " + info.label);

    const addons = addonsFor(table.category, { w, h });
    if (!addons) return res;

    const tableSize = `${table.widths_in[wi]}"×${table.heights_in[priceRow]}"`;
    const line = {
      fabric: fabricName, category: table.category,
      reqWidth: table.widths_in[wi], reqHeight: table.heights_in[priceRow],
      askW: round1(w), askH: round1(h), qty, unitPrice, req,
      motor: motorPick, addons, ...base,
    };
    if (ways > 1) {
      line.ways = ways;
      line.tableLabel = `${ways} paños · tabla ${tableSize}`;
      line.detail = `Apertura a ${ways} vías · ${ways} paños de ${round1(w / ways)}"`;
    }
    if (flagged) line.priceChoice = choice;
    const bits = [`Tabla ${table.widths_in[wi]}" × ${table.heights_in[priceRow]}"`];
    if (ways > 1) bits.push(`${ways} paños de ${round1(w / ways)}" × ${money(cellPrice)}`);
    if (line.motor) bits.push(`tela ${money(unitPrice)} + motor ${money(line.motor.price)}`);
    res.meta = bits.join(" · ");
    if (flagged && !choice) {
      res.line = null;
      return err("Precio a confirmar · elige qué precio usar", "Confirmar");
    }
    res.line = line;
    return finish(res, spec);
  }

  function finish(res, spec) {
    const unit = lineUnit(res.line) + motorUnit(res.line);
    res.value = money(unit);
    res.unit = unit;
    res.total = unit * res.line.qty;
    return res;
  }

  /* "p. 46: $43.64 · p. 79: $55.90" when the copies of a width-priced row
     disagree at this width, else null. */
  function conflictAt(item, width) {
    const c = item && item.price_conflict;
    if (!c) return null;
    const seen = c.copies.map(k => ({ page: k.page, p: k.prices[k.widths_in.indexOf(width)] }))
                         .filter(k => k.p != null);
    if (new Set(seen.map(k => k.p)).size < 2) return null;
    return seen.map(k => `p. ${k.page}: ${money(k.p)}`).join(" · ");
  }

  /* PRS's blanket cost disclaimer. True of every table at all times, so it
     tells the person quoting nothing about the paño in front of them. */
  const BOILERPLATE = /LOS COSTOS PUEDEN VARIAR/i;
  /* "Para garantizar la calidad ... no se recomienda fabricarlas fuera de las
     medidas establecidas en la tabla." The calculator already refuses any
     size outside the table, so on the panel it is boilerplate too. */
  const WITHIN_TABLE = /^Para garantizar la calidad/i;
  /* "Si la roller mide más de 108” de ancho, el alto máximo sería de 102”" */
  const WIDTH_RULE = /m[áa]s de\s*(\d+)\s*["”'']?\s*de ancho/i;

  /* Which of a table's notes actually bear on the current selection.

     A note that explains a shading colour only matters when this paño's cell
     carries that flag; a note conditioned on a width only matters past that
     width. Anything we cannot classify is kept -- dropping a caveat we do not
     understand is the failure we are trying to avoid. */
  function relevantNotes(table, req, widthIn) {
    if (!table) return [];
    const legend = table.requirement_legend || {};
    const explained = new Set(Object.values(legend));
    const active = req ? legend[req] : null;
    return (table.notes || []).filter(n => {
      if (BOILERPLATE.test(n) || WITHIN_TABLE.test(n)) return false;
      if (explained.has(n)) return n === active;
      const m = n.match(WIDTH_RULE);
      if (m) return widthIn != null && widthIn > parseFloat(m[1]);
      return true;
    });
  }

  /* The motorisation notice. Shown only when the chosen cell is shaded for it,
     and it gates "Agregar" until a motor is picked -- adding the paño with no
     motor is precisely the silent under-quote this replaces. */
  /* One picker component, used for the paño section and the project section.
     `dims()` returns the current paño's size for width/per-foot pricing, or
     null at job level where there is no paño to measure against. */
  function makeAddonPicker(prefix, kindsOf, store, dims, onChange) {
    let kinds = kindsOf(), kind = kinds[0], item = null;

    const kindDrop = $(prefix + "KindDrop"), itemDrop = $(prefix + "ItemDrop");
    const custom = $(prefix + "Custom");
    const qtyEl = $(prefix + "AddonQty"), listEl = $(prefix + "AddonList");

    function rebuildItems() {
      const isCustom = kind.kind === CUSTOM_KIND;
      custom.hidden = !isCustom;
      itemDrop.hidden = isCustom;
      // a catalogue item is named by what you pick; a custom one needs a name
      // typed in, so it takes the item picker's place in the row
      $(prefix + "CustomTitle").hidden = !isCustom;
      if (isCustom) { item = null; return; }
      const opts = kind.items.map((it, i) => {
        const p = addonUnitPrice(kind, it, dims());
        return { value: String(i),
                 label: p == null ? `${it.label} · —` : `${it.label} · ${money(p)}` };
      });
      itemDrop._rebuild(opts);
      item = kind.items[0] || null;
      itemDrop._setValue("0", opts[0] ? opts[0].label : "Ítem");
    }

    initCustomSelect(prefix + "KindDrop", $(prefix + "KindSel"), val => {
      kind = kinds.find(k => k.kind === val) || kinds[0];
      rebuildItems();
    });
    initCustomSelect(prefix + "ItemDrop", $(prefix + "ItemSel"), val => {
      item = kind.items[+val] || null;
    });
    // the kinds on offer depend on the family (shade or cortina de tela)
    function setKinds() {
      kinds = kindsOf();
      kind = kinds[0];
      kindDrop._rebuild(kinds.map(k => ({ value: k.kind, label: k.label })));
      kindDrop._setValue(kinds[0].kind, kinds[0].label);
      rebuildItems();
    }
    kindDrop._rebuild(kinds.map(k => ({ value: k.kind, label: k.label })));
    kindDrop._setValue(kinds[0].kind, kinds[0].label);

    $(prefix + "AddonAdd").addEventListener("click", () => {
      const qty = Math.max(1, parseInt(qtyEl.value) || 1);
      let entry = null;
      if (kind.kind === CUSTOM_KIND) {
        const name = $(prefix + "CustomTitle").value.trim();
        const desc = $(prefix + "CustomDesc").value.trim();
        const price = num($(prefix + "CustomPrice").value);
        if (!name) return toast("Escribe el nombre del complemento");
        entry = { kind: CUSTOM_KIND, label: name, price, qty, detail: desc };
        $(prefix + "CustomTitle").value = "";
        $(prefix + "CustomDesc").value = "";
        $(prefix + "CustomPrice").value = "";
      } else {
        if (!item) return;
        const price = addonUnitPrice(kind, item, dims());
        if (price == null)
          return toast("Ese ítem no tiene precio para esta medida");
        // keep the source so a later size change can re-price it
        entry = { kind: kind.kind, label: item.label, price, qty,
                  detail: addonDetail(kind, item, dims()),
                  ref: { kind: kind.kind, idx: kind.items.indexOf(item) } };
      }
      store.push(entry);
      qtyEl.value = "1";
      render();
      onChange();
    });

    function render() {
      listEl.innerHTML = store.map((a, i) => `
        <li>
          <span class="ad-name">${escapeHtml(a.label)}</span>
          ${a.detail ? `<span class="ad-detail">${escapeHtml(a.detail)}</span>` : ""}
          <span class="ad-price">${a.qty > 1 ? a.qty + " × " : ""}${money(a.price)}</span>
          <button class="ad-del" data-i="${i}" type="button" title="Quitar">×</button>
        </li>`).join("");
    }

    listEl.addEventListener("click", e => {
      const b = e.target.closest ? e.target.closest(".ad-del") : null;
      if (!b) return;
      store.splice(+b.dataset.i, 1);
      render();
      onChange();
    });

    rebuildItems();
    return { render, refresh: rebuildItems, setKinds };
  }

  const addonsTotal = list =>
    (list || []).reduce((s, a) => s + a.price * a.qty, 0);

  /* Width- and foot-priced add-ons depend on the paño's size, so changing the
     size after adding one has to re-price it rather than leave a stale figure. */
  function repriceAddons(list, dims) {
    let dropped = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      if (!a.ref) continue;                       // custom or flat, nothing to do
      const g = groupOf(a.ref.kind);
      if (!g || g.pricing === "flat") continue;
      const item = g.items[a.ref.idx];
      const p = addonUnitPrice(g, item, dims);
      if (p == null) { list.splice(i, 1); dropped++; continue; }
      a.price = p;
      a.detail = addonDetail(g, item, dims);
    }
    if (dropped) toast("Se quitó un complemento sin precio para esta medida");
    return dropped;
  }

  function clearMotor() {
    motor = null;
    if ($("motorSel")) $("motorSel").value = "";
    const drop = $("motorDrop");
    if (drop && drop._setValue) drop._setValue("", "Elegir motor");
  }

  function renderMotorNotice(required, table, req, qty, offered = true) {
    const box = $("motorNotice");
    if (!box) return;
    box.hidden = !required;
    // note this never clears the selection: compute() runs it once defensively
    // before the cell is known, and clearing there would discard the motor the
    // user just picked (choosing one re-enters compute)
    if (!required) return;

    // PRS's own sentence, so the reason comes from the price list not from us
    $("motorWhy").textContent = (table.requirement_legend || {})[req] || "";

    // a family PRS lists no motor for still gets the warning, but no picker
    $("motorField").hidden = !offered;
    if (!offered) {
      $("motorTotal").hidden = true;
      $("motorWarn").hidden = false;
      $("motorWarn").textContent = NO_MOTOR_WARN;
      return;
    }
    $("motorWarn").textContent = MOTOR_WARN;

    const chosen = motor;
    $("motorTotal").hidden = !chosen;
    $("motorWarn").hidden = !!chosen;
    if (chosen) {
      $("motorTotalValue").textContent = money(chosen.price * qty);
      $("motorTotalSub").textContent = qty > 1
        ? `${money(chosen.price)} × ${qty} ud` : "por paño";
    }
  }

  function renderFabricNotes(table, req, widthIn) {
    const el = $("fabricNotes");
    if (!el) return;
    let ns = relevantNotes(table, req, widthIn);
    // the motor notice already prints this sentence in full, prominently
    if (req === "motorization" && table) {
      const shown = (table.requirement_legend || {})[req];
      ns = ns.filter(n => n !== shown);
    }
    el.innerHTML = ns.length
      ? `<ul>${ns.map(n => `<li>${escapeHtml(n)}</li>`).join("")}</ul>` : "";
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }
  const round1 = n => Math.round(n * 10) / 10;
  function addBadge(cls, txt) {
    reqBadges.insertAdjacentHTML("beforeend", `<span class="badge ${cls}">● ${txt}</span>`);
  }

  // ---------- quote lines ----------
  /* What a line was priced from. Lines that predate panel track and two-way
     curtains (and drafts saved before them) carry no label of their own and
     read exactly as they always did. */
  const sizeLabel = l => l.tableLabel || `tabla ${l.reqWidth}"×${l.reqHeight}"`;

  function addLine() {
    if (!current) return;
    /* The table the paño was priced from is not part of the paño: nothing
       reads it once the line exists, it is hundreds of kilobytes of price
       matrix, and it would ride along into every saved draft. */
    const { table, ...line } = current;
    lines.push(line);
    lineMarginInp.value = "0";
    // the next panel track measures its own fabric
    $("ptYards").value = "";
    // the next paño must choose its own motor and complementos, not inherit
    clearMotor();
    panoAddons.length = 0;
    if (panoPicker) panoPicker.render();
    renderQuote();
    toast("Paño agregado a la cotización");
  }

  /* Extra items sit after the paños, as plain rows. */
  function extraRows() {
    return extraAddons.map((a, i) => `<tr class="qd-extra">
      <td class="cell-desc">
        <div class="desc-main">${escapeHtml(a.label)}</div>
        ${a.detail ? `<div class="desc-sub">${escapeHtml(a.detail)}</div>` : ""}
      </td>
      <td data-label="Medida">—</td>
      <td class="num" data-label="Cant.">${a.qty}</td>
      <td class="num" data-label="P. unit.">${money(a.price)}</td>
      <td class="num" data-label="Total">${money(a.price * a.qty)}</td>
      <td class="act"><button class="extra-del" data-i="${i}" title="Quitar">×</button></td>
    </tr>`).join("");
  }

  /* The motor's own line, tucked under the paño it drives. It carries no
     remove button on purpose: it is not free-standing, it belongs to that paño
     and goes when the paño goes -- and on a shaded cell PRS will not warrant
     the paño without it, so it is not the client's to drop. */
  function motorRow(l) {
    if (!l.motor) return "";
    return `<tr class="qd-sub">
      <td class="cell-desc">
        <div class="desc-main">Motorización · ${escapeHtml(l.motor.label)}</div>
        <div class="desc-sub">para ${escapeHtml(l.fabric)} ${l.askW}×${l.askH}</div>
      </td>
      <td data-label="Medida">—</td>
      <td class="num" data-label="Cant.">${l.qty}</td>
      <td class="num" data-label="P. unit.">${money(motorUnit(l))}</td>
      <td class="num" data-label="Total">${money(motorUnit(l) * l.qty)}</td>
      <td class="act"></td>
    </tr>`;
  }

  function renderQuote() {
    const body = $("qdItems");
    if (!lines.length && !extraAddons.length) {
      body.innerHTML = `<tr class="qd-empty"><td colspan="6">Aún no has agregado paños a la cotización.</td></tr>`;
    } else {
      body.innerHTML = lines.map((l, idx) => {
        const tags = [];
        const info = reqInfo(l.req);
        if (info) tags.push(`<span class="tag ${info.cls}">${escapeHtml(info.label)}</span>`);
        if (l.install) tags.push(`<span class="tag motor">instalación</span>`);
        // data-label drives the stacked card layout on narrow screens, where
        // the header row is hidden and each cell prints its own label
        return `<tr>
          <td class="cell-desc">
            <div class="desc-main">${l.fabric}</div>
            <div class="desc-sub">${l.category} · ${l.mount} ${tags.join(" ")}</div>
            ${l.detail ? `<div class="desc-sub">${escapeHtml(l.detail)}</div>` : ""}
            ${(l.addons || []).map(a => `<div class="desc-addon">${escapeHtml(a.label)}${
              a.detail ? ` <span class="desc-sub">(${escapeHtml(a.detail)})</span>` : ""}
              · ${a.qty > 1 ? a.qty + " × " : ""}<b>${money(a.price)}</b></div>`).join("")}
          </td>
          <td data-label="Medida">${l.askW}×${l.askH}<div class="desc-sub">${sizeLabel(l)}</div></td>
          <td class="num" data-label="Cant.">${l.qty}</td>
          <td class="num" data-label="P. unit.">${money(lineUnit(l))}</td>
          <td class="num" data-label="Total">${money(lineUnit(l) * l.qty)}</td>
          <td class="act"><button class="row-del" data-i="${idx}" title="Quitar">×</button></td>
        </tr>${motorRow(l)}`;
      }).join("") + extraRows();
    }
    computeTotals();
  }

  /* The motor is quoted on its own line. Folded into the paño's unit price it
     was invisible to the client reading the quote -- a note under the
     description said which motor, but the number was buried in a single
     figure, so nobody could see what the motorisation cost or compare it.
     Splitting it changes no arithmetic: the paño keeps everything except the
     motor, the motor carries the margin the paño would have applied to it, and
     the two lines still add up to the one that was there before. */

  // the paño itself: fabric, requirement, complementos, installation -- no motor
  function lineUnit(l) {
    let p = l.unitPrice;
    const info = reqInfo(l.req);
    if (info) p += info.cost();
    p += addonsTotal(l.addons);               // complementos, per paño
    if (l.install) p += num(cfg.install.value);
    return withLineMargin(p, l, true);
  }

  // the motor driving that paño, one per paño, at the same margin
  function motorUnit(l) {
    return l.motor ? withLineMargin(l.motor.price, l, false) : 0;
  }

  /* A percentage margin is a rate, so it applies to each line and the split is
     exact. A fixed one is a lump sum on the paño, which cannot be split
     without inventing a rule -- it rides with the paño and the motor takes
     none of it. Either way the two lines total what the single line did. */
  function withLineMargin(p, l, carriesFixed) {
    if (!(l.lineMargin > 0)) return p;
    if (l.lineMarginMode === "fixed") return carriesFixed ? p + l.lineMargin : p;
    return p + p * l.lineMargin / 100;
  }

  // what one quote line is worth in total, motor included
  const lineTotal = l => (lineUnit(l) + motorUnit(l)) * l.qty;
  const num = v => parseFloat(v) || 0;

  function computeTotals() {
    let subtotal = lines.reduce((s, l) => s + lineTotal(l), 0)
                 + addonsTotal(extraAddons);
    const marginVal = num(cfg.margin.value);
    const margin = marginMode === "fixed" ? marginVal : subtotal * marginVal / 100;
    const taxPct = num(cfg.tax.value);
    const taxable = subtotal + margin;
    const tax = taxable * taxPct / 100;
    const total = taxable + tax;

    $("qdSubtotal").textContent = money(subtotal);
    $("qdMarginRow").hidden = marginVal <= 0;
    $("qdMargin").textContent = money(margin);
    $("qdTaxLabel").textContent = `ITBMS (${taxPct}%)`;
    $("qdTax").textContent = money(tax);
    $("qdTotal").textContent = money(total);

    renderNotes();
    saveDraft();
    setExported(false);      // the quote moved, so it is no longer a finished one
  }

  /* The quote goes to the client, so it carries only what the client needs to
     know. PRS's own sentences talk about shaded cells in a supplier price list
     and how to build a wide roller -- internal manufacturing language that has
     no place on a customer document. Those stay in the tool, on the fabric
     panel and in the motorisation notice, where the person quoting sees them. */
  function renderNotes() {
    const notes = [];
    // one bullet per distinct requirement actually present in the quote
    const seen = new Set();
    lines.forEach(l => {
      const info = reqInfo(l.req);
      if (!info || seen.has(l.req)) return;
      seen.add(l.req);
      notes.push(info.quote ||
        `Una o más medidas requieren <b>${escapeHtml(info.label)}</b>.`);
    });
    notes.push("Precios sujetos a verificación de medidas en sitio.");
    $("qdNotes").innerHTML = notes.length
      ? `<h4>Notas</h4><ul>${notes.map(n => `<li>${n}</li>`).join("")}</ul>` : "";
  }

  // ---------- header meta ----------
  function refreshMeta() {
    const d = new Date();
    $("qdNumber").textContent = "N.º " + d.getFullYear() + "-" +
      String(Math.floor(d.getTime() / 1000) % 100000).padStart(5, "0");
    $("qdDate").textContent = d.toLocaleDateString("es-PA",
      { day: "2-digit", month: "long", year: "numeric" });
    syncClient();
  }
  function syncClient() {
    $("qdClient").textContent = $("clientName").value.trim() || "—";
    $("qdProject").textContent = $("projectName").value.trim() || "—";
    saveDraft();
    setExported(false);
  }

  // ---------- exports ----------
  function quoteText() {
    const L = [];
    L.push("EDECORATION S.A. — COTIZACIÓN");
    L.push($("qdNumber").textContent + "  ·  " + $("qdDate").textContent);
    L.push("Cliente: " + $("qdClient").textContent);
    L.push("Proyecto: " + $("qdProject").textContent);
    L.push("".padEnd(56, "─"));
    lines.forEach(l => {
      L.push(`${l.qty} × ${l.fabric}  (${l.askW}×${l.askH} → ${sizeLabel(l)})`);
      if (l.detail) L.push(`    ${l.detail}`);
      const extras = [];
      const info = reqInfo(l.req);
      if (info) extras.push(info.label);
      (l.addons || []).forEach(a => extras.push(
        `${a.label}${a.qty > 1 ? ` x${a.qty}` : ""} ${money(a.price)}`));
      if (l.install) extras.push("instalación");
      if (extras.length) L.push("    + " + extras.join(", "));
      L.push("    " + money(lineUnit(l)) + " c/u   =   " + money(lineUnit(l) * l.qty));
      if (l.motor) {
        L.push(`  Motorización · ${l.motor.label}`);
        L.push("    " + money(motorUnit(l)) + " c/u   =   " + money(motorUnit(l) * l.qty));
      }
    });
    if (extraAddons.length) {
      L.push("");
      L.push("Ítems adicionales:");
      extraAddons.forEach(a => L.push(
        `  ${a.qty} × ${a.label}   =   ${money(a.price * a.qty)}`));
    }
    L.push("".padEnd(56, "─"));
    L.push("Subtotal:  " + $("qdSubtotal").textContent);
    if (!$("qdMarginRow").hidden) L.push("Margen:    " + $("qdMargin").textContent);
    L.push($("qdTaxLabel").textContent + ":  " + $("qdTax").textContent);
    L.push("TOTAL:     " + $("qdTotal").textContent);
    return L.join("\n");
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function fileBase() {
    const c = ($("clientName").value.trim() || "cotizacion").replace(/[^\w]+/g, "-").toLowerCase();
    return "edecoration-" + c;
  }

  /* A quote is as long as it needs to be. A long one used to be pasted onto a
     single A4 page at full height, so everything past that first page -- often
     the totals themselves -- was quietly cut off. The render now always covers
     the whole article and the PDF spreads it over as many pages as it takes. */
  const PAPER = "#fffefb";
  const A4 = { w: 210, h: 297, margin: 10, foot: 8 };    // mm

  /* Browsers cap how large a canvas may be, and past the cap the render comes
     back short or blank -- its own way of losing the tail of a long quote. So
     the quote is rendered at 2x while it fits and stepped down when it does
     not: a softer PDF, but a whole one. 16000 is just inside the 16384-per-side
     limit Safari and Chrome share; the area cap sits far below Chrome's own so
     that phones, which are stingier, keep some headroom. Around 150 line items
     the step-down starts, and quality falls away slowly from there. */
  const MAX_SIDE = 16000, MAX_AREA = 80e6;
  function renderScale(el) {
    // the bounding rect, not scrollHeight: this is the box html2canvas sizes
    // its canvas from, and on a long quote the two do not always agree
    const r = el.getBoundingClientRect();
    const w = Math.ceil(r.width), h = Math.ceil(r.height);
    return Math.min(2, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
  }

  /* Renders the quote at the fixed export width (see calculator.css) and hands
     the settled element to the job, so measuring and rendering both see the
     layout that is actually going into the file. */
  async function withExportLayout(job) {
    const el = $("quoteDoc");
    el.classList.add("exporting");
    // a webfont still swapping in re-wraps the table underneath us, and then
    // what gets drawn is not what was measured
    try { await document.fonts.ready; } catch (e) { /* older browser: carry on */ }
    el.getBoundingClientRect();                  // settle the layout before measuring
    try { return await job(el); }
    finally { el.classList.remove("exporting"); }
  }

  /* Draws the quote and, if the result overshot the cap, draws it once more at
     a scale corrected against the canvas actually produced. The overshoot is
     not cosmetic: past the browser's hard limit a canvas comes back blank, and
     a blank render is a quote that downloads with nothing on it. */
  async function masterCanvas(el) {
    let scale = renderScale(el);
    let canvas = await canvasOfQuote(el, scale);
    const over = Math.max(canvas.width, canvas.height) / MAX_SIDE;
    if (over > 1) canvas = await canvasOfQuote(el, scale / over * 0.995);
    return canvas;
  }

  async function canvasOfQuote(el, scale) {
    return html2canvas(el, {
      scale, backgroundColor: PAPER, useCORS: true, logging: false,
      // html2canvas re-renders the page into a window of this size; left at the
      // real viewport, an article taller than the screen can come back clipped
      windowWidth: document.documentElement.clientWidth,
      windowHeight: Math.max(document.documentElement.clientHeight,
                             el.scrollHeight + 240),
    });
  }

  /* Heights, in canvas px, where the document may be cut. Cutting anywhere else
     is what leaves half a row at the foot of one page and half at the head of
     the next, so the candidates are the bottoms of the blocks the quote is made
     of: header, client band, table heading, each row. Notas, totals and the
     footer are deliberately absent -- they close the document together, and a
     page break between the total and the phone numbers under it helps nobody. */
  function breakPoints(el, canvas) {
    const box = el.getBoundingClientRect();
    const k = canvas.height / box.height;      // derived from the render itself
    const ys = new Set();
    el.querySelectorAll(".qd-head, .qd-client, .qd-table thead, #qdItems tr")
      .forEach(p => {
        // a motor line belongs with the paño above it; a break in between
        // would strand the motorisation at the top of the next page
        const next = p.nextElementSibling;
        if (next && next.classList.contains("qd-sub")) return;
        const y = Math.round((p.getBoundingClientRect().bottom - box.top) * k);
        if (y > 0) ys.add(y);
      });
    return [...ys].sort((a, b) => a - b);
  }

  /* The band to reprint at the top of a continuation page, in canvas px: a page
     of rows under no column headings reads as a column of loose numbers, so the
     table heading repeats on every page that carries rows. */
  function headBand(el, canvas) {
    const outer = el.getBoundingClientRect();
    const k = canvas.height / outer.height;
    const at = e => e && e.getBoundingClientRect();
    const head = at(el.querySelector(".qd-table thead"));
    const rows = at($("qdItems"));
    if (!head || !rows) return { y: 0, h: 0, until: 0 };
    return { y: Math.round((head.top - outer.top) * k),
             h: Math.round(head.height * k),
             until: Math.round((rows.bottom - outer.top) * k) };
  }

  /* Slice the render into pages: every page takes as much as it can hold and
     ends at the last break point that still fits. A single block taller than a
     whole page has nowhere to break and is cut at the page edge -- the one case
     left, and one no quote row reaches. */
  function pageSlices(total, pageH, points, band) {
    const slices = [];
    for (let y = 0; y < total;) {
      const head = y > 0 && y < band.until ? band.h : 0;   // never on page one
      const room = pageH - head;
      if (total - y <= room) { slices.push({ y, h: total - y, head }); break; }
      const limit = y + room;
      let cut = 0;
      for (const p of points) {
        if (p > limit) break;
        if (p > y) cut = p;
      }
      if (cut <= y) cut = limit;
      slices.push({ y, h: cut - y, head });
      y = cut;
    }
    return slices;
  }

  function guardEmpty() {
    if (!lines.length) { toast("Agrega al menos un paño primero"); return true; }
    return false;
  }

  async function exportImg() {
    const canvas = await withExportLayout(masterCanvas);
    await new Promise(done => canvas.toBlob(b => {
      if (b) { download(b, fileBase() + ".png"); toast("Imagen descargada"); }
      else toast("Cotización muy larga para una imagen · descarga el PDF");
      done();
    }));
  }

  async function exportPdf() {
    const { canvas, band, points } = await withExportLayout(async el => {
      const canvas = await masterCanvas(el);
      // measured against the finished canvas, and while the export layout is
      // still applied -- the offsets mean nothing once the element springs
      // back to its on-screen width
      return { canvas, band: headBand(el, canvas),
               points: breakPoints(el, canvas).concat(canvas.height) };
    });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");

    const w = A4.w - A4.margin * 2;                      // printable width, mm
    const pxPerMm = canvas.width / w;
    const pageH = Math.floor((A4.h - A4.margin * 2 - A4.foot) * pxPerMm);
    const slices = pageSlices(canvas.height, pageH, points, band);

    const page = document.createElement("canvas");
    const ctx = page.getContext("2d");
    page.width = canvas.width;
    slices.forEach((s, i) => {
      if (i) pdf.addPage();
      const total = s.head + s.h;
      page.height = total;                               // also clears the canvas
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, page.width, total);
      if (s.head)
        ctx.drawImage(canvas, 0, band.y, canvas.width, band.h,
                              0, 0, canvas.width, band.h);
      ctx.drawImage(canvas, 0, s.y, canvas.width, s.h, 0, s.head, canvas.width, s.h);
      pdf.addImage(page.toDataURL("image/png"), "PNG",
                   A4.margin, A4.margin, w, total / pxPerMm, "p" + i, "FAST");
      if (slices.length > 1) {
        pdf.setFontSize(8);
        pdf.setTextColor(150);
        pdf.text(`Página ${i + 1} de ${slices.length}`, A4.w / 2, A4.h - 6,
                 { align: "center" });
      }
    });
    pdf.save(fileBase() + ".pdf");
    toast(slices.length > 1 ? `PDF descargado · ${slices.length} páginas`
                            : "PDF descargado");
  }

  function exportTxt() {
    download(new Blob([quoteText()], { type: "text/plain" }), fileBase() + ".txt");
    toast("Texto descargado");
  }

  /* Rendering a long quote takes a moment; without this a second click starts a
     second render on top of the first. */
  let exporting = false;
  async function runExport(job) {
    if (exporting || guardEmpty()) return;
    exporting = true;
    $("exportBtns").classList.add("busy");
    try { await job(); setExported(true); }
    catch (err) { console.error(err); toast("No se pudo generar la descarga"); }
    finally { exporting = false; $("exportBtns").classList.remove("busy"); }
  }

  // ---------- draft ----------

  /* The quote lived in memory and nowhere else, so a refresh, a flat battery
     or a stray ⌘W took the afternoon's work with it. It is now written to this
     browser after every change -- the whole quote, not a summary, so reopening
     the tab picks the work up mid-sentence. Deliberately local: a draft is not
     a filed quote, and it has no business travelling anywhere. */
  const DRAFT_KEY = "edecoration.cotizador.draft.v1";

  function setMarginMode(mode) {
    marginMode = mode;
    [...$("marginModeSeg").children].forEach(b =>
      b.classList.toggle("active", b.dataset.mode === mode));
  }

  function draftState() {
    return {
      meta: { number: $("qdNumber").textContent, date: $("qdDate").textContent },
      client: $("clientName").value, project: $("projectName").value,
      lines, extras: extraAddons,
      cfg: { tax: cfg.tax.value, clutch: cfg.clutch.value,
             install: cfg.install.value, margin: cfg.margin.value },
      marginMode,
    };
  }

  /* Writing is debounced because this runs on every keystroke in the settings;
     pagehide flushes it, so a tab closed inside that window still keeps its
     work. Storage can refuse -- a private window, a full disk -- and that is
     survivable: quoting carries on, only the safety net is missing. */
  let draftTimer = null;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, 300);
  }
  function writeDraft() {
    clearTimeout(draftTimer);
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState())); }
    catch (err) { /* nothing to be done, and nothing worth interrupting for */ }
  }

  function restoreDraft() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); }
    catch (err) { return false; }
    if (!d) return false;

    /* The Ajustes are how this business quotes rather than part of any one
       document, so they come back whether or not there is a quote to come back
       to -- otherwise ITBMS and instalación silently fall to zero the first
       time the tool is opened after finishing a quote. */
    if (d.cfg) {
      cfg.tax.value = d.cfg.tax; cfg.clutch.value = d.cfg.clutch;
      cfg.install.value = d.cfg.install; cfg.margin.value = d.cfg.margin;
    }
    if (d.marginMode) setMarginMode(d.marginMode);

    const savedLines = d.lines || [], savedExtras = d.extras || [];
    if (!savedLines.length && !savedExtras.length) { renderQuote(); return false; }

    lines.length = 0; savedLines.forEach(l => lines.push(l));
    extraAddons.length = 0; savedExtras.forEach(a => extraAddons.push(a));
    $("clientName").value = d.client || "";
    $("projectName").value = d.project || "";
    /* A restored draft keeps the number it was issued. Reopening a tab is the
       same quote, and renumbering it would quietly make two documents out of
       one -- the client has the first one in their inbox. */
    if (d.meta && d.meta.number) {
      $("qdNumber").textContent = d.meta.number;
      $("qdDate").textContent = d.meta.date;
    }
    if (extraPicker) extraPicker.render();
    renderQuote();
    toast("Cotización recuperada");
    return true;
  }

  // ---------- starting over ----------

  /* An export is the moment a quote is finished, and the moment starting the
     next one stops being an afterthought -- so that is when this button steps
     forward. Touch the quote again and it steps back: there is nothing
     finished to move on from. The same flag decides whether clearing has to
     ask first, since a quote already downloaded has nothing left to lose. */
  let exported = false;
  function setExported(on) {
    if (exported === on) return;
    exported = on;
    $("newQuote").classList.toggle("cta", on);
  }

  function newQuote() {
    if ((lines.length || extraAddons.length) && !exported &&
        !confirm("Se borrará la cotización actual, que aún no has descargado. ¿Empezar una nueva?"))
      return;
    lines.length = 0;
    extraAddons.length = 0;
    panoAddons.length = 0;
    if (panoPicker) panoPicker.render();
    if (extraPicker) extraPicker.render();
    $("clientName").value = "";
    $("projectName").value = "";
    lineMarginInp.value = "0";
    clearMotor();
    // the Ajustes stay put: ITBMS, margin and installation are how this
    // business quotes, not part of the document being cleared
    refreshMeta();
    renderQuote();
    writeDraft();
    // the varios paños holds rows for this quote; a new quote starts it clean
    emit("cotizador:newquote");
    toast("Cotización nueva");
  }

  // the node test harness has no events to dispatch; the page always does
  function emit(name) {
    if (typeof CustomEvent === "function" && document.dispatchEvent)
      document.dispatchEvent(new CustomEvent(name));
  }

  // ---------- events ----------
  [widthInp, heightInp, qtyInp, mountSel, installChk, lineMarginInp].forEach(el =>
    el.addEventListener("input", compute));
  Object.values(cfg).forEach(el => el.addEventListener("input", () => { renderQuote(); }));
  $("unitSeg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    unit = b.dataset.unit;
    [...$("unitSeg").children].forEach(x => x.classList.toggle("active", x === b));
    $("wUnit").textContent = $("hUnit").textContent = "(" + unit + ")";
    compute();
  });
  $("marginModeSeg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    setMarginMode(b.dataset.mode);
    computeTotals();
  });
  $("priceChoice").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    priceChoice = b.dataset.choice;
    compute();
  });
  $("waysSeg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    setWays(+b.dataset.ways);
    compute();
  });
  ["ptYards", "ptPanels"].forEach(id => $(id).addEventListener("input", compute));
  $("lineMarginSeg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    lineMarginMode = b.dataset.mode;
    [...$("lineMarginSeg").children].forEach(x => x.classList.toggle("active", x === b));
    compute();
  });
  // The custom dropdown above drives selection; this keeps the underlying
  // <select> authoritative too, so the field still works if it is set directly.
  $("motorSel").addEventListener("change", e => {
    const i = e.target.value;
    motor = i === "" ? null : MOTORS[+i];
    // keep the visible trigger in step; _setValue does not re-fire change
    const drop = $("motorDrop");
    if (drop && drop._setValue) {
      drop._setValue(i, motor ? `${motor.label} · ${money(motor.price)}`
                              : "Elegir motor");
    }
    compute();
  });
  addBtn.addEventListener("click", addLine);
  $("qdItems").addEventListener("click", e => {
    const row = e.target.closest(".row-del");
    if (row) { lines.splice(+row.dataset.i, 1); renderQuote(); return; }
    const extra = e.target.closest(".extra-del");
    if (extra) {
      extraAddons.splice(+extra.dataset.i, 1);
      if (extraPicker) extraPicker.render();
      renderQuote();
    }
  });
  ["clientName", "projectName"].forEach(id => $(id).addEventListener("input", syncClient));
  $("settingsToggle").addEventListener("click", () =>
    $("settingsPanel").hidden = !$("settingsPanel").hidden);
  $("newQuote").addEventListener("click", newQuote);
  // a tab closed inside the debounce window should still keep its work
  addEventListener("pagehide", writeDraft);
  $("exportPdf").addEventListener("click", () => runExport(exportPdf));
  $("exportImg").addEventListener("click", () => runExport(exportImg));
  $("exportTxt").addEventListener("click", () => runExport(exportTxt));

  // ---------- init ----------
  if (!FABRICS.length) {
    document.querySelector(".config").innerHTML =
      "<p style='color:#9a2b2b'>No se pudo cargar la lista de precios (data/catalog.js).</p>";
    return;
  }
  // the motor list never changes, so build it once (needs money(), so not
  // alongside initCustomSelect above)
  if (MOTORS.length) {
    $("motorDrop")._rebuild(MOTORS.map((m, i) =>
      ({ value: String(i), label: `${m.label} · ${money(m.price)}` })));
    clearMotor();
  }
  // nor do the panel track systems: every vías × canales PRS prices
  if (PT) {
    $("ptSystemDrop")._rebuild(PT.rails.map((r, i) =>
      ({ value: String(i), label: railName(r) })));
  }
  // paño-level complementos price against the size currently entered; project
  // items have no paño to measure against, so their pickers get no dims
  panoPicker = makeAddonPicker("pano", () => kindsFor("pano", appliesTo(familySel.value)),
    panoAddons,
    () => {
      const w = toIn(parseFloat(widthInp.value));
      const h = toIn(parseFloat(heightInp.value));
      return (w && h) ? { w, h } : null;
    },
    () => compute());
  extraPicker = makeAddonPicker("extra", extraKinds, extraAddons,
    () => null, () => renderQuote());

  buildFamilies();
  refreshMeta();
  restoreDraft();      // after the pickers exist, so a restored quote can paint

  /* What "Varios paños" (bulk.js) needs from the calculator. It prices
     through priceSpec and adds through addLines, so every number it shows
     comes from this file's own rules, and it draws with this file's own
     dropdown so it looks like the rest of the panel. */
  window.CotizadorAPI = {
    CATALOG, MOTORS, PT, PT_FAMILY, CUSTOM_KIND,
    families: familyList, fabricOptions, priceSpec,
    motorsServe, appliesTo, isDraperyFamily, railName,
    kindsFor: fam => kindsFor("pano", appliesTo(fam)),
    groupOf, addonUnitPrice, addonDetail,
    lineUnit, motorUnit, lineTotal,
    money, escapeHtml, toast,
    getLines: () => lines,
    addLines(next) {
      next.forEach(l => lines.push(l));
      renderQuote();
    },
    customSelect: initCustomSelect,
  };
  emit("cotizador:ready");
})();
