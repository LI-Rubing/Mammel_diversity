/* =====================================================================
 * 世界地图框架
 *
 * 三层下钻结构：
 *   world     世界层：整个大洲作为一个整体着色，点击进入大洲
 *   continent 大洲层：地图放大到该大洲，显示其中的各个国家，点击进入国家
 *   country   国家层：地图缩小并放大到该国，右侧面板滑出，显示动物卡片
 *
 * 实现思路：
 *   - 所有国家始终画在同一批 <path> 上，三个层级之间只改变
 *     "整体缩放变换(transform)"、"颜色"和"是否变淡"，不重新绘制，因此切换有动画。
 *   - 全局状态只有 state 一个对象，所有界面变化都由 update() 根据 state 统一刷新。
 * ===================================================================== */

// 地图数据：Natural Earth 110m 国家边界（GeoJSON）。每个国家的 properties.CONTINENT 已带有所属大洲，
// 因此不需要自己维护"国家 → 大洲"的对照表。
// 想要更精细的边界（小国也能点到）可把 110m 换成 50m，但文件会大很多。
const GEO_URL = "https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson";

// 七大洲及其颜色。键必须与 GeoJSON 里的 CONTINENT 字段一致，
// 同时也与 MDD 数据集 continentDistribution 列的取值对应（该列把 Oceania 写成 "Oceania (Continent)"，接入数据时需要转换）。
const CONTINENTS = {
  "Africa":        { color: "#c9a56b" },
  "Asia":          { color: "#b5785a" },
  "Europe":        { color: "#8c9bb0" },
  "North America": { color: "#7f9c7a" },
  "South America": { color: "#c28e8e" },
  "Oceania":       { color: "#6f9fa6" },
  "Antarctica":    { color: "#b9c2c9" },
};

// ---------------------------------------------------------------------
// 全局状态：当前处于哪一层、选中了哪个大洲/国家
// ---------------------------------------------------------------------
const state = {
  level: "world",     // "world" | "continent" | "country"
  continent: null,    // 当前大洲名（如 "Asia"），world 层为 null
  country: null,      // 当前国家的 GeoJSON feature，非 country 层为 null
};

let countries = [];           // 所有国家的 feature 数组（加载完成后填充）
let projection, path;         // D3 投影与路径生成器（每次容器大小变化都会重建）
let W, H;                     // 地图容器当前的像素宽高

// DOM 引用
const svg = d3.select("#map");
const g = svg.append("g");                       // 所有国家都画在这个 <g> 里；缩放/平移就是对它设置 transform
const tooltip = d3.select("#tooltip");
const wrap = document.getElementById("map-wrap");

// ---------------------------------------------------------------------
// 加载数据并创建国家图形
// ---------------------------------------------------------------------
d3.json(GEO_URL).then(geo => {
  // 只保留属于七大洲的国家（过滤掉 "Seven seas (open ocean)" 之类的特殊项），
  // 并把大洲名挂到 feature 上，后面用 d.continent 取用更方便
  countries = geo.features
    .filter(f => CONTINENTS[f.properties.CONTINENT])
    .map(f => Object.assign(f, { continent: f.properties.CONTINENT }));
  assignCountryColors(countries);   // 为下钻后的国家分配不同的颜色

  // 每个国家一个 <path>。这里只绑定事件，路径形状(d)和颜色在 layout()/update() 中设置
  g.selectAll("path").data(countries).join("path")
    .attr("class", "country")
    .on("mouseenter", onEnter)
    .on("mousemove", e => {
      // 提示框跟随鼠标；坐标要相对地图容器 wrap，因为 tooltip 是 absolute 定位在它里面
      const [x, y] = d3.pointer(e, wrap);
      tooltip.style("left", x + 14 + "px").style("top", y + 14 + "px");
    })
    .on("mouseleave", onLeave)
    .on("click", onClick);

  // 监听地图容器的大小变化：右侧面板滑出时容器会变窄，这里会让地图实时重新适配
  new ResizeObserver(() => layout(false)).observe(wrap);

  update(false);   // 首次渲染，不播放动画
});

/* =====================================================================
 * 布局与缩放
 * ===================================================================== */

/**
 * 根据容器大小重建投影，重绘所有国家形状，并应用当前层级对应的缩放。
 * @param {boolean} animate 是否用过渡动画（拖动窗口/面板展开时为 false，层级切换时为 true）
 */
function layout(animate) {
  W = wrap.clientWidth; H = wrap.clientHeight;
  if (!W || !H || !countries.length) return;     // 容器尚未有尺寸或数据未加载

  svg.attr("viewBox", `0 0 ${W} ${H}`);

  // 投影：Natural Earth，让整个地球（Sphere）刚好放进容器，四周留 16px 边距
  projection = d3.geoNaturalEarth1().fitExtent([[16, 16], [W - 16, H - 16]], { type: "Sphere" });
  path = d3.geoPath(projection);

  g.selectAll("path").attr("d", path);           // 用新投影重新生成每个国家的轮廓
  applyTransform(animate);
}

