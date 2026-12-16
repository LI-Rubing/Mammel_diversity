/* =====================================================================
 * 动物卡片
 *
 * 负责右侧面板里的物种列表：读取 species.json、按国家取出物种、
 * 渲染卡片、处理搜索与 IUCN 筛选，以及点击卡片后就地展开的详情。
 *
 * 卡片以图形为主、文字为辅：
 *   头部  图标（按科/目选的 emoji）+ 通用名 + 保护等级"风险阶梯"（7 格色块，当前等级点亮）
 *   详情  保护阶梯 / 在哺乳动物树里的位置（逐级占比条，可一键在树上定位）/
 *         分布大洲（用地图同款颜色）/ 命名年份（所有物种的年代直方图里点亮本物种所在年代）
 *         ——其余文字（别名、文献、备注、亚种…）折叠在 "More details" 里，展开时才加载
 *
 * 与其他文件的接口：
 *   AnimalCards.load()              读取 species.json（只会读一次）
 *   AnimalCards.bindControls()      绑定搜索框、筛选框、卡片点击，页面初始化时调用一次
 *   AnimalCards.setCountry(name)    切换到某个国家并渲染；name 是地图里的 properties.NAME
 *   AnimalCards.byContinent(name)   返回某大洲的物种数组（暂未使用）
 *   AnimalCards.speciesOf(name)     返回某国家的全部物种（country_charts.js 使用）
 *   AnimalCards.allSpecies()        返回全部物种，每种一条（mammal_tree.js 用它建树）
 *   AnimalCards.threatRange(list)   一组物种的受威胁比例区间 {lo, hi, a, t, d}（不确定性视图）
 *   AnimalCards.showCard(sp)        在地图上弹出这个物种的卡片（弦图的物种清单用）；hideCard() 关闭
 *   AnimalCards.isReady()           species.json 是否已加载完成
 *   AnimalCards.getLoadError()      加载失败时返回 Error（其他模块据此显示出错提示，而不是一直转圈）
 *   AnimalCards.setContinentColors(obj)  传入 {大洲名: 颜色}，让详情里的大洲色块与地图一致
 *   AnimalCards.IUCN_LABEL          IUCN 代码 → 全称
 * 依赖：MammalTree（mammal_tree.js，用于树上定位和"位置"小节），只在用户操作时才调用，
 * 所以脚本引入顺序不影响初始化。
 *
 * 数据文件均由 ../preprocess_species.py 生成：
 *   species.json         列表用的精简数据，启动时加载。国家名已与地图对齐。
 *   species_detail.json  详情数据（约 5 MB），只在用户展开 "More details" 时才加载。
 * ===================================================================== */
