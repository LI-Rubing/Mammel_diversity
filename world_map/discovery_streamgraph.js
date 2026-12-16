/* Discovery history — adapted from the original MDD streamgraph prototype.
 * Full-data overview, a zero-baseline focus chart, and linked time brushing.
 * D3 v7 and AnimalCards supply the rendering primitives and the shared data.
 */
const DiscoveryStreamgraph = (() => {
  const GROUPS = ["Rodentia", "Chiroptera", "Eulipotyphla", "Primates", "Artiodactyla", "Carnivora", "Other"];
  const COLORS = {
    Rodentia: "#527c9e", Chiroptera: "#97749f", Eulipotyphla: "#63875c",
    Primates: "#b88b43", Artiodactyla: "#b96859", Carnivora: "#4e8d8a", Other: "#a59c89"
  };
  const groupOf = sp => GROUPS.includes(sp.order) ? sp.order : "Other";
  const format = n => n.toLocaleString("en-US");
  const $ = id => document.getElementById(id);
  const W = 760, H = 248;
  const margin = { top: 24, right: 105, bottom: 32, left: 24 };

  let source = [];
  let model = null;
  let step = 5;
  let focus = null;
  let open = false;
  let expanded = false;
  let ready = false;
  let brush = null, brushLayer = null, xScale = null;
  let dragging = false;

  // Calendar-aligned bins, including incomplete first and last bins.
  // Each record contributes exactly once, including all 21 smaller orders.
  function aggregate(species, size = 5) {
    if (![1, 5].includes(size)) throw new RangeError("Expected one- or five-year bins");
    const valid = species.filter(s => Number.isInteger(s.year));
    if (!valid.length) return null;
    const minYear = Math.min(...valid.map(s => s.year));
    const maxYear = Math.max(...valid.map(s => s.year));
    const start = Math.floor(minYear / size) * size;
    const bins = [];
    for (let year = start; year <= maxYear; year += size) {
      const bin = { year, start: Math.max(year, minYear), end: Math.min(year + size, maxYear + 1), total: 0 };
      for (const group of GROUPS) bin[group] = 0;
      bins.push(bin);
    }
    for (const sp of valid) {
      const bin = bins[Math.floor((sp.year - start) / size)];
      bin[groupOf(sp)] += 1;
      bin.total += 1;
    }
    return { bins, minYear, maxYear, start, step: size };
  }

  function composition(species) {
    const counts = Object.fromEntries(GROUPS.map(g => [g, 0]));
    for (const s of species) counts[groupOf(s)]++;
    return GROUPS.map(group => ({ group, count: counts[group], share: species.length ? counts[group] / species.length : 0 }))
      .sort((a, b) => b.count - a.count || GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
  }

  function samples(bins) {
    // The final sample extends the last bin to its right edge, so a one-year
    // bin is never shown with zero width. StepAfter avoids invented extrema.
    const last = bins[bins.length - 1];
    return [...bins, { ...last, start: last.end }];
  }

  function rangeLabel(range = TimeFilter.getRange()) {
    return range ? (range[0] === range[1] ? `${range[0]}` : `${range[0]}–${range[1]}`) : "All years";
  }

  function updateLabels() {
    const range = TimeFilter.getRange();
    const label = rangeLabel(range);
    const n = ready ? TimeFilter.filter(source).length : 0;
    $("discovery-selection").textContent = ready ? `${label} · ${format(n)} species` : "Loading species…";
    $("discovery-active-filter").hidden = !range;
    $("discovery-active-years").textContent = label;
    $("discovery-active-years").title = ready ? `${format(n)} species across the atlas` : label;
    $("discovery-reset").disabled = !range;
  }

  function setFocus(group) {
    focus = focus === group ? null : group;
    updateFocus();
    renderDetail();
    renderComposition();
    AuthorityTimeline.setOrderFocus(focus, groupOf);
  }

  function updateFocus() {
    d3.select("#discovery-legend").selectAll("button")
      .attr("aria-pressed", group => String(focus === group));
    d3.select("#discovery-stream-svg").selectAll(".discovery-stream")
      .classed("is-dimmed", d => focus !== null && d.key !== focus);
    $("discovery-focus-clear").hidden = !focus;
  }

  function renderLegend() {
    const legend = d3.select("#discovery-legend").selectAll("button").data(GROUPS).join(enter => {
      const button = enter.append("button").attr("type", "button").attr("class", "discovery-legend-button");
      button.append("i").attr("class", "discovery-swatch").attr("aria-hidden", "true");
      button.append("span");
      return button;
    });
    legend.select("i").style("background-color", group => COLORS[group]);
    legend.select("span").text(group => group);
    legend.attr("title", group => `Inspect ${group} on a zero baseline`)
      .on("click", (event, group) => setFocus(group));
    updateFocus();
  }

  function axisYears(svg, x, y, ticks) {
    svg.append("g").attr("class", "discovery-axis").attr("transform", `translate(0,${y})`)
      .call(d3.axisBottom(x).tickValues(ticks).tickSize(3).tickPadding(5).tickFormat(d3.format("d")));
  }

  function yearTicks(maxTicks) {
    const domain = [model.minYear, model.maxYear + 1];
    const ticks = d3.ticks(...domain, maxTicks).filter(t => t > model.minYear && t < model.maxYear && Number.isInteger(t));
    // Keep endpoint labels and omit nearby interior ticks to avoid collisions.
    const gap = Math.max(1, (model.maxYear - model.minYear) * (maxTicks <= 3 ? .085 : .045));
    return [...new Set([model.minYear, ...ticks.filter(t => t - model.minYear >= gap && model.maxYear - t >= gap), model.maxYear])];
  }

  function syncBrush() {
    if (!brushLayer || !xScale) return;
    const range = TimeFilter.getRange();
    // The upper brush edge is exclusive; the stored end year is inclusive.
    const pixels = range ? [xScale(range[0]), xScale(range[1] + 1)] : null;
    brushLayer.call(brush.move, pixels);
  }

  function rangeFromPixels(selection) {
    if (!selection || !model) return null;
    const [left, right] = selection.map(xScale.invert);
    // Select whole displayed bins on direct user brushing. External selections
    // (e.g. the chord brush) retain their exact inclusive bounds.
    const a = Math.floor((left - model.start + 1e-7) / step) * step + model.start;
    const b = Math.ceil((right - model.start - 1e-7) / step) * step + model.start - 1;
    return [Math.max(model.minYear, a), Math.min(model.maxYear, Math.max(a, b))];
  }

  function hideTip() {
    $("discovery-tip").hidden = true;
    d3.select("#discovery-stream-svg .discovery-hover-line").attr("visibility", "hidden");
  }

  function showTip(event, bin) {
    const tip = $("discovery-tip");
    const title = document.createElement("strong");
    title.textContent = bin.start === bin.end - 1 ? `${bin.start}` : `${bin.start}–${bin.end - 1}`;
    const total = document.createElement("span");
    total.textContent = `${format(bin.total)} species described`;
    const rows = focus ? [focus] : GROUPS.filter(g => bin[g] > 0).sort((a, b) => bin[b] - bin[a]);
    tip.replaceChildren(title, total, ...rows.map(group => {
      const line = document.createElement("span");
      line.textContent = `${group}: ${format(bin[group])}`;
      return line;
    }));
    tip.hidden = false;
    positionTip(tip, event);
  }

  function positionTip(tip, event) {
    const left = Math.min(event.clientX + 13, window.innerWidth - tip.offsetWidth - 8);
    const top = event.clientY + 13 + tip.offsetHeight > window.innerHeight
      ? event.clientY - tip.offsetHeight - 12 : event.clientY + 13;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  }

  function renderStream() {
    if (!model) return;
    hideTip();
    dragging = false;
    const svg = d3.select("#discovery-stream-svg");
    svg.selectAll("*").remove();
    const x = d3.scaleLinear().domain([model.minYear, model.maxYear + 1]).range([margin.left, W - margin.right]);
    xScale = x;
    const plotBottom = H - margin.bottom;
    const maxTotal = d3.max(model.bins, d => d.total) || 1;
    const y = d3.scaleLinear().domain([-maxTotal / 2, maxTotal / 2]).nice().range([plotBottom - 8, margin.top + 8]);
    const stacked = d3.stack().keys(GROUPS).offset(d3.stackOffsetSilhouette)(samples(model.bins));
    const area = d3.area().x(d => x(d.data.start)).y0(d => y(d[0])).y1(d => y(d[1])).curve(d3.curveStepAfter);
    const ticks = yearTicks(6);

    svg.append("g").selectAll("line").data(ticks).join("line")
      .attr("class", "discovery-grid").attr("x1", x).attr("x2", x)
      .attr("y1", margin.top).attr("y2", plotBottom);
    svg.append("line").attr("class", "discovery-baseline")
      .attr("x1", margin.left).attr("x2", W - margin.right).attr("y1", y(0)).attr("y2", y(0));
    svg.append("g").selectAll("path").data(stacked).join("path")
      .attr("class", "discovery-stream").attr("fill", d => COLORS[d.key]).attr("d", area);
    axisYears(svg, x, plotBottom, ticks);
    svg.append("text").attr("class", "discovery-axis-label").attr("x", margin.left).attr("y", 13)
      .text(`Vertical thickness = species / ${step === 1 ? "year" : "5 years"}`);
    // A reference segment gives the otherwise baseline-free thickness a scale.
    const unit = Math.max(1, d3.tickStep(0, maxTotal, 4));
    const sx = W - 82, sy = margin.top + 6;
    const scaleHeight = Math.abs(y(0) - y(unit));
    svg.append("line").attr("class", "discovery-scale-key").attr("x1", sx).attr("x2", sx)
      .attr("y1", sy).attr("y2", sy + scaleHeight);
    svg.append("line").attr("class", "discovery-scale-key").attr("x1", sx - 3).attr("x2", sx + 3).attr("y1", sy).attr("y2", sy);
    svg.append("line").attr("class", "discovery-scale-key").attr("x1", sx - 3).attr("x2", sx + 3).attr("y1", sy + scaleHeight).attr("y2", sy + scaleHeight);
    svg.append("text").attr("class", "discovery-axis-label").attr("x", sx + 7).attr("y", sy + 9).text(`${format(unit)} species`);

    const hover = svg.append("line").attr("class", "discovery-hover-line").attr("visibility", "hidden")
      .attr("y1", margin.top).attr("y2", plotBottom);
    brush = d3.brushX().extent([[margin.left, margin.top], [W - margin.right, plotBottom]])
      .on("start", event => { if (event.sourceEvent) { dragging = true; hideTip(); } })
      .on("end", event => {
        if (!event.sourceEvent) return; // ignore brush.move, including cross-view synchronization
        dragging = false;
        TimeFilter.setRange(rangeFromPixels(event.selection), "discovery");
        syncBrush(); // also snap when the stored range did not change
      });
    brushLayer = svg.append("g").attr("class", "discovery-brush").call(brush);
    brushLayer.on("pointermove", event => {
      if (dragging || event.buttons) return;
      const [px] = d3.pointer(event, svg.node());
      const yr = Math.min(model.maxYear, Math.max(model.minYear, Math.floor(x.invert(px))));
      const index = Math.floor((yr - model.start) / step);
      const bin = model.bins[index];
      if (!bin) return;
      const mid = x((bin.start + bin.end) / 2);
      hover.attr("x1", mid).attr("x2", mid).attr("visibility", "visible");
      showTip(event, bin);
    }).on("pointerleave", hideTip);
    updateFocus();
    syncBrush();
  }

  function renderDetail() {
    if (!ready || !model) return;
    const svg = d3.select("#discovery-focus-svg");
    svg.selectAll("*").remove();
    const width = 365, height = 145, left = 38, right = 10, top = 10, bottom = 25;
    const key = focus || "total";
    // All individual orders use the same zero baseline and y scale. The total
    // overview has its own (larger) scale, visibly labelled on the axis.
    const max = focus ? d3.max(model.bins, b => d3.max(GROUPS, g => b[g])) : d3.max(model.bins, b => b.total);
    const x = d3.scaleLinear().domain([model.minYear, model.maxYear + 1]).range([left, width - right]);
    const y = d3.scaleLinear().domain([0, Math.max(1, max || 0)]).nice(3).range([height - bottom, top]);
    const range = TimeFilter.getRange();
    if (range) svg.append("rect").attr("class", "discovery-range-shade")
      .attr("x", x(range[0])).attr("width", Math.max(0, x(range[1] + 1) - x(range[0])))
      .attr("y", top).attr("height", height - bottom - top);
    svg.append("g").attr("class", "discovery-axis").attr("transform", `translate(${left},0)`)
      .call(d3.axisLeft(y).ticks(3).tickFormat(d3.format("d")).tickSize(-(width - left - right)))
      .call(g => g.select(".domain").remove())
      .call(g => g.selectAll(".tick line").attr("class", "discovery-grid"));
    const pts = samples(model.bins);
    const color = focus ? COLORS[focus] : "#8a8374";
    svg.append("path").datum(pts).attr("fill", color).attr("fill-opacity", .5)
      .attr("d", d3.area().x(d => x(d.start)).y0(y(0)).y1(d => y(d[key])).curve(d3.curveStepAfter));
    svg.append("path").datum(pts).attr("fill", "none").attr("stroke", color).attr("stroke-width", 1.6)
      .attr("d", d3.line().x(d => x(d.start)).y(d => y(d[key])).curve(d3.curveStepAfter));
    axisYears(svg, x, height - bottom, yearTicks(3));
    $("discovery-focus-title").textContent = focus ? focus : "All orders";
    $("discovery-focus-note").textContent = `Zero baseline · species / ${step === 1 ? "year" : "5 years"}`;
    svg.attr("aria-label", `${focus || "All orders"}, species per ${step === 1 ? "year" : "five-year interval"}, zero baseline`);
  }

  function renderComposition() {
    if (!ready) return;
    const rows = composition(TimeFilter.filter(source));
    const buttons = d3.select("#discovery-composition").selectAll("button").data(rows, d => d.group).join(enter => {
      const row = enter.append("button").attr("type", "button").attr("class", "discovery-composition-row");
      row.append("span").attr("class", "discovery-comp-name");
      row.append("span").attr("class", "discovery-comp-track").append("i");
      row.append("span").attr("class", "discovery-comp-number");
      return row;
    });
    buttons.order().attr("aria-pressed", d => String(focus === d.group))
      .attr("title", d => `${d.group}: ${format(d.count)} species (${(d.share * 100).toFixed(1)}%)`)
      .on("click", (event, d) => setFocus(d.group));
    buttons.select(".discovery-comp-name").text(d => d.group);
    buttons.select(".discovery-comp-track i").style("width", d => `${d.share * 100}%`).style("background-color", d => COLORS[d.group]);
    buttons.select(".discovery-comp-number").text(d => `${format(d.count)} · ${(d.share * 100).toFixed(1)}%`);
  }

  function refreshTime() {
    updateLabels();
    if (!ready || !open) return;
    syncBrush();
    renderDetail();
    renderComposition();
  }

  function renderAll() {
    if (!ready || !open) return;
    $("discovery-loading").hidden = true;
    $("discovery-content").hidden = false;
    renderLegend();
    renderStream();
    renderDetail();
    renderComposition();
    updateLabels();
    AuthorityTimeline.refresh();
  }

  function setGranularity(value) {
    if (!ready || step === value) return;
    step = value;
    model = aggregate(source, step);
    $("discovery-one-year").setAttribute("aria-pressed", String(step === 1));
    $("discovery-five-year").setAttribute("aria-pressed", String(step === 5));
    AuthorityTimeline.setGranularity(step);
    renderAll();
  }

  function setOpen(value) {
    open = value;
    $("discovery-panel").hidden = !open;
    $("discovery-open").classList.toggle("on", open);
    $("discovery-open").setAttribute("aria-expanded", String(open));
    if (open) renderAll();
    else { hideTip(); AuthorityTimeline.hideTip(); }
  }

  function init() {
    $("discovery-open").addEventListener("click", () => setOpen(!open));
    $("discovery-close").addEventListener("click", () => setOpen(false));
    $("discovery-expand").addEventListener("click", () => {
      expanded = !expanded;
      $("discovery-panel").classList.toggle("is-expanded", expanded);
      $("discovery-expand").textContent = expanded ? "Smaller" : "Expand";
      $("discovery-expand").setAttribute("aria-pressed", String(expanded));
    });
    $("discovery-reset").addEventListener("click", () => TimeFilter.reset("discovery"));
    $("discovery-clear-global").addEventListener("click", () => TimeFilter.reset("topbar"));
    $("discovery-one-year").addEventListener("click", () => setGranularity(1));
    $("discovery-five-year").addEventListener("click", () => setGranularity(5));
    $("discovery-focus-clear").addEventListener("click", () => { if (focus) setFocus(focus); });
    TimeFilter.subscribe(refreshTime);
    updateLabels();
    AnimalCards.load().then(() => {
      if (!AnimalCards.isReady()) {
        $("discovery-loading").textContent = "Could not load species data. Open the project using a local HTTP server.";
        return;
      }
      source = AnimalCards.allSpecies().filter(s => Number.isInteger(s.year));
      model = aggregate(source, step);
      if (!model) { $("discovery-loading").textContent = "No valid description years."; return; }
      ready = true;
      $("discovery-one-year").disabled = false;
      $("discovery-five-year").disabled = false;
      updateLabels();
      renderAll();
    });
  }

  return { init, isOpen: () => open, close: () => setOpen(false), aggregate, composition, groupOf, positionTip };
})();