/**
 * 计算一组国家的"主体边界框"（投影后的像素坐标）。
 * 为什么不直接用 path.bounds：很多国家带有远离本土的小块领土（法国的法属圭亚那、美国的夏威夷等），
 * 直接取包围盒会让缩放范围被拉得很大。这里把面积小于该国最大板块 20% 的碎块忽略掉。
 * @returns {[[number,number],[number,number]]} [[x0,y0],[x1,y1]]
 */
function mainBounds(features) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of features) {
    // Polygon 统一成 "多边形数组" 的形式，便于和 MultiPolygon 一起处理
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const areas = polys.map(c => d3.geoArea({ type: "Polygon", coordinates: c }));  // 球面面积
    const max = d3.max(areas);
    polys.forEach((c, i) => {
      if (areas[i] < max * 0.2) return;          // 跳过远离本土的小碎块
      const [[a, b], [c2, d]] = path.bounds({ type: "Polygon", coordinates: c });
      x0 = Math.min(x0, a); y0 = Math.min(y0, b);
      x1 = Math.max(x1, c2); y1 = Math.max(y1, d);
    });
  }
  return [[x0, y0], [x1, y1]];
}

/**
 * 根据当前层级，返回 <g> 应该使用的变换（平移 + 缩放）。
 * 原理：让目标区域的包围盒居中，并放大到占满容器的 pad 比例。
 */
function targetTransform() {
  if (state.level === "world") return d3.zoomIdentity;        // 世界层：不缩放

  // 大洲层：该大洲所有国家；国家层：仅当前国家
  const feats = state.level === "continent"
    ? countries.filter(f => f.continent === state.continent)
    : [state.country];

  const [[x0, y0], [x1, y1]] = mainBounds(feats);
  const pad = state.level === "continent" ? 0.85 : 0.6;       // 目标占容器的比例；国家层留更多空白显得更舒展
  const k = Math.min(40, pad / Math.max((x1 - x0) / W, (y1 - y0) / H));   // 缩放倍数，上限 40 防止小国放得过大

  // 平移量：先把目标中心 (cx, cy) 放大 k 倍，再平移使其落到容器中心
  return d3.zoomIdentity
    .translate(W / 2 - k * (x0 + x1) / 2, H / 2 - k * (y0 + y1) / 2)
    .scale(k);
}

/** 把目标变换应用到 <g>。animate=true 时用 750ms 的缓动过渡。 */
function applyTransform(animate) {
  const t = targetTransform();
  const str = `translate(${t.x},${t.y}) scale(${t.k})`;
  if (animate) g.transition().duration(750).ease(d3.easeCubicInOut).attr("transform", str);
  else g.interrupt().attr("transform", str);     // interrupt 先终止正在进行的过渡，避免与立即设置冲突
}

/* =====================================================================
 * 状态切换：所有界面变化都从 update() 出发
 * ===================================================================== */

// 下钻到大洲后，各国使用的一组区分度高的颜色（偏柔和，与米色背景协调）。
// 用"地图着色"的办法分配：相邻的国家一定不同色，见下面的 assignCountryColors()。
const COUNTRY_PALETTE = [
  "#d98b73",  // 陶土红
  "#e2b55a",  // 赭黄
  "#8fb08a",  // 鼠尾草绿
  "#6fa3a8",  // 青
  "#8f9fc7",  // 蓝紫
  "#b58bb0",  // 紫红
  "#b3bb64",  // 橄榄
  "#d4849a",  // 玫红
];

/**
 * 给每个国家分配一个调色盘编号 d.colorIdx，保证有共同边界的国家不同色。
 * 邻接关系的算法：同一个边界点（经纬度完全相同）出现在两个国家里，这两个国家就相邻
 * （Natural Earth 的相邻国家边界共用同样的顶点）。
 * 着色：先给邻居多的国家上色（更容易冲突），每次在邻居没用过的颜色里挑"目前用得最少"的，
 * 这样颜色分布比较均匀，不会大片都是第一种颜色。
 */