const AnimalCards = (() => {
  const DATA_URL = "species.json";
  const DETAIL_URL = "species_detail.json";

  // IUCN 等级的完整名称
  const IUCN_LABEL = {
    LC: "Least Concern", NT: "Near Threatened", VU: "Vulnerable", EN: "Endangered",
    CR: "Critically Endangered", EW: "Extinct in the Wild", EX: "Extinct",
    DD: "Data Deficient", NE: "Not Evaluated",
  };
  // 风险阶梯：从安全到灭绝。DD / NE 不在阶梯上（"还没有结论"），单独显示为一个 "?"
  const SCALE = ["LC", "NT", "VU", "EN", "CR", "EW", "EX"];
  const CONTINENT_ORDER = ["North America", "South America", "Europe", "Africa", "Asia", "Oceania", "Antarctica"];
  let continentColors = {};      // 大洲名 → 颜色，由 main.js 通过 setContinentColors 传入，保证卡片和地图同色
  // 分类阶元的显示名（"More details" 里的完整分类链用）
  const RANK_LABEL = {
    subclass: "Subclass", infraclass: "Infraclass", magnorder: "Magnorder", superorder: "Superorder",
    order: "Order", suborder: "Suborder", infraorder: "Infraorder", parvorder: "Parvorder",
    superfamily: "Superfamily", family: "Family", subfamily: "Subfamily", tribe: "Tribe",
    subtribe: "Subtribe", genus: "Genus", subgenus: "Subgenus",
  };

  // 卡片图标：纯装饰（不是数据），先按科匹配，匹配不到再按目，都没有就用爪印。
  // 只列了有合适 emoji 的类群，其余统一用 🐾。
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
  /* ---- 受威胁比例的不确定区间 ----
   * 分母：有评估结论的物种（LC NT VU EN CR DD）；NE（未评估）和 EX/EW（已灭绝）不计入。
   * 下限 = 受威胁(VU+EN+CR) ÷ 分母，即假设所有 DD 都"不受威胁"；
   * 上限 = (受威胁 + DD) ÷ 分母，即假设所有 DD 都"受威胁"。真实比例落在两者之间。 */
  const ASSESSED = new Set(["LC", "NT", "VU", "EN", "CR", "DD"]);
  const THREAT = new Set(["VU", "EN", "CR"]);
  const threatOf = sp => ({ a: +ASSESSED.has(sp.iucn), t: +THREAT.has(sp.iucn), d: +(sp.iucn === "DD") });
  const rangeOf = c => c.a ? { ...c, lo: c.t / c.a, hi: (c.t + c.d) / c.a } : null;
  const threatRange = list => rangeOf(list.reduce((s, sp) => {
    const c = threatOf(sp); return { a: s.a + c.a, t: s.t + c.t, d: s.d + c.d };
  }, { a: 0, t: 0, d: 0 }));
  const pc = v => Math.round(v * 100);
  const rangeText = r => !r ? "n/a" : pc(r.lo) === pc(r.hi) ? `${pc(r.lo)}%` : `${pc(r.lo)}–${pc(r.hi)}%`;
  const rangeTip = r => !r ? "No species with a verdict" :
    `${r.t} threatened + ${r.d} data-deficient, out of ${r.a} assessed species`;

  const iconOf = sp => ICON_BY_FAMILY[sp.family] || ICON_BY_ORDER[sp.order] || "🐾";

  let byCountry = new Map();     // 国家名 → 物种数组（每个物种附带 uncertain：该国记录是否存疑）
  let byContinentMap = new Map();// 大洲名 → 物种数组
  let allList = [];              // 全部物种（每种一条，不含 uncertain）
  let ready = false;             // species.json 是否已加载完成
  let loadError = null;          // 加载失败时的错误信息
  let loading = null;            // 列表数据的加载 Promise，避免重复请求

  // 命名年份直方图（每 10 年一格），用于卡片详情里的"年代"小图
  const BIN = 10;
  let yearMin = 1758, yearMax = 2026, binStart = 1750, yearBins = [];

  let detailMap = null;          // id → 详情（species_detail.json），按需加载
  let detailLoading = null;
  let detailError = null;

  // 当前视图状态
  let country = null;            // 当前国家名
  let query = "";                // 搜索词（已小写）
  let status = "";               // 筛选值："" 全部 | IUCN 代码 | "EXT" 已灭绝
  let openId = null;             // 当前展开的物种 id（同一时间只展开一张）

  const $ = id => document.getElementById(id);

  /* ------------------------------ 数据 ------------------------------ */

  /** 读取并建立 国家→物种、大洲→物种 的索引。重复调用返回同一个 Promise。 */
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
        // 每个国家内按通用名排序，之后筛选不会打乱顺序
        for (const arr of byCountry.values()) arr.sort((a, b) => a.name.localeCompare(b.name));

        // 年份直方图
        yearMin = Math.min(...list.map(s => s.year));
        yearMax = Math.max(...list.map(s => s.year));
        binStart = Math.floor(yearMin / BIN) * BIN;
        yearBins = new Array(Math.floor((yearMax - binStart) / BIN) + 1).fill(0);
        for (const s of list) yearBins[Math.floor((s.year - binStart) / BIN)]++;
        ready = true;
        if (list.length) TimeFilter.setDomain([yearMin, yearMax]);
      })
      .catch(err => { loadError = err; })
      .finally(refresh);   // 无论成功失败都刷新一次（用户可能已经点进了某个国家）
    return loading;
  }

  /** 读取详情数据。重复调用返回同一个 Promise；失败后下次调用会重试。 */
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
  /** 某国家的全部物种（供统计图使用）；数据未加载完时返回空数组 */
  const speciesOf = name => TimeFilter.filter(byCountry.get(name) || []);
  // allSpecies is the immutable full-data overview, filteredSpecies the active subset.
  const allSpecies = () => allList;
  const filteredSpecies = () => TimeFilter.filter(allList);
  const isReady = () => ready;
  const getLoadError = () => loadError;     // 加载失败时的 Error，否则 null
  const setContinentColors = colors => { continentColors = colors; };
  const findSpecies = id => (byCountry.get(country) || []).find(s => s.id === id) || allList.find(s => s.id === id);   // 弹出卡片的物种不一定属于当前国家

  /* ------------------------------ 交互 ------------------------------ */

  function bindControls() {
    $("search").addEventListener("input", e => { query = e.target.value.trim().toLowerCase(); refresh(); });
    $("filter").addEventListener("change", e => { status = e.target.value; refresh(); });

    wireCards($("cards"), true);
    // 弦图里点物种弹出的单张卡片：同样的详情，但不能收起
    const pop = $("card-pop");
    wireCards(pop.querySelector(".pop-body"), false);
    pop.querySelector(".pop-close").addEventListener("click", hideCard);
  }

  /** 弹出一张展开的动物卡片（弦图的共享物种清单用） */
  function showCard(sp) {
    if (!TimeFilter.matches(sp)) return;
    const pop = $("card-pop");
    pop.querySelector(".pop-body").innerHTML = card(sp);
    open(pop.querySelector(".card"));
    pop.hidden = false;
    pop.scrollTop = 0;
  }
  function hideCard() { $("card-pop").hidden = true; }

  /**
   * 给一个卡片容器绑定点击/键盘/展开详情事件（事件委托，重绘后不需要重新绑定）。
   * canToggle=false 时卡片头部不响应点击（弹出卡片始终展开）。
   */
  function wireCards(box, canToggle) {
    box.addEventListener("click", e => {
      const treeBtn = e.target.closest(".show-tree");        // "Show in the tree" 按钮：在地图左上角的树里定位
      if (treeBtn) {
        const sp = findSpecies(Number(treeBtn.closest(".card").dataset.id));
        if (sp) MammalTree.show(sp);
        return;
      }
      if (!canToggle || e.target.closest(".detail, a")) return;          // 点详情内部或链接不收起
      const el = e.target.closest(".card");
      if (el) toggle(el);
    });
    box.addEventListener("keydown", e => {
      if (canToggle && (e.key === "Enter" || e.key === " ") && e.target.classList.contains("card-head")) {
        e.preventDefault();
        toggle(e.target.closest(".card"));
      }
    });
    // "More details" 展开时才去加载那 5 MB 的详情文件。toggle 事件不冒泡，所以要在捕获阶段监听
    box.addEventListener("toggle", e => {
      if (e.target.classList && e.target.classList.contains("more") && e.target.open) fillMore(e.target.closest(".card"));
    }, true);
  }

  /** 切换国家：重置搜索、筛选和展开状态，然后渲染 */
  function setCountry(name) {
    country = name;
    query = ""; status = ""; openId = null;
    $("search").value = ""; $("filter").value = "";
    refresh();
    $("cards").scrollTop = 0;
  }

  /** 展开/收起一张卡片。直接改 DOM，不重绘列表，滚动位置不会跳。 */
  function toggle(el) {
    const id = Number(el.dataset.id);
    const prev = openId !== null && $("cards").querySelector(`.card[data-id="${openId}"]`);
    if (prev) close(prev);
    if (openId === id) { openId = null; return; }          // 再点一次 = 收起
    openId = id;
    open(el);
  }

  function open(el) {
    el.classList.add("open");
    el.querySelector(".card-head").setAttribute("aria-expanded", "true");
    const sp = findSpecies(Number(el.dataset.id));
    if (!sp) return;
    el.querySelector(".detail").innerHTML = visualHtml(sp);
    MammalTree.highlight(sp);          // 如果左上角的树是打开的，让它同步定位到这个物种
  }

  function close(el) {
    el.classList.remove("open");
    el.querySelector(".card-head").setAttribute("aria-expanded", "false");
  }

  /** 展开 "More details"：先显示列表里已有的部分，详情文件到了再补全 */
  function fillMore(el) {
    const sp = findSpecies(Number(el.dataset.id));
    const body = el.querySelector(".more-body");
    if (!sp || !body) return;
    body.innerHTML = moreHtml(sp, detailMap && detailMap[sp.id]);
    if (!detailMap) {
      loadDetail().then(() => { if (body.isConnected) body.innerHTML = moreHtml(sp, detailMap && detailMap[sp.id]); });
    }
  }

  /* ------------------------------ 列表渲染 ------------------------------ */

  /** 按当前国家、搜索词、筛选值重新渲染列表和数量 */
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
      // 重绘后，如果展开的那张还在列表里，保持展开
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

  /**
   * 保护等级"风险阶梯"：7 个小色块从 LC（绿）到 EX（黑），当前等级点亮并加高，其余淡化。
   * 位置本身就表达了严重程度，不依赖颜色；DD / NE 没有结论，显示为虚线的 "?"。
   */
  function meter(code) {
    const title = `${IUCN_LABEL[code] || code} (${code})`;
    const idx = SCALE.indexOf(code);
    if (idx < 0) return `<span class="meter nv" role="img" aria-label="${title}" title="${title}"><b>?</b></span>`;
    return `<span class="meter" role="img" aria-label="${title}" title="${title}">` +
      SCALE.map((k, i) => `<i class="iucn-${k}${i === idx ? " on" : ""}"></i>`).join("") + `</span>`;
  }

  /** 单张卡片的 HTML：头部（始终可见）+ 空的详情容器（展开时填充） */
  function card(sp) {
    // 图标底色：按"目"取一个稳定的色相，同一个目的动物底色相同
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

  /* ------------------------------ 详情：图形部分 ------------------------------ */

  /** 展开后立即显示的内容：全部来自列表数据，不需要等详情文件 */
  function visualHtml(sp) {
    return `<p class="d-sci"><i>${esc(sp.sci)}</i></p>` +
      conservationHtml(sp) + treePositionHtml(sp) + rangeHtml(sp) + discoveredHtml(sp) +
      `<details class="more"><summary>More details</summary><div class="more-body"></div></details>`;
  }

  /** 保护等级：带标注的完整阶梯，当前等级点亮，下方一行文字说明 */
  function conservationHtml(sp) {
    const known = SCALE.includes(sp.iucn);
    let note = IUCN_LABEL[sp.iucn] || sp.iucn;
    if (!known) note += " · no verdict yet";
    if (isExtinct(sp) && sp.iucn !== "EX" && sp.iucn !== "EW") note += " · marked extinct in the data";
    const steps = SCALE.map(k =>
      `<div class="step${k === sp.iucn ? " on" : ""}" title="${IUCN_LABEL[k]}"><i class="iucn-${k}"></i><span>${k}</span></div>`).join("");
    return section("Conservation", `<div class="ladder${known ? "" : " nv"}">${steps}</div><p class="note">${esc(note)}</p>`);
  }

  /**
   * 在哺乳动物树里的位置：从门到种逐级向下，每级一根条表示"占上一级的比例"，
   * 条越短说明这个类群在上一级里越小。末尾的按钮会在地图左上角的树上定位到这个物种。
   */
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

  /** 分布：七大洲各一个色块（颜色与地图一致），有分布的点亮，无的淡化，存疑的用虚线 */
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

  /** 命名年份：全部物种按年代的直方图，点亮本物种所在的年代 */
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

  /* ------------------------------ 详情：折叠的文字部分 ------------------------------ */

  /**
   * "More details" 里的文字内容。sp 来自列表数据（立即可用），d 来自 species_detail.json（可能还没加载完，为 null）。
   * 没有值的小节整段省略。
   */
  function moreHtml(sp, d) {
    const out = [];

    if (d && d.other) out.push(section("Also known as", `<p>${d.other.map(esc).join(", ")}</p>`));

    // 完整分类链（含亚目、总科、亚科等中间阶元）；详情未到时先用列表里已有的 目/科/属
    const tax = d ? d.tax : [["order", sp.order], ["family", sp.family], ["genus", sp.genus]];
    out.push(section("Full classification",
      `<dl class="tax">${tax.map(([r, v]) => `<dt>${RANK_LABEL[r]}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`));

    // 生物地理区（biogeographicRealm，独立的一列，不是国家，如 Nearctic）、本国省/州、全部国家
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
      // 备注可能很长：超过 250 字时再折叠一层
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

  /** 国家小标签；分布存疑的加 "?"，current=true 表示正是当前查看的国家 */
  const chip = (c, current = false) =>
    `<span class="chip${current ? " cur" : ""}${c.uncertain ? " unc" : ""}"${c.uncertain ? ' title="Uncertain record"' : ""}>${esc(c.name)}${c.uncertain ? " ?" : ""}</span>`;

  /**
   * 从 subregionDistribution（如 "Australia(NSW,QLD)|Indonesia(Papua)"）里取出当前国家的部分。
   * 该字段用的是 MDD 原国家名，与地图名不一致的少数国家（如 United States）取不到，直接不显示。
   */
  function subregions(raw) {
    for (const part of raw.split("|")) {
      const m = part.trim().replace(/\?$/, "").match(/^(.+?)\((.*)\)$/);
      if (m && m[1].trim() === country) return { country: m[1].trim(), areas: m[2].split(",").map(s => s.trim()).join(", ") };
    }
    return null;
  }

  /* ------------------------------ 小工具 ------------------------------ */

  const message = (title, detail = "") =>
    `<div class="empty"><p>${title}</p>${detail ? `<p class="detail">${detail}</p>` : ""}</div>`;

  // 转义 HTML，防止名称里的特殊字符破坏结构
  const esc = s => String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 数据里用 _学名_ 表示斜体：先转义，再把下划线包裹的部分换成 <i>
  const md = s => esc(s).replace(/_([^_]+)_/g, "<i>$1</i>");
  // 只允许 http(s) 链接，避免数据里出现 javascript: 之类
  const link = (url, text) => /^https?:\/\//i.test(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : "";
  const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

  return { load, bindControls, setCountry, byContinent, speciesOf, allSpecies, filteredSpecies, refreshTime, isReady, getLoadError, showCard, hideCard, threatOf, rangeOf, threatRange, rangeText, rangeTip, setContinentColors, IUCN_LABEL };
})();
