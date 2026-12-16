/* =====================================================================
 * 哺乳动物树（Mammal tree）
 *
 * 把全部 6904 个物种按  门 → 纲 → 目 → 科 → 属 → 种  画成一棵可展开的树，放在地图左上角，
 *   也可以从顶栏右侧的按钮打开成大窗口自由探索。画成一棵从左向右生长的树（根在最左边）：树干 = 纲，主枝 = 目，
 *   次级枝 = 科，小枝 = 属，叶子 = 物种；枝越粗，该类群的物种越多。
 *   - 门（Chordata）和纲（Mammalia）是固定的：数据集里全是哺乳动物，所以所有物种都在这两级之下，
 *     这两级不是从数据里读出来的。目、科、属、种来自 species.json。
 *   - 节点大小 = 该类群物种数（对数刻度）；叶子（物种）的颜色 = 它的 IUCN 保护等级。
 *   - 点击节点展开/收起；选中一个物种时，从根到它的那条路径用强调色高亮，并自动展开、滚动到它。
 *
 * 对外接口：
 *   MammalTree.init()           绑定左上角的控件，页面初始化时调用一次
 *   MammalTree.show(sp)         打开树（如果是收起状态），并定位到物种 sp（卡片里的按钮用）
 *   MammalTree.highlight(sp)    树已打开时，同步高亮到物种 sp（展开卡片时调用）；收起时只记下，不弹出
 *   MammalTree.lineage(sp)      返回物种的谱系 [{rank, name, n}]，n 是该类群的物种数（卡片详情用）
 *
 * 依赖：d3、AnimalCards（取全部物种）。树在第一次用到时才构建。
 * 树的状态：open（展开了哪些节点）、selected（选中的物种 id）、mode（min 收起 / open 小窗 / big 大窗）。
 * ===================================================================== */