function assignCountryColors(features) {
  // 1. 边界点 → 含有该点的国家们
  const owners = new Map();
  features.forEach((f, i) => {
    (function walk(c) {
      if (typeof c[0] === "number") {
        const key = c[0] + "," + c[1];
        if (!owners.has(key)) owners.set(key, new Set());
        owners.get(key).add(i);
      } else c.forEach(walk);
    })(f.geometry.coordinates);
  });
  // 2. 共用同一个点的国家互为邻居
  const adj = features.map(() => new Set());
  for (const s of owners.values()) for (const a of s) for (const b of s) if (a !== b) adj[a].add(b);

  // 3. 贪心着色
  const used = new Array(COUNTRY_PALETTE.length).fill(0);   // 各颜色已用次数
  const order = d3.range(features.length).sort((a, b) => adj[b].size - adj[a].size);
  for (const i of order) {
    const taken = new Set([...adj[i]].map(j => features[j].colorIdx));
    let best = -1;
    COUNTRY_PALETTE.forEach((_, c) => { if (!taken.has(c) && (best < 0 || used[c] < used[best])) best = c; });
    if (best < 0) best = 0;                // 理论上用不到：平面地图 8 色绰绰有余
    features[i].colorIdx = best;
    used[best]++;
  }
}

/* ---- 按国家高亮（弦图点击某条弦时使用） ---- */
let timeCountryCounts = new Map(), timeContinentCounts = new Map();

function refreshMapTime() {
  timeCountryCounts = new Map();
  timeContinentCounts = new Map();
  if (AnimalCards.isReady()) {
    const add = (counts, entries) => {
      for (const name of new Set(entries.map(c => c.name))) counts.set(name, (counts.get(name) || 0) + 1);
    };
    for (const sp of AnimalCards.filteredSpecies()) {
      add(timeCountryCounts, sp.countries);
      add(timeContinentCounts, sp.continents);
    }
  }
  document.getElementById("discovery-map-note").hidden = !TimeFilter.getRange();
  if (countries.length) { onLeave(); paint(); }
}

let highlight = null;     // { countries: Map(国家名 → 颜色), continents: Map(大洲名 → 颜色) }；null = 正常配色

/** 高亮指定的国家或大洲（各用自己的颜色），其余国家变灰；传 null 恢复正常配色 */
function highlightCountries(spec) {
  highlight = spec && ((spec.countries && spec.countries.size) || (spec.continents && spec.continents.size)) ? spec : null;
  if (countries.length) paint();      // 只重新上色：不能走 update()，否则国家面板会被重置
}

/** 弦图（realm_chord.js）用：当前层级、七大洲、当前大洲内的国家（颜色与地图一致） */
function atlasContext() {
  return {
    continent: state.continent,
    country: state.country ? countryName(state.country) : null,
    continents: Object.entries(CONTINENTS).map(([name, v]) => ({ name, color: v.color })),
    members: countries.filter(f => f.continent === state.continent)
      .map(f => ({ name: countryName(f), color: COUNTRY_PALETTE[f.colorIdx], feature: f })),
  };
}

/** 根据 state 刷新颜色、变淡效果、面板、提示文字、面包屑和缩放。 */
function update(animate = true) {
  // 国家层时给 body 加 country-view 类，触发 CSS 中右侧面板的展开
  document.body.classList.toggle("country-view", state.level === "country");
  document.getElementById("panel").setAttribute("aria-hidden", state.level !== "country");

  paint();

  // 左下角操作提示
  document.getElementById("map-hint").textContent =
    state.level === "world" ? "Click a continent to explore" :
    state.level === "continent" ? "Click a country to see its mammals" : "";

  renderBreadcrumb();
  if (state.level === "country") renderPanel();
  layout(animate);   // 内部会调用 applyTransform，播放缩放动画
  RealmChord.refresh();   // 弦图打开时跟着切换：大洲之间 ↔ 国家之间
}

/** 按 state（以及高亮）给国家上色 */
function paint() {
  const activeRange = TimeFilter.getRange();
  document.getElementById("discovery-map-note-text").textContent = highlight
    ? "Grey: outside shared-species highlight or no records in selected years"
    : "Grey: no mapped records in selected years";
  g.selectAll("path")
    .style("fill", d => {
      if (activeRange && AnimalCards.isReady() && !timeCountryCounts.get(countryName(d))) return "#dcd8cd";
      if (highlight) {                     // 高亮模式：被选中的国家 / 大洲保持自己的颜色，其余浅灰
        return (highlight.countries && highlight.countries.get(countryName(d)))
          || (highlight.continents && highlight.continents.get(d.continent)) || "#dcd8cd";
      }
      // 世界层：整洲同色，视觉上就是"按大洲划分"。
      // 下钻后：当前大洲的每个国家用调色盘里的不同颜色（相邻国家不同色）；其他大洲保持大洲色（本来就变淡了）
      return state.level !== "world" && d.continent === state.continent
        ? COUNTRY_PALETTE[d.colorIdx]
        : CONTINENTS[d.continent].color;
    })
    // 非当前大洲的国家变淡并禁用点击
    .classed("dim", d => !highlight && state.level !== "world" && d.continent !== state.continent)
    // 当前选中的国家加粗描边
    .classed("selected", d => d === state.country);
}

