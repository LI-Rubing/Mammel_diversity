/* animal cards */
const AnimalCards = (() => {
  const DATA_URL = "species.json";
  const DETAIL_URL = "species_detail.json";

  const IUCN_LABEL = {
    LC: "Least Concern", NT: "Near Threatened", VU: "Vulnerable", EN: "Endangered",
    CR: "Critically Endangered", EW: "Extinct in the Wild", EX: "Extinct",
    DD: "Data Deficient", NE: "Not Evaluated",
  };
  // DD / NE not on the ladder
  const SCALE = ["LC", "NT", "VU", "EN", "CR", "EW", "EX"];
  const CONTINENT_ORDER = ["North America", "South America", "Europe", "Africa", "Asia", "Oceania", "Antarctica"];
  let continentColors = {};
  const RANK_LABEL = {
    subclass: "Subclass", infraclass: "Infraclass", magnorder: "Magnorder", superorder: "Superorder",
    order: "Order", suborder: "Suborder", infraorder: "Infraorder", parvorder: "Parvorder",
    superfamily: "Superfamily", family: "Family", subfamily: "Subfamily", tribe: "Tribe",
    subtribe: "Subtribe", genus: "Genus", subgenus: "Subgenus",
  };

  // emoji, just for looks
  const ICON_BY_FAMILY = {
    Felidae: "🐈", Canidae: "🐕", Ursidae: "🐻", Mustelidae: "🦡", Procyonidae: "🦝",
    Phocidae: "🦭", Otariidae: "🦭", Odobenidae: "🦭",
    Delphinidae: "🐬", Phocoenidae: "🐬", Balaenidae: "🐋", Balaenopteridae: "🐋", Physeteridae: "🐋", Ziphiidae: "🐋",
    Giraffidae: "🦒", Hippopotamidae: "🦛", Equidae: "🐴", Rhinocerotidae: "🦏", Elephantidae: "🐘",
    Suidae: "🐗", Camelidae: "🐪", Cervidae: "🦌", Bovidae: "🐃",
    Macropodidae: "🦘", Phascolarctidae: "🐨", Leporidae: "🐇", Sciuridae: "🐿️", Castoridae: "🦫",
    Hominidae: "🦍", Hylobatidae: "🐒", Erinaceidae: "🦔", Bradypodidae: "🦥", Megalonychidae: "🦥",
  };
  const ICON_BY_ORDER = {
    Rodentia: "🐁", Chiroptera: "🦇", Eulipotyphla: "🦔", Primates: "🐒", Artiodactyla: "🦌", Carnivora: "🐺",
    Diprotodontia: "🦘", Didelphimorphia: "🦘", Dasyuromorphia: "🦘", Peramelemorphia: "🦘",
    Paucituberculata: "🦘", Microbiotheria: "🦘", Notoryctemorphia: "🦘",
    Lagomorpha: "🐇", Pilosa: "🦥", Scandentia: "🐿️", Perissodactyla: "🐴", Proboscidea: "🐘",
    Sirenia: "🌊", Monotremata: "🥚",
  };
  /* low = DD all safe, high = DD all threatened */
  const ASSESSED = new Set(["LC", "NT", "VU", "EN", "CR", "DD"]);
  const THREAT = new Set(["VU", "EN", "CR"]);
  const threatOf = sp => ({ a: +ASSESSED.has(sp.iucn), t: +THREAT.has(sp.iucn), d: +(sp.iucn === "DD") });
  const rangeOf = c => c.a ? { ...c, lo: c.t / c.a, hi: (c.t + c.d) / c.a } : null;
  // count a group, then get the two bounds
  function threatRange(list) {
    let assessed = 0;        // NE, EX, EW are left out
    let threatened = 0;
    let dataDeficient = 0;   // counted in: it could be threatened
    for (const sp of list) {
      if (ASSESSED.has(sp.iucn)) assessed++;
      if (THREAT.has(sp.iucn)) threatened++;
      if (sp.iucn === "DD") dataDeficient++;
    }
    return rangeOf({ a: assessed, t: threatened, d: dataDeficient });
  }
  const pc = v => Math.round(v * 100);
  const rangeText = r => !r ? "n/a" : pc(r.lo) === pc(r.hi) ? `${pc(r.lo)}%` : `${pc(r.lo)}–${pc(r.hi)}%`;
  const rangeTip = r => !r ? "No species with a verdict" :
    `${r.t} threatened + ${r.d} data-deficient, out of ${r.a} assessed species`;

  const iconOf = sp => ICON_BY_FAMILY[sp.family] || ICON_BY_ORDER[sp.order] || "🐾";

  let byCountry = new Map();
  let byContinentMap = new Map();
  let allList = [];
  let ready = false;
  let loadError = null;
  let loading = null;

  // for the little year chart
  const BIN = 10;
  let yearMin = 1758, yearMax = 2026, binStart = 1750, yearBins = [];

  let detailMap = null;
  let detailLoading = null;
  let detailError = null;

  let country = null;
  let query = "";
  let status = "";
  let openId = null;

  const $ = id => document.getElementById(id);

  /* data */

  function load() {
    if (loading) return loading;
    loading = fetch(DATA_URL)
      .then(r => { if (!r.ok) throw new Error(`${DATA_URL}: HTTP ${r.status}`); return r.json(); })
      .then(list => {
        allList = list;
        for (const sp of list) {
          for (const c of sp.countries) push(byCountry, c.name, { ...sp, uncertain: c.uncertain });
          for (const c of sp.continents) push(byContinentMap, c.name, { ...sp, uncertain: c.uncertain });
        }
        for (const arr of byCountry.values()) arr.sort((a, b) => a.name.localeCompare(b.name));

        yearMin = Math.min(...list.map(s => s.year));
        yearMax = Math.max(...list.map(s => s.year));
        binStart = Math.floor(yearMin / BIN) * BIN;
        yearBins = new Array(Math.floor((yearMax - binStart) / BIN) + 1).fill(0);
        for (const s of list) yearBins[Math.floor((s.year - binStart) / BIN)]++;
        ready = true;
        if (list.length) TimeFilter.setDomain([yearMin, yearMax]);
      })
      .catch(err => { loadError = err; })
      .finally(refresh);
    return loading;
  }

  function loadDetail() {
    if (detailLoading) return detailLoading;
    detailLoading = fetch(DETAIL_URL)
      .then(r => { if (!r.ok) throw new Error(`${DETAIL_URL}: HTTP ${r.status}`); return r.json(); })
      .then(j => { detailMap = j; detailError = null; })
      .catch(err => { detailError = err; detailLoading = null; });
    return detailLoading;
  }

  function push(map, key, item) {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }

  const byContinent = name => TimeFilter.filter(byContinentMap.get(name) || []);
  const speciesOf = name => TimeFilter.filter(byCountry.get(name) || []);
  // allSpecies = everything, no year filter
  const allSpecies = () => allList;
  const filteredSpecies = () => TimeFilter.filter(allList);
  const isReady = () => ready;
  const getLoadError = () => loadError;
  const setContinentColors = colors => { continentColors = colors; };
  const findSpecies = id => (byCountry.get(country) || []).find(s => s.id === id) || allList.find(s => s.id === id);

  /* clicks etc */

  function bindControls() {
    $("search").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); refresh(); });
    $("filter").addEventListener("change", e => { status = e.target.value; refresh(); });

    wireCards($("cards"), true);
    const pop = $("card-pop");
    wireCards(pop.querySelector(".pop-body"), false);
    pop.querySelector(".pop-close").addEventListener("click", hideCard);
  }

  function showCard(sp) {
    if (!TimeFilter.matches(sp)) return;
    const pop = $("card-pop");
    pop.querySelector(".pop-body").innerHTML = card(sp);
    open(pop.querySelector(".card"));
    pop.hidden = false;
    pop.scrollTop = 0;
  }
  function hideCard() { $("card-pop").hidden = true; }

  /* one listener for all cards */
  function wireCards(box, canToggle) {
    box.addEventListener("click", e => {
      const treeBtn = e.target.closest(".show-tree");
      if (treeBtn) {
        const sp = findSpecies(Number(treeBtn.closest(".card").dataset.id));
        if (sp) MammalTree.show(sp);
        return;
      }
      if (!canToggle || e.target.closest(".detail, a")) return;
      const el = e.target.closest(".card");
      if (el) toggle(el);
    });
    box.addEventListener("keydown", e => {
      if (canToggle && (e.key === "Enter" || e.key === " ") && e.target.classList.contains("card-head")) {
        e.preventDefault();
        toggle(e.target.closest(".card"));
      }
    });
    // toggle doesn't bubble, so capture
    box.addEventListener("toggle", e => {
      if (e.target.classList && e.target.classList.contains("more") && e.target.open) fillMore(e.target.closest(".card"));
    }, true);
  }

  function setCountry(name) {
    country = name;
    query = ""; status = ""; openId = null;
    $("search").value = ""; $("filter").value = "";
    refresh();
    $("cards").scrollTop = 0;
  }

  function toggle(el) {
    const id = Number(el.dataset.id);
    const prev = openId !== null && $("cards").querySelector(`.card[data-id="${openId}"]`);
    if (prev) close(prev);
    if (openId === id) { openId = null; return; }
    openId = id;
    open(el);
  }

  function open(el) {
    el.classList.add("open");
    el.querySelector(".card-head").setAttribute("aria-expanded", "true");
    const sp = findSpecies(Number(el.dataset.id));
    if (!sp) return;
    el.querySelector(".detail").innerHTML = visualHtml(sp);
    MammalTree.highlight(sp);
  }

  function close(el) {
    el.classList.remove("open");
    el.querySelector(".card-head").setAttribute("aria-expanded", "false");
  }

  function fillMore(el) {
    const sp = findSpecies(Number(el.dataset.id));
    const body = el.querySelector(".more-body");
    if (!sp || !body) return;
    body.innerHTML = moreHtml(sp, detailMap && detailMap[sp.id]);
    if (!detailMap) {
      loadDetail().then(() => { if (body.isConnected) body.innerHTML = moreHtml(sp, detailMap && detailMap[sp.id]); });
    }
  }

  /* the list */

  function refresh() {
    if (country === null) return;
    const box = $("cards"), count = $("panel-count");

    if (loadError) {
      count.textContent = "";
      box.innerHTML = message("Could not load species data.",
        `${esc(loadError.message)}<br>Open the page through a local server (e.g. <code>python -m http.server</code> in this folder), not by double-clicking the file.`);
      return;
    }
    if (!ready) { count.textContent = ""; box.innerHTML = message("Loading species…"); return; }

    const all = speciesOf(country);
    const list = all.filter(sp =>
      (!query || sp.name.toLowerCase().includes(query) || sp.sci.toLowerCase().includes(query)) &&
      (!status || (status === "EXT" ? isExtinct(sp) : sp.iucn === status)));

    count.textContent = list.length === all.length
      ? `${all.length} species`
      : `${list.length} of ${all.length} species`;

    if (!all.length) box.innerHTML = message(TimeFilter.getRange() ? "No mammals described in the selected years for this country." : "No mammal records for this country.");
    else if (!list.length) box.innerHTML = message("No mammals match your search.");
    else {
      box.innerHTML = list.map(card).join("");
      const el = openId !== null && box.querySelector(`.card[data-id="${openId}"]`);
      if (el) open(el); else openId = null;
    }
  }

  function refreshTime() {
    refresh();
    const pop = $("card-pop");
    if (pop.hidden) return;
    const cardEl = pop.querySelector(".card");
    const sp = cardEl && findSpecies(Number(cardEl.dataset.id));
    if (!sp || !TimeFilter.matches(sp)) hideCard();
    else open(cardEl);
  }

  const isExtinct = sp => sp.extinct === 1 || sp.iucn === "EX" || sp.iucn === "EW";

  /* the 7 little blocks */
  function meter(code) {
    const title = `${IUCN_LABEL[code] || code} (${code})`;
    const idx = SCALE.indexOf(code);
    if (idx < 0) return `<span class="meter nv" role="img" aria-label="${title}" title="${title}"><b>?</b></span>`;
    return `<span class="meter" role="img" aria-label="${title}" title="${title}">` +
      SCALE.map((k, i) => `<i class="iucn-${k}${i === idx ? " on" : ""}"></i>`).join("") + `</span>`;
  }

  function card(sp) {
    const hue = hash(sp.order) % 360;
    const unc = sp.uncertain
      ? `<span class="unc" title="Occurrence in this country is uncertain">?</span>` : "";
    const dom = sp.domestic ? `<span class="dom" title="Domesticated">🏠</span>` : "";

    return `<div class="card${isExtinct(sp) ? " extinct" : ""}" data-id="${sp.id}">
      <div class="card-head" role="button" tabindex="0" aria-expanded="false">
        <div class="thumb" style="background:hsl(${hue} 30% 86%)" aria-hidden="true">${iconOf(sp)}</div>
        <div class="body">
          <div class="name" title="${esc(sp.name)} — ${esc(sp.sci)}">${esc(sp.name)}</div>
          ${unc || dom ? `<div class="badges">${unc}${dom}</div>` : ""}
        </div>
        ${meter(sp.iucn)}
        <span class="chev" aria-hidden="true">›</span>
      </div>
      <div class="detail"></div>
    </div>`;
  }

  /* expanded card */

  function visualHtml(sp) {
    return `<p class="d-sci"><i>${esc(sp.sci)}</i></p>` +
      conservationHtml(sp) + treePositionHtml(sp) + rangeHtml(sp) + discoveredHtml(sp) +
      `<details class="more"><summary>More details</summary><div class="more-body"></div></details>`;
  }

  function conservationHtml(sp) {
    const known = SCALE.includes(sp.iucn);
    let note = IUCN_LABEL[sp.iucn] || sp.iucn;
    if (!known) note += " · no verdict yet";
    if (isExtinct(sp) && sp.iucn !== "EX" && sp.iucn !== "EW") note += " · marked extinct in the data";
    const steps = SCALE.map(k =>
      `<div class="step${k === sp.iucn ? " on" : ""}" title="${IUCN_LABEL[k]}"><i class="iucn-${k}"></i><span>${k}</span></div>`).join("");
    return section("Conservation", `<div class="ladder${known ? "" : " nv"}">${steps}</div><p class="note">${esc(note)}</p>`);
  }

  /* where it sits in the tree */
  function treePositionHtml(sp) {
    const lin = MammalTree.lineage(sp);
    if (!lin) return "";
    const rows = lin.map((r, i) => {
      const parent = lin[i - 1];
      const name = r.rank === "species" ? sp.name : r.name;
      const bar = parent
        ? `<span class="lb" title="${esc(name)}: ${r.n.toLocaleString()} of ${parent.n.toLocaleString()} species in ${esc(parent.name)}"><i style="width:${Math.max(r.n / parent.n * 100, 2)}%"></i></span>` +
          `<span class="ln">${r.n.toLocaleString()}</span>`
        : `<span></span><span></span>`;
      return `<div class="lr${r.rank === "species" ? " me" : ""}" style="--d:${i}">` +
        `<span class="rk">${r.rank}</span><span class="nm" title="${esc(name)}">${esc(name)}</span>${bar}</div>`;
    }).join("");
    return section("Place in the mammal tree",
      `<div class="lin">${rows}</div>` +
      `<button type="button" class="show-tree">Show in the tree <span aria-hidden="true">↖</span></button>`);
  }

  function rangeHtml(sp) {
    const have = new Map(sp.continents.map(c => [c.name, c]));
    const pills = CONTINENT_ORDER.map(name => {
      const c = have.get(name);
      const color = continentColors[name] || "#c9c1ae";
      if (!c) return `<span class="cpill off">${esc(name)}</span>`;
      return c.uncertain
        ? `<span class="cpill unc" style="border-color:${color}" title="Uncertain record">${esc(name)} ?</span>`
        : `<span class="cpill" style="background:${color}">${esc(name)}</span>`;
    }).join("");
    const n = sp.countries.length;
    return section("Range", `<div class="cpills">${pills}</div><p class="note">${n} ${n === 1 ? "country" : "countries"}</p>`);
  }

  function discoveredHtml(sp) {
    const range = TimeFilter.getRange();
    const bins = range ? yearBins.map(() => 0) : yearBins;
    if (range) for (const record of filteredSpecies()) bins[Math.floor((record.year - binStart) / BIN)]++;
    const max = Math.max(...bins, 1);
    const mine = Math.floor((sp.year - binStart) / BIN);
    const bars = bins.map((c, i) =>
      `<i class="${i === mine ? "on" : ""}" style="height:${c / max * 100}%" title="${binStart + i * BIN}s: ${c} species described${range ? " in selected years" : ""}"></i>`).join("");
    return section("Described",
      `<div class="hist">${bars}</div><div class="hist-axis"><span>${yearMin}</span><span>${yearMax}</span></div>` +
      `<p class="note">Described in <b>${sp.year}</b></p>`);
  }


  /* the text part */
  function moreHtml(sp, d) {
    const out = [];

    if (d && d.other) out.push(section("Also known as", `<p>${d.other.map(esc).join(", ")}</p>`));

    const tax = d ? d.tax : [["order", sp.order], ["family", sp.family], ["genus", sp.genus]];
    out.push(section("Full classification",
      `<dl class="tax">${tax.map(([r, v]) => `<dt>${RANK_LABEL[r]}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`));

    let dist = "";
    if (sp.realm.length) dist += `<p class="lbl">Biogeographic realms</p><p class="chips">${sp.realm.map(r => `<span class="chip alt">${esc(r)}</span>`).join("")}</p>`;
    const subs = d && d.subreg && subregions(d.subreg);
    if (subs) dist += `<p class="note">Within ${esc(subs.country)}: ${esc(subs.areas)}</p>`;
    dist += `<details><summary>${sp.countries.length} ${sp.countries.length === 1 ? "country" : "countries"}</summary>
      <p class="chips">${sp.countries.map(c => chip(c, c.name === country)).join("")}</p></details>`;
    out.push(section("Distribution", dist));

    let hist = `<p>Described by <b>${esc(sp.author)}</b>, ${sp.year}.</p>`;
    if (d && d.orig) hist += `<p class="note">Originally named <i>${esc(d.orig)}</i></p>`;
    if (d && d.cite) hist += `<p class="cite">${md(d.cite)}${d.link ? ` ${link(d.link, "Source ↗")}` : ""}</p>`;
    out.push(section("Naming", hist));

    if (d && (d.tnotes || d.dnotes)) {
      const body = (d.tnotes ? `<p>${md(d.tnotes)}</p>` : "") + (d.dnotes ? `<p>${md(d.dnotes)}</p>` : "");
      const len = (d.tnotes || "").length + (d.dnotes || "").length;
      out.push(section("Notes", len > 250 ? `<details><summary>Show notes</summary>${body}</details>` : body));
    }

    if (d && d.sub) {
      out.push(section("Subspecies",
        `<details><summary>${d.sub.length} recognised</summary><ul class="subs">${d.sub.map(s => `<li>${md(s)}</li>`).join("")}</ul></details>`));
    }
    if (d && d.flagged) out.push(`<p class="note">Taxonomy under review.</p>`);

    if (!d) {
      out.push(detailError
        ? `<p class="note warn">Could not load more details (${esc(detailError.message)}).</p>`
        : `<p class="note">Loading more details…</p>`);
    }
    return out.join("");
  }

  const section = (title, html) => `<section><h4>${title}</h4>${html}</section>`;

  const chip = (c, current = false) =>
    `<span class="chip${current ? " cur" : ""}${c.uncertain ? " unc" : ""}"${c.uncertain ? ' title="Uncertain record"' : ""}>${esc(c.name)}${c.uncertain ? " ?" : ""}</span>`;

  /* states/provinces */
  function subregions(raw) {
    for (const part of raw.split("|")) {
      const m = part.trim().replace(/\?$/, "").match(/^(.+?)\((.*)\)$/);
      if (m && m[1].trim() === country) return { country: m[1].trim(), areas: m[2].split(",").map(s => s.trim()).join(", ") };
    }
    return null;
  }

  /* small helpers */

  const message = (title, detail = "") =>
    `<div class="empty"><p>${title}</p>${detail ? `<p class="detail">${detail}</p>` : ""}</div>`;

  const esc = s => String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // _x_ -> italic
  const md = s => esc(s).replace(/_([^_]+)_/g, "<i>$1</i>");
  // no javascript: links
  const link = (url, text) => /^https?:\/\//i.test(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : "";
  const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

  return { load, bindControls, setCountry, byContinent, speciesOf, allSpecies, filteredSpecies, refreshTime, isReady, getLoadError, showCard, hideCard, threatOf, rangeOf, threatRange, rangeText, rangeTip, setContinentColors, IUCN_LABEL };
})();
