/* Authority timeline: top credited naming authorities / teams in MDD v2.5.
 * x = description year, rows = authority, bubble area = count, bar length = total.
 * Author strings are used as credited (joint authorships remain one label).
 */
const AuthorityTimeline = (() => {
  const $ = id => document.getElementById(id);
  const fmt = n => n.toLocaleString("en-US");
  const W = 710, ROW = 28, TOP = 35, BOTTOM = 34, LEFT = 151, RIGHT = 535;
  const BAR_LEFT = 552, BAR_RIGHT = 665;
  let granularity = 5;
  let topN = 10;
  let focusOrder = null;
  let groupOf = null;
  let restrictOrder = false;
  let selected = null;
  let maxBubbleByStep = new Map();
  let dataReference = null;

  // Counts the accepted species in the supplied subset. A joint author string
  // is deliberately not split into individuals or counted more than once.
  function aggregate(species, size = 5) {
    if (![1, 5].includes(size)) throw new RangeError("Expected one- or five-year bins");
    const groups = new Map();
    for (const sp of species) {
      const name = String(sp.author ?? "").trim();
      if (!name || !Number.isInteger(sp.year)) continue;
      if (!groups.has(name)) groups.set(name, { name, total: 0, first: sp.year, last: sp.year, bins: new Map() });
      const author = groups.get(name);
      author.total++;
      author.first = Math.min(author.first, sp.year);
      author.last = Math.max(author.last, sp.year);
      const start = Math.floor(sp.year / size) * size;
      if (!author.bins.has(start)) author.bins.set(start, { start, count: 0, yearSum: 0 });
      const bin = author.bins.get(start);
      bin.count++;
      bin.yearSum += sp.year;
    }
    return [...groups.values()].map(author => ({
      name: author.name, total: author.total, first: author.first, last: author.last,
      // Mean observed year within a bin keeps its point within the actual span.
      points: [...author.bins.values()].map(b => ({ start: b.start, count: b.count, year: b.yearSum / b.count }))
        .sort((a, b) => a.start - b.start)
    })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  }

  function hideTip() {
    $("authority-tip").hidden = true;
  }

  function showTip(event, lines) {
    const tip = $("authority-tip");
    tip.replaceChildren(...lines.map((line, i) => {
      const e = document.createElement(i === 0 ? "strong" : "span");
      e.textContent = line;
      return e;
    }));
    tip.hidden = false;
    DiscoveryStreamgraph.positionTip(tip, event);
  }

  function updateFocus() {
    d3.select("#authority-svg").selectAll(".authority-row")
      .classed("is-dimmed", a => selected !== null && selected !== a.name)
      .classed("is-focused", a => selected === a.name)
      .attr("aria-pressed", a => String(a.name === selected));
    $("authority-clear").hidden = !selected;
  }

  function toggleAuthor(author) {
    selected = selected === author ? null : author;
    updateFocus();
  }

  function setGranularity(value) {
    granularity = value;
    // DiscoveryStreamgraph calls refresh after it has redrawn its own chart.
  }

  function setOrderFocus(order, classifier) {
    focusOrder = order;
    groupOf = classifier;
    if (!order) restrictOrder = false;
    const input = $("authority-focus-order");
    input.disabled = !order;
    input.checked = !!order && restrictOrder;
    $("authority-focus-label").textContent = order ? `Only ${order}` : "Focused order only";
    refresh();
  }

  function refresh() {
    hideTip();
    if ($("discovery-panel").hidden || !AnimalCards.isReady()) return;
    const all = AnimalCards.allSpecies();
    const domain = TimeFilter.getDomain();
    if (!domain) return;
    if (all !== dataReference) { maxBubbleByStep = new Map(); dataReference = all; }
    // Stable bubble-area scale for each granularity, including after filtering.
    if (!maxBubbleByStep.has(granularity)) {
      const full = aggregate(all, granularity);
      maxBubbleByStep.set(granularity, d3.max(full, a => d3.max(a.points, p => p.count)) || 1);
    }
    const maxBubble = maxBubbleByStep.get(granularity);
    const range = TimeFilter.getRange();
    const species = TimeFilter.filter(all).filter(s => !restrictOrder || !focusOrder || groupOf(s) === focusOrder);
    const ranked = aggregate(species, granularity);
    const rows = ranked.slice(0, topN);
    if (!rows.some(a => a.name === selected)) selected = null;
    $("authority-summary").textContent = `${rows.length} of ${fmt(ranked.length)} credited names / teams · ${fmt(species.length)} species`;
    const svg = d3.select("#authority-svg");
    svg.selectAll("*").remove();
    $("authority-empty").hidden = !!rows.length;
    if (!rows.length) {
      svg.attr("viewBox", `0 0 ${W} 32`);
      $("authority-size-key").replaceChildren();
      updateFocus();
      return;
    }
    const height = TOP + ROW * rows.length + BOTTOM;
    svg.attr("viewBox", `0 0 ${W} ${height}`);
    const x = d3.scaleLinear().domain([domain[0], domain[1] + 1]).range([LEFT, RIGHT]);
    const bar = d3.scaleLinear().domain([0, rows[0].total]).range([0, BAR_RIGHT - BAR_LEFT]);
    const radius = d3.scaleSqrt().domain([0, maxBubble]).range([0, granularity === 1 ? 7 : 9]);
    const rowY = i => TOP + ROW * (i + .5);
    const bottomY = TOP + rows.length * ROW;

    if (range) svg.append("rect").attr("class", "discovery-range-shade")
      .attr("x", x(range[0])).attr("width", x(range[1] + 1) - x(range[0]))
      .attr("y", TOP).attr("height", bottomY - TOP);
    const gap = Math.max(1, (domain[1] - domain[0]) * .075);
    const ticks = [...new Set([domain[0], ...x.ticks(5).filter(t => Number.isInteger(t) && t - domain[0] >= gap && domain[1] - t >= gap), domain[1]])];
    svg.append("g").selectAll("line").data(ticks).join("line").attr("class", "discovery-grid")
      .attr("x1", x).attr("x2", x).attr("y1", TOP).attr("y2", bottomY);
    svg.append("text").attr("class", "discovery-axis-label").attr("x", 5).attr("y", 22).text("Naming authority / team");
    svg.append("text").attr("class", "discovery-axis-label").attr("x", LEFT).attr("y", 22).text("Description year");
    svg.append("text").attr("class", "discovery-axis-label").attr("x", BAR_LEFT).attr("y", 22).text("Species in selection");

    const row = svg.append("g").selectAll("g.authority-row").data(rows, d => d.name).join("g")
      .attr("class", "authority-row").attr("transform", (d, i) => `translate(0,${rowY(i)})`)
      .attr("role", "button").attr("tabindex", 0)
      .attr("aria-label", a => `${a.name}: ${a.total} species, recorded ${a.first} to ${a.last}. Highlight authority.`)
      .on("click", (event, a) => toggleAuthor(a.name))
      .on("keydown", (event, a) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleAuthor(a.name); }
      });
    row.append("rect").attr("class", "authority-row-hit").attr("x", 0).attr("y", -ROW / 2 + 1)
      .attr("width", W).attr("height", ROW - 2).attr("rx", 3);
    row.append("line").attr("class", "authority-row-guide").attr("x1", 4).attr("x2", W - 3)
      .attr("y1", ROW / 2).attr("y2", ROW / 2);
    row.append("text").attr("class", "authority-name").attr("x", 5).attr("dy", ".34em")
      .text(a => a.name.length > 23 ? a.name.slice(0, 22) + "…" : a.name)
      .append("title").text(a => `${a.name}\n${fmt(a.total)} species · ${a.first}–${a.last}`);
    row.append("line").attr("class", "authority-span").attr("x1", a => x(a.first)).attr("x2", a => x(a.last));

    // All bubbles have one hue: count is encoded by area, not colour.
    const points = row.append("g").selectAll("g.authority-point")
      .data(a => a.points.map(p => ({ ...p, name: a.name, first: a.first, last: a.last }))).join("g")
      .attr("class", "authority-point").attr("transform", p => `translate(${x(p.year)},0)`);
    points.append("circle").attr("class", "authority-hit").attr("r", p => Math.max(4, radius(p.count) + 1));
    points.append("circle").attr("class", "authority-bubble").attr("r", p => radius(p.count));
    const pointLabel = p => {
      const a = Math.max(p.start, domain[0], range ? range[0] : -Infinity);
      const b = Math.min(p.start + granularity - 1, domain[1], range ? range[1] : Infinity);
      return a === b ? `${a}` : `${a}–${b}`;
    };
    points.on("pointerenter pointermove", (event, p) => showTip(event, [p.name, pointLabel(p), `${fmt(p.count)} species described`]))
      .on("pointerleave", hideTip);
    points.append("title").text(p => `${p.name} · ${pointLabel(p)} · ${p.count} species`);

    row.append("rect").attr("class", "authority-bar-track").attr("x", BAR_LEFT).attr("y", -5)
      .attr("height", 10).attr("width", BAR_RIGHT - BAR_LEFT).attr("rx", 2);
    row.append("rect").attr("class", "authority-total-bar").attr("x", BAR_LEFT).attr("y", -5)
      .attr("height", 10).attr("width", a => bar(a.total)).attr("rx", 2)
      .on("pointerenter pointermove", (event, a) => showTip(event, [a.name, `${fmt(a.total)} species in selection`, `Recorded ${a.first}–${a.last}`]))
      .on("pointerleave", hideTip);
    row.append("text").attr("class", "authority-count").attr("x", W - 5).attr("text-anchor", "end")
      .attr("dy", ".34em").text(a => fmt(a.total));

    svg.append("g").attr("class", "discovery-axis").attr("transform", `translate(0,${bottomY})`)
      .call(d3.axisBottom(x).tickValues(ticks).tickSize(3).tickPadding(5).tickFormat(d3.format("d")));
    svg.append("text").attr("class", "discovery-axis-label").attr("x", BAR_LEFT).attr("y", bottomY + 15).text("0");
    svg.append("text").attr("class", "discovery-axis-label").attr("x", BAR_RIGHT).attr("y", bottomY + 15)
      .attr("text-anchor", "end").text(fmt(rows[0].total));

    const key = d3.select("#authority-size-key");
    key.selectAll("*").remove();
    const values = [...new Set([1, Math.max(1, Math.round(maxBubble / 4)), maxBubble])];
    const keyRows = key.selectAll("g").data(values).join("g").attr("transform", (d, i) => `translate(${12 + i * 58},14)`);
    keyRows.append("circle").attr("class", "authority-bubble").attr("r", radius);
    keyRows.append("text").attr("x", 12).attr("dy", ".34em").attr("class", "discovery-axis-label").text(fmt);
    updateFocus();
  }

  function init() {
    $("authority-top").addEventListener("change", event => { topN = Number(event.target.value); refresh(); });
    $("authority-focus-order").addEventListener("change", event => { restrictOrder = event.target.checked; refresh(); });
    $("authority-clear").addEventListener("click", () => { selected = null; updateFocus(); });
    TimeFilter.subscribe(refresh);
  }

  return { init, refresh, setGranularity, setOrderFocus, aggregate, hideTip };
})();
