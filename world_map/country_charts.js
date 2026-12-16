/* Country charts */
const CountryCharts = (() => {
  const IUCN_ORDER = ["LC", "NT", "VU", "EN", "CR", "EW", "EX", "DD", "NE"];
  const THREATENED = ["VU", "EN", "CR"];
  const TOP_N = 15;

  const TAXON_RANKS = ["order", "family", "genus"];
  const PLURAL = { order: "orders", family: "families", genus: "genera" };
  const RANK_HELP = {
    order:  "Orders are the broad branches of the mammal family tree, e.g. Rodentia (rodents), Chiroptera (bats), Carnivora (cats, dogs, bears). Click an order to see the families inside it.",
    family: "Families are smaller groups inside an order, e.g. Felidae (all cats) inside Carnivora. Click a family to see its genera.",
    genus:  "Genera are the closest relatives: the first word of a scientific name, e.g. Panthera (lion, tiger, leopard). Each genus holds one or more species; find them under the Species tab.",
  };

  const pct = (v, total) => !total ? "0%" : (v && Math.round(100 * v / total) === 0 ? "<1%" : Math.round(100 * v / total) + "%");
  const isThreatened = sp => THREATENED.includes(sp.iucn);

  /** Uncertain records */
  const uncertainNote = species => {
    const n = species.filter(s => s.uncertain).length;
    return n ? `Includes ${n} species whose occurrence in this country is uncertain.` : null;
  };

  /** Threat range row */
  function rangeRow(label, members, cls, head, c, isOther) {
    const r = AnimalCards.threatRange(members);
    return {
      label, value: members.length, cls, range: r, head: AnimalCards.rangeText(r) + " threatened",
      tip: [...head, `${members.length} species, ${r ? r.a : 0} assessed`, r ? AnimalCards.rangeTip(r) : "No assessed species",
            ...(r && r.d ? [`${r.d} Data Deficient: the range is wide because of them`] : [])],
    };
  }

  /** Order, family, genus drill-down */
  function taxonView(species, { path, showAll }, cfg) {
    const level = path.length;
    const rank = TAXON_RANKS[level];
    const scope = path.length ? path[path.length - 1] : null;
    const subset = species.filter(s => path.every((v, i) => s[TAXON_RANKS[i]] === v));
    const total = subset.length;

    const groups = new Map();
    for (const s of subset) {
      if (!groups.has(s[rank])) groups.set(s[rank], []);
      groups.get(s[rank]).push(s);
    }
    const list = [...groups].map(([name, members]) => ({ name, members }))
      .sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name));

    const canDrill = level < TAXON_RANKS.length - 1;
    const of = scope ? `in ${scope}` : "in this country";
    const ctx = { rank, total, of };
    const cut = showAll ? list.length : TOP_N;
    const rows = list.slice(0, cut).map(({ name, members }) => {
      const r = cfg.row(name, members, ctx);
      if (canDrill) { r.drill = [...path, name]; r.tip.push(`Click to see its ${PLURAL[TAXON_RANKS[level + 1]]}`); }
      return r;
    });
    const rest = list.slice(cut);
    if (rest.length) rows.push(cfg.other(rest.length, rest.flatMap(g => g.members), ctx));

    return {
      title: cfg.title(rank, scope),
      intro: cfg.intro(rank),
      rows,
      crumbs: [{ label: "All orders", path: [] }, ...path.map((v, i) => ({ label: v, path: path.slice(0, i + 1) }))],
      grouped: list.length > TOP_N,
      note: [`${list.length} ${PLURAL[rank]} ${of}, ${total} species`, ...(cfg.note ? cfg.note(subset) : []), uncertainNote(subset)].filter(Boolean),
    };
  }

  const CHARTS = [
    {
      id: "status",
      label: "Conservation status",
      view(species) {
        const n = k => species.filter(s => s.iucn === k).length;
        const total = species.length;
        const threatened = species.filter(isThreatened).length;
        const unknown = n("DD") + n("NE");
        const gone = n("EX") + n("EW");
        return {
          title: "Species by IUCN conservation status",
          intro: "The IUCN Red List sorts each species into a risk category, from Least Concern (safe) to Extinct. DD and NE mean no verdict yet: DD = assessed but too little data, NE = never assessed.",
          rows: IUCN_ORDER.map(k => ({
            label: AnimalCards.IUCN_LABEL[k], sub: k, value: n(k), cls: `iucn-${k}`,
            tip: [`${AnimalCards.IUCN_LABEL[k]} (${k})`, `${pct(n(k), total)} of ${total} species`],
          })),
          note: [
            `Threatened (VU + EN + CR): ${threatened} of ${total} (${pct(threatened, total)})`,
            `Extinct (EX + EW): ${gone} (${pct(gone, total)})`,
            `No verdict yet (DD + NE): ${unknown} (${pct(unknown, total)})`,
            uncertainNote(species),
          ].filter(Boolean),
        };
      },
    },
    {
      id: "taxon",
      label: "Taxonomy",
      view(species, state) {
        return taxonView(species, state, {
          title: (rank, scope) => scope ? `${cap(PLURAL[rank])} in ${scope}` : "Species by order",
          intro: rank => RANK_HELP[rank],
          row: (name, members, c) => ({
            label: name, value: members.length, cls: "taxon",
            tip: [`${name} (${c.rank})`, `${pct(members.length, c.total)} of ${c.total} species ${c.of}`,
                  `${members.filter(isThreatened).length} threatened (VU + EN + CR)`],
          }),
          other: (rest, members, c) => ({
            label: `Other (${rest} ${PLURAL[c.rank]})`, value: members.length, cls: "other",
            tip: [`${rest} smaller ${PLURAL[c.rank]}`, `${pct(members.length, c.total)} of ${c.total} species ${c.of}`],
          }),
        });
      },
    },
    {
      id: "uncertainty",
      label: "Threat range",
      view(species, state) {
        return taxonView(species, state, {
          title: (rank, scope) => scope ? `Threatened share of ${PLURAL[rank]} in ${scope}` : "Threatened share of each order",
          intro: () => "Each bar is a range, not a single number. The dark part is the share of species that are threatened (VU + EN + CR) if every Data Deficient (DD) species is safe. The light part is how far the share could reach if every DD species were threatened too. The longer the light part, the less we know.",
          row: (name, members, c) => rangeRow(name, members, "taxon", [`${name} (${c.rank})`], c),
          other: (rest, members, c) => rangeRow(`Other (${rest} ${PLURAL[c.rank]})`, members, "other", [`${rest} smaller ${PLURAL[c.rank]}`], c, true),
          note: subset => {
            const r = AnimalCards.threatRange(subset);
            return [r ? `All shown: ${AnimalCards.rangeText(r)} threatened (${AnimalCards.rangeTip(r)})` : null,
                    "Not counted: NE (never assessed) and EX / EW (already extinct). Groups with only a few species are unreliable, even when the range is narrow."].filter(Boolean);
          },
        });
      },
    },
  ];

  /* State */
  let country = null;
  let chartId = CHARTS[0].id;
  let pathOf = {};
  let showAll = false;

  const $ = id => document.getElementById(id);
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const tip = document.createElement("div");
  tip.id = "chart-tip";
  document.body.appendChild(tip);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* Tabs */

  function bind() {
    document.querySelectorAll("#tabs button").forEach(btn => btn.addEventListener("click", () => {
      $("panel").dataset.tab = btn.dataset.tab;
      document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", b === btn));
      if (btn.dataset.tab === "charts") render();
    }));
  }

  function setCountry(name) {
    country = name;
    pathOf = {};
    showAll = false;
    render();
    if (!AnimalCards.isReady()) AnimalCards.load().then(() => { if (country === name) render(); });
  }

  function go(path) {
    pathOf[chartId] = path;
    showAll = false;
    render();
    $("chart-body").scrollTop = 0;
  }

  /* Render */

  function render() {
    if (country === null || $("panel").dataset.tab !== "charts") return;
    hideTip();
    const nav = $("chart-nav"), body = $("chart-body");

    nav.replaceChildren(...CHARTS.map(c => segButton(c.label, c.id === chartId, () => { chartId = c.id; showAll = false; render(); })));

    const err = AnimalCards.getLoadError();
    if (err) { body.replaceChildren(el("p", "cmsg", `Could not load species data (${err.message}). Open the page through a local server, not by double-clicking the file.`)); return; }
    if (!AnimalCards.isReady()) { body.replaceChildren(el("p", "cmsg", "Loading species…")); return; }
    const species = AnimalCards.speciesOf(country);
    if (!species.length) { body.replaceChildren(el("p", "cmsg", TimeFilter.getRange() ? "No mammal records in the selected years." : "No mammal records for this country.")); return; }

    const chart = CHARTS.find(c => c.id === chartId);
    const { title, intro, rows, crumbs, grouped, note } = chart.view(species, { path: pathOf[chartId] || [], showAll });
    // "Other" is a sum, so no bar
    const max = Math.max(...rows.filter(r => r.cls !== "other" && r.range === undefined).map(r => r.value), 1);
    const drillable = rows.some(r => r.drill);

    const frag = [];
    if (crumbs && crumbs.length > 1) frag.push(crumbBar(crumbs));
    frag.push(el("h3", "ctitle", title), el("p", "cintro", intro));

    const list = el("div", "crows");
    for (const r of rows) list.appendChild(barRow(r, max, drillable));
    frag.push(list);

    const foot = el("div", "cnote");
    note.forEach(t => foot.appendChild(el("p", null, t)));
    if (grouped) {
      const b = el("button", "linkbtn", showAll ? "Show top groups only" : "Show all groups");
      b.addEventListener("click", () => { showAll = !showAll; render(); });
      foot.appendChild(b);
    }
    frag.push(foot);
    body.replaceChildren(...frag);
  }

  const segButton = (text, active, onClick) => {
    const b = el("button", active ? "on" : "", text);
    b.type = "button";
    b.setAttribute("aria-pressed", active);
    b.addEventListener("click", onClick);
    return b;
  };

  function crumbBar(crumbs) {
    const bar = el("nav", "ccrumb");
    bar.setAttribute("aria-label", "Chart level");
    crumbs.forEach((c, i) => {
      if (i) bar.appendChild(el("span", "sep", "›"));
      if (i === crumbs.length - 1) { bar.appendChild(el("span", "cur", c.label)); return; }
      const b = el("button", "linkbtn", c.label);
      b.addEventListener("click", () => go(c.path));
      bar.appendChild(b);
    });
    return bar;
  }

  /** Bar row */
  function barRow(r, max, drillable) {
    const row = el("div", "crow" + (r.drill ? " drill" : ""));
    row.tabIndex = 0;
    row.setAttribute("role", r.drill ? "button" : "img");
    row.setAttribute("aria-label", `${r.label}: ${r.range !== undefined ? r.head : r.value + " species"}${r.drill ? ". Click to drill down" : ""}`);

    const label = el("div", "clabel", r.label);
    if (r.sub) label.appendChild(el("small", null, r.sub));
    const track = el("div", "ctrack");
    if (r.range !== undefined) {
      const rg = el("div", "crange");
      if (r.range) {
        const hi = el("i", "hi"), lo = el("i", "lo");
        hi.style.width = r.range.hi * 100 + "%";
        lo.style.width = r.range.lo * 100 + "%";
        rg.append(hi, lo);
      }
      track.append(rg, el("span", "cval", AnimalCards.rangeText(r.range)));
    } else {
      const bar = el("div", `cbar ${r.cls}${r.value ? " nz" : ""}`);
      bar.style.setProperty("--p", r.value / max);
      track.append(bar, el("span", "cval", r.value));
    }
    row.append(label, track);
    if (drillable) row.appendChild(el("span", "cchev", r.drill ? "›" : ""));

    if (r.drill) {
      row.addEventListener("click", () => go(r.drill));
      row.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(r.drill); }
      });
    }
    row.addEventListener("pointermove", e => showTip(r, e.clientX, e.clientY));
    row.addEventListener("pointerleave", hideTip);
    row.addEventListener("focus", () => { const b = row.getBoundingClientRect(); showTip(r, b.left + 40, b.bottom); });
    row.addEventListener("blur", hideTip);
    return row;
  }

  /* Tooltip */

  function showTip(r, x, y) {
    tip.replaceChildren(el("strong", null, r.head || `${r.value} species`), ...r.tip.map(t => el("span", null, t)));
    tip.style.opacity = 1;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = (x + 14 + w > innerWidth ? x - 14 - w : x + 14) + "px";
    tip.style.top = (y + 14 + h > innerHeight ? y - 14 - h : y + 14) + "px";
  }
  const hideTip = () => { tip.style.opacity = 0; };

  function refreshTime() {
    pathOf = {};
    showAll = false;
    render();
  }

  return { bind, setCountry, refreshTime };
})();
