/* chord diagram */
const RealmChord = (() => {
  const TOP = 10;
  const R = 128, R_IN = 116;
  const GAP = 0.025;
  const HW = 400, HH = 64, BIN = 10;

  let open = false, built = false;
  let syncTimeBrush = () => {};
  let years = null;
  let data = null;
  let viewKey = null;
  let selected = null;
  const $ = id => document.getElementById(id);
  const fmt = n => n.toLocaleString();

  /* data */

  /* continents or countries, depends on the map */
  function context(species) {
    const ctx = atlasContext();
    if (!ctx.continent)
      return { level: "world", field: "continents",
               groups: ctx.continents.map(c => ({ name: c.name, color: c.color })) };
    const count = new Map(ctx.members.map(m => [m.name, 0]));
    for (const s of species) for (const c of s.countries) if (count.has(c.name)) count.set(c.name, count.get(c.name) + 1);
    const ranked = ctx.members.filter(m => count.get(m.name) > 0).sort((a, b) => count.get(b.name) - count.get(a.name));
    const top = ranked.slice(0, TOP);
    const sel = ranked.find(m => m.name === ctx.country);
    if (sel && !top.includes(sel)) top[top.length - 1] = sel;
    return { level: "continent", continent: ctx.continent, field: "countries", groups: top, rest: ranked.length - top.length };
  }

  // every pair of the regions a species lives in
  function addPairs(pairs, regions, sp) {
    for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        const key = regions[i] + "|" + regions[j];
        if (!pairs.has(key)) pairs.set(key, { key, a: regions[i], b: regions[j], species: [] });
        pairs.get(key).species.push(sp);
      }
    }
  }

  function compute() {
    const species = AnimalCards.filteredSpecies();
    const ctx = context(species);
    const groups = ctx.groups.map((x, i) => ({ ...x, i, total: 0, only: 0 }));
    const byName = new Map(groups.map(x => [x.name, x]));
    const pairs = new Map();
    let n = 0;
    for (const sp of species) {
      const allRegions = [...new Set(sp[ctx.field].map(c => c.name))];
      // only the ones on the chart, in chart order, so a pair always gets the same key
      const shownRegions = allRegions.filter(r => byName.has(r)).sort((a, b) => byName.get(a).i - byName.get(b).i);
      if (shownRegions.length) n++;
      for (const r of shownRegions) byName.get(r).total++;
      // "only here" has to look at all regions, not just the shown ones
      if (allRegions.length === 1 && shownRegions.length === 1) byName.get(shownRegions[0]).only++;
      addPairs(pairs, shownRegions, sp);
    }
    const sorted = [...pairs.values()].sort((x, y) => y.species.length - x.species.length);
    return { ...ctx, groups, byName, pairs: sorted, n };
  }

  /* angles */
  function layout({ groups, pairs }) {
    const shown = groups.filter(r => r.total > 0);
    for (const r of shown) {
      r.mine = pairs.filter(p => p.a === r.name || p.b === r.name);
      const used = d3.sum(r.mine, p => p.species.length);
      r.weight = used || 1;     // arc = total shared, thin sliver if nothing is shared
    }
    const sum = d3.sum(shown, r => r.weight);
    if (!sum) return { arcs: [], ribbons: [] };
    const unit = (2 * Math.PI - GAP * shown.length) / sum;
    const pos = new Map(shown.map((r, i) => [r.name, i]));
    const n = shown.length;
    let angle = 0;
    shown.forEach((r, i) => {
      r.startAngle = angle;
      r.endAngle = angle + r.weight * unit;
      angle = r.endAngle + GAP;
      const off = p => (i - pos.get(p.a === r.name ? p.b : p.a) + n) % n;
      let at = r.startAngle;
      for (const p of [...r.mine].sort((x, y) => off(x) - off(y))) {
        const w = p.species.length * unit;
        (p.ends ||= {})[r.name] = { startAngle: at, endAngle: at + w };
        at += w;
      }
    });
    return { arcs: shown, ribbons: pairs };
  }


  function draw() {
    if (!AnimalCards.isReady()) {
      const err = AnimalCards.getLoadError();
      $("chord-info").textContent = err ? `Could not load species data (${err.message}).` : "Loading species…";
      if (!err) AnimalCards.load().then(() => { if (open) draw(); });
      return;
    }
    if (!built) buildBrush();
    viewKey = currentKey();
    data = compute();
    const { arcs, ribbons } = layout(data);
    const svg = d3.select("#chord-svg");
    svg.selectAll("*").remove();
    const g = svg.append("g").attr("transform", "translate(210,165)");
    const world = data.level === "world";
    $("chord-title").textContent = world ? "Shared between continents" : `Shared between countries · ${data.continent}`;
    $("chord-sub").textContent = world
      ? "Arc length = total shared with other continents, ribbon width = species living in both. Click a continent to see its countries."
      : `The ${arcs.length} countries with the most species${data.rest > 0 ? ` (${data.rest} smaller ones not drawn)` : ""}. Arc length = total shared, ribbon width = species living in both.`;

    const ribbon = d3.ribbon().radius(R_IN - 2);
    g.append("g").selectAll("path").data([...ribbons].reverse()).join("path")   // thin ones on top so you can click them
      .attr("class", "ribbon")
      .attr("d", p => ribbon({ source: p.ends[p.a], target: p.ends[p.b] }))
      .attr("fill", ribbonColor)
      .attr("stroke", ribbonColor)
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", p => `${p.a} and ${p.b}: ${p.species.length} shared species`)
      .on("pointerenter focus", (e, p) => { focus(q => q === p); info(pairText(p)); })
      .on("pointerleave blur", rest)
      .on("click", (e, p) => select(p.key))
      .on("keydown", (e, p) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(p.key); } });

    const arc = d3.arc().innerRadius(R_IN).outerRadius(R);
    const a = g.append("g").selectAll("g").data(arcs).join("g")
      .attr("class", "realm")
      .on("pointerenter", (e, r) => {
        focus(p => p.a === r.name || p.b === r.name);
        info(`${r.name}: ${fmt(r.total)} species, ${fmt(r.only)} found only here (${Math.round(100 * r.only / r.total)}%)`);
      })
      .on("pointerleave", rest)
      .on("click", (e, r) => world ? goContinent(r.name) : goCountry(r.feature));
    a.append("path").attr("d", arc).attr("fill", r => r.color);
    a.append("text").each(function (r) {
      const m = (r.startAngle + r.endAngle) / 2, x = Math.sin(m) * (R + 9), y = -Math.cos(m) * (R + 9);
      d3.select(this).attr("x", x).attr("y", y + 4 + (-Math.cos(m) > 0.8 ? 6 : 0) - (-Math.cos(m) < -0.8 ? 4 : 0))
        .attr("text-anchor", Math.abs(Math.sin(m)) < 0.2 ? "middle" : Math.sin(m) > 0 ? "start" : "end")
        .text(r.name.length > 16 ? r.name.slice(0, 15) + "…" : r.name);
    });

    if (!arcs.length) g.append("text").attr("text-anchor", "middle").text("No species in this time range.");
    if (selected && !data.pairs.some(p => p.key === selected)) selected = null;
    renderTable();
    renderSelection();
    rest();
  }

  const ribbonColor = p => {
    const a = data.byName.get(p.a), b = data.byName.get(p.b);
    return a.total >= b.total ? a.color : b.color;
  };

  const pairText = p => `${p.a} ↔ ${p.b}: ${fmt(p.species.length)} shared species`;
  const info = t => { $("chord-info").textContent = t; };
  const focus = keep => d3.selectAll("#chord-svg .ribbon").classed("faded", p => !keep(p));

  function rest() {
    const p = data && data.pairs.find(x => x.key === selected);
    if (p) { focus(q => q === p); info(pairText(p)); return; }
    d3.selectAll("#chord-svg .ribbon").classed("faded", false);
    info(data ? `${fmt(data.n)} species${years ? ` described ${years[0]}–${years[1]}` : ""}. Hover an arc or a ribbon; click a ribbon for details.` : "");
  }


  function select(key) {
    selected = selected === key ? null : key;
    renderTable();
    renderSelection();
    rest();
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function renderSelection() {
    const box = $("chord-list");
    const p = data.pairs.find(x => x.key === selected);
    if (!p) { box.replaceChildren(); highlightCountries(null); return; }

    const ends = new Map([[p.a, data.byName.get(p.a).color], [p.b, data.byName.get(p.b).color]]);
    highlightCountries(data.level === "world" ? { continents: ends } : { countries: ends });

    const head = el("div", "chord-listhead");
    head.append(el("h4", null, pairText(p)));
    const clear = el("button", "linkbtn", "Clear");
    clear.type = "button";
    clear.addEventListener("click", () => select(selected));
    head.append(clear);
    const ul = el("ul");
    for (const s of [...p.species].sort((a, b) => a.name.localeCompare(b.name))) {
      const li = el("li");
      const b = el("button");
      b.type = "button";
      b.title = "Show the animal card";
      b.append(el("i", `iucn-${s.iucn}`), el("span", null, s.name), el("small", null, s.sci));
      b.addEventListener("click", () => AnimalCards.showCard(s));
      li.append(b);
      ul.append(li);
    }
    box.replaceChildren(head, el("p", "chord-note", `Map: the two ${data.level === "world" ? "continents" : "countries"} are highlighted, everything else is grey. Click a species for its card; the dot shows IUCN status.`), ul);
  }

  /* list, for the hairline ribbons */
  function renderTable() {
    const t = $("chord-table");
    t.replaceChildren(...data.pairs.map(p => {
      const b = el("button", p.key === selected ? "on" : "");
      b.type = "button";
      b.append(el("span", null, `${p.a} ↔ ${p.b}`), el("b", null, fmt(p.species.length)));
      b.addEventListener("click", () => select(p.key));
      return b;
    }));
  }

  /* year brush */

  function buildBrush() {
    built = true;
    const all = AnimalCards.allSpecies();
    const [lo, hi] = d3.extent(all, s => s.year);
    const start = Math.floor(lo / BIN) * BIN, end = Math.floor(hi / BIN) * BIN + BIN;
    const bins = d3.range(start, end, BIN).map(y => ({ y, n: 0 }));
    for (const s of all) bins[Math.floor((s.year - start) / BIN)].n++;

    const x = d3.scaleLinear().domain([start, end]).range([0, HW]);
    const y = d3.scaleLinear().domain([0, d3.max(bins, b => b.n)]).range([0, HH - 14]);
    const svg = d3.select("#chord-time");
    const bars = svg.selectAll("rect.bar").data(bins).join("rect").attr("class", "bar")
      .attr("x", b => x(b.y) + 0.5).attr("width", x(start + BIN) - x(start) - 1)
      .attr("y", b => HH - 14 - y(b.n)).attr("height", b => y(b.n));
    bars.append("title").text(b => `${b.y}s: ${b.n} species described`);
    for (const t of [start, 1800, 1850, 1900, 1950, 2000])
      svg.append("text").attr("x", x(t)).attr("y", HH - 2).attr("text-anchor", t === start ? "start" : "middle").text(t);

    const showRange = range => {
      bars.classed("off", d => range !== null && (d.y + BIN - 1 < range[0] || d.y > range[1]));
      $("chord-years").textContent = range ? `${range[0]}–${range[1]}` : "All years";
    };
    const brush = d3.brushX().extent([[0, 0], [HW, HH - 14]])
      .on("end", e => {
        if (!e.sourceEvent) return; // skip our own moves
        let range = null;
        if (e.selection) {
          const [left, right] = e.selection.map(x.invert);
          const a = Math.floor((left + 1e-7) / BIN) * BIN;
          const b = Math.ceil((right - 1e-7) / BIN) * BIN - 1;
          range = [a, Math.max(a, b)];
        }
        TimeFilter.setRange(range, "chord");
        syncTimeBrush();
      });
    const brushGroup = svg.append("g").attr("class", "brush").call(brush);
    syncTimeBrush = () => {
      const range = TimeFilter.getRange();
      showRange(range);
      brushGroup.call(brush.move, range ? [x(range[0]), x(range[1] + 1)] : null);
    };
    syncTimeBrush();
  }


  const currentKey = () => { const c = atlasContext(); return `${c.continent}|${c.country}`; };

  function refresh() {
    if (!open || currentKey() === viewKey) return;
    selected = null;
    highlightCountries(null);
    draw();
  }

  function toggle(on = !open) {
    open = on;
    if (on) closeOtherViews("chord");
    document.body.classList.toggle("chord-view", on);
    $("chord-panel").setAttribute("aria-hidden", !on);
    $("chord-open").classList.toggle("on", on);
    selected = null;
    highlightCountries(null);
    if (!on) AnimalCards.hideCard();
    if (on) draw();
  }

  function init() {
    $("chord-open").addEventListener("click", () => toggle());
    $("chord-close").addEventListener("click", () => toggle(false));
  }

  function refreshTime() {
    years = TimeFilter.getRange();
    syncTimeBrush();
    if (!open) return;
    selected = null;
    AnimalCards.hideCard();
    highlightCountries(null);
    draw();
  }

  const close = () => { if (open) toggle(false); };

  return { init, refresh, refreshTime, close };
})();