const MammalTree = (() => {
  const RANK_NAMES = ["Phylum", "Class", "Order", "Family", "Genus", "Species"];
  const ROW = 20;          // 同一层相邻节点的纵向间距（树从左向右长，同层节点上下排开）
  const LVL = 170;         // 层级之间的横向间距
  const PAD_L = 110;       // 左侧留白：树根和根节点的标签
  const PAD_R = 250;       // 右侧留白：树梢的标签
  const PAD_Y = 20;
  const HEAD_H = 24;       // 顶部"门 纲 目…"表头的高度（计算滚动位置时要算上）
  const DEPTH = RANK_NAMES.length - 1;                 // 根在第 0 层，物种在第 5 层
  const W = PAD_L + DEPTH * LVL + PAD_R;               // 画布总宽固定，展开收起时横向不会跳
  const levelX = k => PAD_L + k * LVL;                 // 第 k 层的横坐标（根在最左边）
  const BASE_OPEN = ["phylum:Chordata", "class:Mammalia"];   // 初始状态：展开到"目"这一层

  let root = null;                 // 树的数据（第一次用到时构建）
  const index = new Map();         // key → 节点，用于按 key 取节点和沿 up 回溯谱系
  let open = new Set(BASE_OPEN);   // 展开了的节点 key
  let selected = null;             // 选中的物种 id
  let pathKeys = new Set();        // 选中物种的路径上的节点 key，用于高亮
  let pos = new Map();             // 上一次渲染时各节点的位置 key → {x, y}，用于点击后保持视线不跳
  let threatView = false;          // 不确定性视图：节点按受威胁比例着色，并标出区间
  let mode = "min";                // "min" 收起成按钮 | "open" 小窗 | "big" 大窗

  let widget, scroll, inner, svg, g, msg, tip;
  const $ = id => document.getElementById(id);
  const fmt = n => n.toLocaleString();
  const cut = (s, k) => s.length > k ? s.slice(0, k - 1) + "…" : s;

  /* ------------------------------ 构建数据 ------------------------------ */

  /** 把物种列表按 目→科→属 分组，建成树。数据没加载完时返回 false。 */
  function build() {
    if (root) return true;
    if (!AnimalCards.isReady()) return false;

    // mk：创建一个类群节点。children 按物种数从多到少排（相同则按名字），n = 下面的物种总数
    const mk = (rank, name, children) => {
      children.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      const node = { key: `${rank}:${name}`, rank, name, children, n: d3.sum(children, c => c.n),
        a: d3.sum(children, c => c.a), t: d3.sum(children, c => c.t), d: d3.sum(children, c => c.d) };
      node.range = AnimalCards.rangeOf(node);       // 受威胁比例区间 {lo, hi}（不确定性视图）
      for (const c of children) c.up = node;        // 记下父节点，用来回溯谱系
      index.set(node.key, node);
      return node;
    };
    const leaf = sp => {
      const node = { key: "species:" + sp.id, rank: "species", name: sp.name, sci: sp.sci, iucn: sp.iucn, id: sp.id, n: 1, ...AnimalCards.threatOf(sp) };
      index.set(node.key, node);
      return node;
    };

    // d3.group 的三层键依次是 目、科、属；每层的值是下一层的 Map，最后一层是物种数组
    const groups = d3.group(AnimalCards.filteredSpecies(), s => s.order, s => s.family, s => s.genus);
    const orders = [...groups].map(([o, fams]) =>
      mk("order", o, [...fams].map(([f, gens]) =>
        mk("family", f, [...gens].map(([g, sps]) =>
          mk("genus", g, sps.map(leaf)))))));
    // 门和纲是固定的（数据集只有哺乳动物），不是从数据里读出来的
    root = mk("phylum", "Chordata", [mk("class", "Mammalia", orders)]);
    return true;
  }

  /** 从根到物种的节点链（含根和物种本身）；找不到返回 null */
  function chain(sp) {
    if (!build()) return null;
    const node = index.get("species:" + sp.id);
    if (!node) return null;
    const out = [];
    for (let n = node; n; n = n.up) out.unshift(n);
    return out;
  }

  /** 物种的谱系，供卡片详情画"位置"小节 */
  function lineage(sp) {
    const c = chain(sp);
    return c ? c.map(n => ({ rank: n.rank, name: n.name, n: n.n })) : null;
  }

  /* ------------------------------ 选中与定位 ------------------------------ */

  /**
   * 选中一个物种：记下它的路径，并（resetOpen 为真时）只展开这条路径，其余收起，
   * 这样画面里只有"从根到它"的这一支被展开，一眼能看清位置。
   */
  function select(sp, resetOpen = true) {
    const c = chain(sp);
    if (!c) return;
    selected = sp.id;
    pathKeys = new Set(c.map(n => n.key));
    if (resetOpen) open = new Set([...BASE_OPEN, ...c.slice(0, -1).map(n => n.key)]);
  }

  function show(sp) {
    select(sp);
    if (mode === "min") setMode("open");        // setMode 会渲染并滚动到选中的物种
    else render(null, true);
  }

  function highlight(sp) {
    if (selected === sp.id) return;             // 同一个物种不重复处理（避免搜索时反复重置展开状态）
    select(sp);
    if (mode !== "min") render(null, true);
  }

  /* ------------------------------ 控件 ------------------------------ */

  function init() {
    widget = $("tree-widget");
    scroll = $("tree-scroll");
    // 结构：scroll > inner > [表头 + svg]。表头用 sticky 固定在顶部，随横向滚动一起移动
    scroll.innerHTML = '<p class="tt-msg" hidden></p><div class="tt-inner"><div class="tt-head"></div><svg></svg></div>';
    msg = scroll.querySelector(".tt-msg");
    inner = scroll.querySelector(".tt-inner");
    svg = d3.select(inner.querySelector("svg"));
    g = svg.append("g");
    // 顶部的层级标签（门/纲/目…）：sticky 贴在可见区域顶部，纵向滚动时不会跑掉
    inner.querySelector(".tt-head").innerHTML =
      RANK_NAMES.map((n, k) => `<span style="left:${levelX(k)}px">${n}</span>`).join("");

    tip = document.createElement("div");
    tip.id = "tree-tip";
    document.body.appendChild(tip);

    $("tree-threat").addEventListener("click", () => setThreat(!threatView));
    $("tree-pill2").addEventListener("click", () => { setThreat(true, false); setMode("open"); });   // 左上角的第二个按钮：直接打开不确定性视图
    $("tree-pill").addEventListener("click", () => setMode("open"));
    $("tree-min").addEventListener("click", () => setMode("min"));
    $("tree-size").addEventListener("click", () => setMode(mode === "big" ? "open" : "big"));
    $("tree-explore").addEventListener("click", () => setMode(mode === "big" ? "min" : "big"));   // 顶栏按钮
    setMode("min");
  }

  /** 开/关不确定性视图（节点按受威胁比例着色，并标出区间） */
  function setThreat(on, redraw = true) {
    threatView = on;
    $("tree-threat").classList.toggle("on", on);
    widget.querySelector(".tt-title small").textContent = on
      ? "Colour = lowest possible threatened share; label shows the range" : "Click a node to open or close it";
    if (redraw && mode !== "min") render(null, false);
  }

  function setMode(m) {
    mode = m;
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

  /* ------------------------------ 绘制 ------------------------------ */

  /** 节点半径：随物种数（对数）变大，最小 4、最大 8.5 */
  const radius = d => Math.min(8.5, 4 + 1.3 * Math.log10(d.data.n));
  /** 树枝粗细：随该类群物种数（对数）变粗，树干最粗 */
  /** 不确定性视图的节点颜色：受威胁比例下限，0% 浅黄 → 60%+ 深红 */
  const heat = v => d3.interpolateYlOrRd(0.1 + 0.9 * Math.min(v / 0.6, 1));
  const thick = n => 1 + 2.4 * Math.log10(n);

  /**
   * 重绘整棵可见的树（根在最左边，向右生长）。
   * @param anchorKey 刚被点击的节点 key：重绘后让它在屏幕上的位置保持不变（否则树整体重新居中，视线会跳）
   * @param focus     是否滚动到选中的物种
   */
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

    // 只把"已展开节点的孩子"交给 d3 布局，收起的节点就是叶子。
    // d3.tree 里 d.x 是同层内的位置（我们当纵坐标），d.y 是离根的距离（固定的层距，我们用 levelX 代替）
    const h = d3.hierarchy(root, d => open.has(d.key) ? d.children : null);
    d3.tree().nodeSize([ROW, LVL]).separation(() => 1)(h);
    let x0 = Infinity, x1 = -Infinity;
    h.each(d => { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); });

    const height = Math.max(x1 - x0 + 2 * PAD_Y, scroll.clientHeight - HEAD_H);
    inner.style.width = W + "px";
    svg.attr("width", W).attr("height", height);
    const off = (height - (x1 - x0 + 2 * PAD_Y)) / 2;      // 树比窗口矮时垂直居中
    const X = d => levelX(d.depth);
    const Y = d => d.x - x0 + PAD_Y + off;
    pos = new Map();
    h.each(d => pos.set(d.data.key, { x: X(d), y: Y(d) }));

    // 背景：每层一条淡淡的竖参考线 + 根节点左边的树根
    g.selectAll("*").remove();
    const bg = g.append("g");
    for (let k = 0; k <= DEPTH; k++)
      bg.append("line").attr("class", "tl-guide").attr("x1", levelX(k)).attr("x2", levelX(k)).attr("y1", 0).attr("y2", height);
    const rx = X(h), ry = Y(h), w0 = thick(root.n);
    for (const dy of [-26, -9, 10, 28])         // 几条弯曲的根
      bg.append("path").attr("class", "tl-link root").attr("stroke-width", w0 * 0.45)
        .attr("d", `M${rx - 28},${ry} C${rx - 40},${ry} ${rx - 52},${ry + dy * 0.4} ${rx - 78},${ry + dy}`);
    bg.append("path").attr("class", "tl-link root").attr("stroke-width", w0)
      .attr("d", `M${rx},${ry} L${rx - 40},${ry}`);

    // 树枝：从父节点向右弯曲到子节点，粗细 = 子类群的物种数；路径上的用强调色
    const lg = g.append("g");
    lg.selectAll("path").data(h.links().sort((a, b) => b.target.data.n - a.target.data.n)).join("path")
      .attr("class", d => "tl-link" + (pathKeys.has(d.source.data.key) && pathKeys.has(d.target.data.key) ? " hl" : ""))
      .attr("stroke-width", d => thick(d.target.data.n))
      .attr("d", d => {
        const px = X(d.source), py = Y(d.source), cx = X(d.target), cy = Y(d.target), mx = (px + cx) / 2;
        return `M${px},${py} C${mx},${py} ${mx},${cy} ${cx},${cy}`;
      });

    // 节点：圆点 + 标签
    const node = g.append("g").selectAll("g.tl-node").data(h.descendants(), d => d.data.key).join("g")
      .attr("class", "tl-node")
      .attr("transform", d => `translate(${X(d)},${Y(d)})`)
      .on("click", (e, d) => onClick(d))
      .on("pointermove", (e, d) => showTip(d, e.clientX, e.clientY))
      .on("pointerleave", hideTip);

    node.append("circle")
      .attr("r", d => d.children ? 3.5 : radius(d) + (d.data.rank === "species" && d.data.id === selected ? 2 : 0))
      .attr("class", d => {
        const dt = d.data;
        return "tl-c " + (dt.rank === "species" ? "leaf" : d.children ? "open" : "closed") +
          (pathKeys.has(dt.key) ? " hl" : "") + (dt.rank === "species" && dt.id === selected ? " sel" : "");
      })
      // 物种叶子的颜色 = IUCN 保护等级（颜色变量在 style.css 的 :root 里，与卡片、统计图一致）
      .style("fill", d => d.data.rank === "species" ? `var(--iucn-${d.data.iucn})`
        : threatView && d.data.range ? heat(d.data.range.lo) : null);

    // 标签：树梢（收起的节点和叶子）写在右边；展开的内部节点写在左上方，避开向右的树枝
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

    // 滚动：点击节点后让它保持在原来的屏幕位置；定位物种时把它放到窗口中央；首次打开看树根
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
    if (dt.rank === "species") {                       // 点叶子：选中它（只改高亮，不动展开状态）
      select({ id: dt.id }, false);
    } else if (open.has(dt.key)) {                     // 点展开的节点：收起；点收起的：展开
      open.delete(dt.key);
    } else {
      open.add(dt.key);
    }
    render(dt.key, false);
  }

  /* ------------------------------ 提示框 ------------------------------ */

  function el(tag, text) {
    const e = document.createElement(tag);
    e.textContent = text;            // 用 textContent，名称里的特殊字符不会被当作 HTML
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
    const w = tip.offsetWidth, h = tip.offsetHeight;      // 放不下时翻到鼠标另一侧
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

  return { init, show, highlight, lineage, refreshTime };
})();
