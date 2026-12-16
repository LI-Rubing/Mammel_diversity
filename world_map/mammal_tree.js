/* the tree */
const MammalTree = (() => {
  const RANK_NAMES = ["Phylum", "Class", "Order", "Family", "Genus", "Species"];
  const ROW = 20;
  const LVL = 170;
  const PAD_L = 110;
  const PAD_R = 250;
  const PAD_Y = 20;
  const HEAD_H = 24;
  const DEPTH = RANK_NAMES.length - 1;
  const W = PAD_L + DEPTH * LVL + PAD_R;
  const levelX = k => PAD_L + k * LVL;
  const BASE_OPEN = ["phylum:Chordata", "class:Mammalia"];   // start with orders open

  let root = null;
  const index = new Map();
  let open = new Set(BASE_OPEN);
  let selected = null;
  let pathKeys = new Set();
  let pos = new Map();             // so the view doesn't jump
  let threatView = false;
  let mode = "min";

  let widget, scroll, inner, svg, g, msg, tip;
  const $ = id => document.getElementById(id);
  const fmt = n => n.toLocaleString();
  const cut = (s, k) => s.length > k ? s.slice(0, k - 1) + "…" : s;

  /* build it */

  function build() {
    if (root) return true;
    if (!AnimalCards.isReady()) return false;

    const mk = (rank, name, children) => {
      children.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      const node = { key: `${rank}:${name}`, rank, name, children, n: d3.sum(children, c => c.n),
        a: d3.sum(children, c => c.a), t: d3.sum(children, c => c.t), d: d3.sum(children, c => c.d) };
      node.range = AnimalCards.rangeOf(node);
      for (const c of children) c.up = node;
      index.set(node.key, node);
      return node;
    };
    const leaf = sp => {
      const node = { key: "species:" + sp.id, rank: "species", name: sp.name, sci: sp.sci, iucn: sp.iucn, id: sp.id, n: 1, ...AnimalCards.threatOf(sp) };
      index.set(node.key, node);
      return node;
    };

    const groups = d3.group(AnimalCards.filteredSpecies(), s => s.order, s => s.family, s => s.genus);
    const orders = [...groups].map(([o, fams]) =>
      mk("order", o, [...fams].map(([f, gens]) =>
        mk("family", f, [...gens].map(([g, sps]) =>
          mk("genus", g, sps.map(leaf)))))));
    // phylum/class are hardcoded, all mammals anyway
    root = mk("phylum", "Chordata", [mk("class", "Mammalia", orders)]);
    return true;
  }

  function chain(sp) {
    if (!build()) return null;
    const node = index.get("species:" + sp.id);
    if (!node) return null;
    const out = [];
    for (let n = node; n; n = n.up) out.unshift(n);
    return out;
  }

  function lineage(sp) {
    const c = chain(sp);
    return c ? c.map(n => ({ rank: n.rank, name: n.name, n: n.n })) : null;
  }


  /* only open the path to this one */
  function select(sp, resetOpen = true) {
    const c = chain(sp);
    if (!c) return;
    selected = sp.id;
    pathKeys = new Set(c.map(n => n.key));
    if (resetOpen) open = new Set([...BASE_OPEN, ...c.slice(0, -1).map(n => n.key)]);
  }

  function show(sp) {
    select(sp);
    if (mode === "min") setMode("open");
    else render(null, true);
  }

  function highlight(sp) {
    if (selected === sp.id) return;
    select(sp);
    if (mode !== "min") render(null, true);
  }

  /* buttons */

  function init() {
    widget = $("tree-widget");
    scroll = $("tree-scroll");
    scroll.innerHTML = '<p class="tt-msg" hidden></p><div class="tt-inner"><div class="tt-head"></div><svg></svg></div>';
    msg = scroll.querySelector(".tt-msg");
    inner = scroll.querySelector(".tt-inner");
    svg = d3.select(inner.querySelector("svg"));
    g = svg.append("g");
    inner.querySelector(".tt-head").innerHTML =
      RANK_NAMES.map((n, k) => `<span style="left:${levelX(k)}px">${n}</span>`).join("");

    tip = document.createElement("div");
    tip.id = "tree-tip";
    document.body.appendChild(tip);

    $("tree-threat").addEventListener("click", () => setThreat(!threatView));
    $("tree-pill2").addEventListener("click", () => { setThreat(true, false); setMode("open"); });
    $("tree-pill").addEventListener("click", () => setMode("open"));
    $("tree-min").addEventListener("click", () => setMode("min"));
    $("tree-size").addEventListener("click", () => setMode(mode === "big" ? "open" : "big"));
    $("tree-explore").addEventListener("click", () => setMode(mode === "big" ? "min" : "big"));
    setMode("min");
  }

  function setThreat(on, redraw = true) {
    threatView = on;
    $("tree-threat").classList.toggle("on", on);
    widget.querySelector(".tt-title small").textContent = on
      ? "Fill = lowest possible threatened share, ring = highest; same colour means little doubt" : "Click a node to open or close it";
    if (redraw && mode !== "min") render(null, false);
  }

  function setMode(m) {
    mode = m;
    if (m === "big") closeOtherViews("tree");
    widget.dataset.mode = m;
    const b = $("tree-size");
    b.textContent = m === "big" ? "⤡" : "⤢";
    b.title = m === "big" ? "Smaller" : "Larger";
    $("tree-explore").classList.toggle("on", m === "big");
    if (m !== "min") render(null, selected !== null);
  }

  const showMsg = t => {
    msg.hidden = t === null;
    inner.hidden = t !== null;
    if (t !== null) msg.textContent = t;
  };


  const radius = d => Math.min(8.5, 4 + 1.3 * Math.log10(d.data.n));
  /* thicker = more species */
  /* color = low end */
  const heat = v => d3.interpolateYlOrRd(0.1 + 0.9 * Math.min(v / 0.6, 1));
  const thick = n => 1 + 2.4 * Math.log10(n);

  /* redraw (root on the left) */
  function render(anchorKey, focus) {
    if (!build()) {
      showMsg("Loading…");
      AnimalCards.load().then(() => {
        if (mode === "min") return;
        if (AnimalCards.isReady()) render(anchorKey, focus); else showMsg("Could not load species data (" + (AnimalCards.getLoadError() || {}).message + ").");
      });
      return;
    }
    if (!root.n) { showMsg("No mammals described in the selected years."); return; }
    showMsg(null);

    const oldY = anchorKey && pos.has(anchorKey) ? pos.get(anchorKey).y : null;
    const oldTop = scroll.scrollTop;

    const h = d3.hierarchy(root, d => open.has(d.key) ? d.children : null);
    d3.tree().nodeSize([ROW, LVL]).separation(() => 1)(h);
    let x0 = Infinity, x1 = -Infinity;
    h.each(d => { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); });

    const height = Math.max(x1 - x0 + 2 * PAD_Y, scroll.clientHeight - HEAD_H);
    inner.style.width = W + "px";
    svg.attr("width", W).attr("height", height);
    const off = (height - (x1 - x0 + 2 * PAD_Y)) / 2;
    const X = d => levelX(d.depth);
    const Y = d => d.x - x0 + PAD_Y + off;
    pos = new Map();
    h.each(d => pos.set(d.data.key, { x: X(d), y: Y(d) }));

    // guide lines + roots
    g.selectAll("*").remove();
    const bg = g.append("g");
    for (let k = 0; k <= DEPTH; k++)
      bg.append("line").attr("class", "tl-guide").attr("x1", levelX(k)).attr("x2", levelX(k)).attr("y1", 0).attr("y2", height);
    const rx = X(h), ry = Y(h), w0 = thick(root.n);
    for (const dy of [-26, -9, 10, 28])
      bg.append("path").attr("class", "tl-link root").attr("stroke-width", w0 * 0.45)
        .attr("d", `M${rx - 28},${ry} C${rx - 40},${ry} ${rx - 52},${ry + dy * 0.4} ${rx - 78},${ry + dy}`);
    bg.append("path").attr("class", "tl-link root").attr("stroke-width", w0)
      .attr("d", `M${rx},${ry} L${rx - 40},${ry}`);

    const lg = g.append("g");
    lg.selectAll("path").data(h.links().sort((a, b) => b.target.data.n - a.target.data.n)).join("path")
      .attr("class", d => "tl-link" + (pathKeys.has(d.source.data.key) && pathKeys.has(d.target.data.key) ? " hl" : ""))
      .attr("stroke-width", d => thick(d.target.data.n))
      .attr("d", d => {
        const px = X(d.source), py = Y(d.source), cx = X(d.target), cy = Y(d.target), mx = (px + cx) / 2;
        return `M${px},${py} C${mx},${py} ${mx},${cy} ${cx},${cy}`;
      });

    const node = g.append("g").selectAll("g.tl-node").data(h.descendants(), d => d.data.key).join("g")
      .attr("class", "tl-node")
      .attr("transform", d => `translate(${X(d)},${Y(d)})`)
      .on("click", (e, d) => onClick(d))
      .on("pointermove", (e, d) => showTip(d, e.clientX, e.clientY))
      .on("pointerleave", hideTip);

    // threat view: fill = low end, ring = high end
    const ringed = d => threatView && d.data.rank !== "species" && d.data.range;
    node.append("circle")
      .attr("r", d => (d.children ? 3.5 : radius(d) + (d.data.rank === "species" && d.data.id === selected ? 2 : 0)) + (ringed(d) ? 1.5 : 0))
      .attr("class", d => {
        const dt = d.data;
        return "tl-c " + (dt.rank === "species" ? "leaf" : d.children ? "open" : "closed") +
          (pathKeys.has(dt.key) ? " hl" : "") + (dt.rank === "species" && dt.id === selected ? " sel" : "");
      })
      .style("fill", d => d.data.rank === "species" ? `var(--iucn-${d.data.iucn})`
        : threatView && d.data.range ? heat(d.data.range.lo) : null)
      .style("stroke", d => ringed(d) ? heat(d.data.range.hi) : null)
      .style("stroke-width", d => ringed(d) ? 3 : null);

    node.append("text")
      .attr("class", d => "tl-t" + (pathKeys.has(d.data.key) ? " hl" : ""))
      .attr("text-anchor", d => d.children ? "end" : "start")
      .attr("x", d => d.children ? -4 : radius(d) + 6)
      .attr("y", d => d.children ? -9 : 4)
      .each(function (d) {
        const t = d3.select(this);
        t.append("tspan").text(cut(d.data.name, d.data.rank === "species" ? 24 : 20));
        if (d.data.rank !== "species") t.append("tspan").attr("class", "tl-n").attr("dx", 4).text(fmt(d.data.n));
        if (threatView && d.data.rank !== "species" && d.data.rank !== "phylum" && d.data.rank !== "class")
          t.append("tspan").attr("class", "tl-r").attr("dx", 5).text(AnimalCards.rangeText(d.data.range));
      });

    // keep scroll sane
    if (oldY !== null && pos.has(anchorKey)) {
      scroll.scrollTop = oldTop + (pos.get(anchorKey).y - oldY);
    } else if (focus && selected !== null && pos.has("species:" + selected)) {
      const p = pos.get("species:" + selected);
      scroll.scrollLeft = Math.max(0, p.x - scroll.clientWidth / 2);
      scroll.scrollTop = Math.max(0, HEAD_H + p.y - scroll.clientHeight / 2);
    } else {
      scroll.scrollLeft = 0;
      scroll.scrollTop = Math.max(0, HEAD_H + ry - scroll.clientHeight / 2);
    }
  }

  function onClick(d) {
    const dt = d.data;
    if (dt.rank === "species") {
      select({ id: dt.id }, false);
    } else if (open.has(dt.key)) {
      open.delete(dt.key);
    } else {
      open.add(dt.key);
    }
    render(dt.key, false);
  }

  /* tooltip */

  function el(tag, text) {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  }

  function showTip(d, x, y) {
    const dt = d.data;
    const rows = [el("strong", dt.name)];
    if (dt.rank === "species") {
      rows.push(el("span", dt.sci), el("span", `${AnimalCards.IUCN_LABEL[dt.iucn]} (${dt.iucn})`));
    } else {
      rows.push(el("span", `${dt.rank} · ${fmt(dt.n)} species`));
      if (dt.range && dt.rank !== "phylum" && dt.rank !== "class")
        rows.push(el("span", `Threatened: ${AnimalCards.rangeText(dt.range)} (${AnimalCards.rangeTip(dt.range)})`));
      if (dt.rank === "phylum" || dt.rank === "class") rows.push(el("span", "Same for every species in this data"));
      else rows.push(el("span", d.children ? "Click to close" : "Click to open"));
    }
    tip.replaceChildren(...rows);
    tip.style.opacity = 1;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = (x + 14 + w > innerWidth ? x - 14 - w : x + 14) + "px";
    tip.style.top = (y + 14 + h > innerHeight ? y - 14 - h : y + 14) + "px";
  }
  const hideTip = () => { if (tip) tip.style.opacity = 0; };

  function refreshTime() {
    root = null;
    index.clear();
    pos.clear();
    if (selected !== null) {
      const c = chain({ id: selected });
      if (!c) { selected = null; pathKeys.clear(); }
      else pathKeys = new Set(c.map(n => n.key));
    }
    if (mode !== "min") render(null, false);
    hideTip();
  }

  const shrink = () => { if (mode === "big") setMode("min"); };

  return { init, show, highlight, lineage, refreshTime, shrink };
})();