// 四个导航函数：修改 state，然后统一调用 update()
function goWorld()          { state.level = "world"; state.continent = state.country = null; update(); }
function goContinent(name)  { state.level = "continent"; state.continent = name; state.country = null; update(); }
function goCountry(feature) { state.level = "country"; state.country = feature; state.continent = feature.continent; update(); }

/** 返回上一层：国家 → 大洲 → 世界 */
function goBack() {
  if (state.level === "country") goContinent(state.continent);
  else if (state.level === "continent") goWorld();
}

/* =====================================================================
 * 鼠标与键盘交互
 * ===================================================================== */

/** 点击国家：世界层进入该国所在大洲，其余层进入该国家 */
function onClick(e, d) {
  e.stopPropagation();   // 阻止冒泡到 svg，否则会同时触发下面的"点击空白返回"
  if (state.level === "world") goContinent(d.continent);
  else goCountry(d);     // 国家层中点击同洲邻国，也可直接切换过去
}

/** 鼠标进入：世界层高亮整个大洲，其余层高亮单个国家，并显示提示框 */
function onEnter(e, d) {
  let label;
  if (state.level === "world") {
    g.selectAll("path").classed("hover", x => x.continent === d.continent);
    label = d.continent;
  } else {
    d3.select(this).classed("hover", true);
    label = countryName(d);
  }
  if (AnimalCards.isReady()) {
    const n = (state.level === "world" ? timeContinentCounts.get(d.continent) : timeCountryCounts.get(countryName(d))) || 0;
    label += ` · ${n.toLocaleString("en-US")} species`;
  }
  tooltip.text(label).style("opacity", 1);
}

function onLeave() {
  g.selectAll("path").classed("hover", false);
  tooltip.style("opacity", 0);
}

svg.on("click", goBack);                                   // 点击海洋（空白处）返回上一层
document.getElementById("panel-close").onclick = goBack;   // 面板右上角 × 按钮
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (DiscoveryStreamgraph.isOpen() && document.activeElement?.closest("#discovery-panel")) {
    DiscoveryStreamgraph.close();
    document.getElementById("discovery-open").focus();
  } else goBack();
});   // Esc 键

/* =====================================================================
 * 面包屑导航：World › Asia › China
 * ===================================================================== */
const countryName = d => d.properties.NAME;   // 国家英文名

function renderBreadcrumb() {
  // 根据当前状态拼出层级列表；除最后一项外都可点击跳转
  const items = [{ text: "World", fn: goWorld }];
  if (state.continent) items.push({ text: state.continent, fn: () => goContinent(state.continent) });
  if (state.country)   items.push({ text: countryName(state.country) });

  const nav = d3.select("#breadcrumb").html("");
  items.forEach((it, i) => {
    if (i) nav.append("span").attr("class", "sep").text("›");
    const last = i === items.length - 1;
    const el = nav.append(last ? "span" : "a").text(it.text);
    if (last) el.attr("class", "cur");   // 当前层级：高亮、不可点击
    else el.on("click", it.fn);          // 上级层级：点击跳转
  });
}

/* =====================================================================
 * 右侧面板：国家信息 + 动物卡片
 * ===================================================================== */

/** 进入国家层时调用：更新标题并渲染卡片 */
function renderPanel() {
  const d = state.country;
  document.getElementById("panel-title").textContent = countryName(d);
  document.getElementById("panel-sub").textContent = d.continent;
  // 卡片的数据、渲染、搜索与筛选都在 animal_cards.js 中。
  // 国家名用地图的 NAME，与 species.json 里（经 preprocess_species.py 对齐后）的国家名一致
  AnimalCards.setCountry(countryName(d));
  CountryCharts.setCountry(countryName(d));   // 统计图（country_charts.js），仅在 Charts 标签页时才会真正绘制
}

AnimalCards.load().then(refreshMapTime);            // 预先读取物种数据，用户点进国家时通常已经就绪
AnimalCards.bindControls();    // 绑定搜索框和 IUCN 筛选下拉框
CountryCharts.bind();          // 绑定 Species / Charts 标签页切换
MammalTree.init();             // 左上角的哺乳动物树（mammal_tree.js）
RealmChord.init();             // 顶栏 "Realm links" 弦图（realm_chord.js）
// 卡片详情里的大洲色块要和地图同色：把大洲颜色交给 AnimalCards
AnimalCards.setContinentColors(Object.fromEntries(Object.entries(CONTINENTS).map(([k, v]) => [k, v.color])));

// One year filter updates each existing view. Invalidate the tree before
// rendering cards, since an expanded card asks the tree for its lineage.
TimeFilter.subscribe(MammalTree.refreshTime);
TimeFilter.subscribe(AnimalCards.refreshTime);
TimeFilter.subscribe(CountryCharts.refreshTime);
TimeFilter.subscribe(RealmChord.refreshTime);
TimeFilter.subscribe(refreshMapTime);
AuthorityTimeline.init();
DiscoveryStreamgraph.init();
