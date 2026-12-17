/* the map */

// borders (110m is enough)
const GEO_URL = "https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_110m_admin_0_countries.geojson";

// names must match the geojson
const CONTINENTS = {
  "Africa":        { color: "#c9a56b" },
  "Asia":          { color: "#b5785a" },
  "Europe":        { color: "#8c9bb0" },
  "North America": { color: "#7f9c7a" },
  "South America": { color: "#c28e8e" },
  "Oceania":       { color: "#6f9fa6" },
  "Antarctica":    { color: "#b9c2c9" },
};

// where we are
const state = {
  level: "world",
  continent: null,
  country: null,
};

let countries = [];
let projection, path;
let W, H;

const svg = d3.select("#map");
const g = svg.append("g");
const tooltip = d3.select("#tooltip");
const wrap = document.getElementById("map-wrap");

d3.json(GEO_URL).then(geo => {
  countries = geo.features
    .filter(f => CONTINENTS[f.properties.CONTINENT])
    .map(f => Object.assign(f, { continent: f.properties.CONTINENT }));
  mergeInto("China", "Taiwan");
  assignCountryColors(countries);

  g.selectAll("path").data(countries).join("path")
    .attr("class", "country")
    .on("mouseenter", onEnter)
    .on("mousemove", e => {
      const [x, y] = d3.pointer(e, wrap);
      tooltip.style("left", x + 14 + "px").style("top", y + 14 + "px");
    })
    .on("mouseleave", onLeave)
    .on("click", onClick);

  // panel opens -> map gets narrower
  new ResizeObserver(() => layout(false)).observe(wrap);

  update(false);
});


// draw two map shapes as one country
function mergeInto(target, part) {
  const a = countries.find(f => f.properties.NAME === target);
  const b = countries.find(f => f.properties.NAME === part);
  if (!a || !b) return;
  const polys = ({ type, coordinates }) => type === "Polygon" ? [coordinates] : coordinates;
  a.geometry = { type: "MultiPolygon", coordinates: [...polys(a.geometry), ...polys(b.geometry)] };
  countries = countries.filter(f => f !== b);
}

function layout(animate) {
  W = wrap.clientWidth; H = wrap.clientHeight;
  if (!W || !H || !countries.length) return;

  svg.attr("viewBox", `0 0 ${W} ${H}`);

  projection = d3.geoNaturalEarth1().fitExtent([[16, 16], [W - 16, H - 16]], { type: "Sphere" });
  path = d3.geoPath(projection);

  g.selectAll("path").attr("d", path);
  applyTransform(animate);
}

/* ignore tiny islands, else zoom is off */
// parts smaller than this share of the biggest part are skipped
// (otherwise Alaska, Hawaii or French Guiana blow up the zoom box)
const MIN_PART_RATIO = 0.2;

function mainBounds(features) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const areas = polys.map(c => d3.geoArea({ type: "Polygon", coordinates: c }));
    const biggest = d3.max(areas);
    for (let i = 0; i < polys.length; i++) {
      if (areas[i] < biggest * MIN_PART_RATIO) continue;
      const [[left, top], [right, bottom]] = path.bounds({ type: "Polygon", coordinates: polys[i] });
      x0 = Math.min(x0, left);
      y0 = Math.min(y0, top);
      x1 = Math.max(x1, right);
      y1 = Math.max(y1, bottom);
    }
  }
  return [[x0, y0], [x1, y1]];
}

/* how far to zoom */
function targetTransform() {
  if (state.level === "world") return d3.zoomIdentity;

  const feats = state.level === "continent"
    ? countries.filter(f => f.continent === state.continent)
    : [state.country];

  const [[x0, y0], [x1, y1]] = mainBounds(feats);
  const pad = state.level === "continent" ? 0.85 : 0.6;
  const k = Math.min(40, pad / Math.max((x1 - x0) / W, (y1 - y0) / H));

  return d3.zoomIdentity
    .translate(W / 2 - k * (x0 + x1) / 2, H / 2 - k * (y0 + y1) / 2)
    .scale(k);
}

function applyTransform(animate) {
  const t = targetTransform();
  const str = `translate(${t.x},${t.y}) scale(${t.k})`;
  if (animate) g.transition().duration(750).ease(d3.easeCubicInOut).attr("transform", str);
  else g.interrupt().attr("transform", str);
}

/* moving between levels */

// colors for countries
const COUNTRY_PALETTE = [
  "#d98b73",
  "#e2b55a",
  "#8fb08a",
  "#6fa3a8",
  "#8f9fc7",
  "#b58bb0",
  "#b3bb64",
  "#d4849a",
];

/* no two neighbours same color */
// call fn on every [lon, lat] point, however deeply nested
function collectPoints(coords, fn) {
  if (typeof coords[0] === "number") fn(coords);
  else for (const part of coords) collectPoints(part, fn);
}

function assignCountryColors(features) {
  // find shared points
  const owners = new Map();   // "lon,lat" -> countries using it
  features.forEach((f, i) => {
    collectPoints(f.geometry.coordinates, point => {
      const key = point[0] + "," + point[1];
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key).add(i);
    });
  });

  // neighbour list
  const neighbours = features.map(() => new Set());
  for (const countriesAtPoint of owners.values()) {
    for (const a of countriesAtPoint) {
      for (const b of countriesAtPoint) {
        if (a !== b) neighbours[a].add(b);
      }
    }
  }

  // greedy coloring, most neighbours first (hardest to fit)
  const used = new Array(COUNTRY_PALETTE.length).fill(0);
  const order = d3.range(features.length).sort((a, b) => neighbours[b].size - neighbours[a].size);
  for (const i of order) {
    const taken = new Set([...neighbours[i]].map(j => features[j].colorIdx));
    let best = -1;
    for (let c = 0; c < COUNTRY_PALETTE.length; c++) {
      if (taken.has(c)) continue;
      if (best < 0 || used[c] < used[best]) best = c;   // least used, so colors spread out
    }
    if (best < 0) best = 0;
    features[i].colorIdx = best;
    used[best]++;
  }
}

/* highlight stuff */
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

let highlight = null;

function highlightCountries(spec) {
  highlight = spec && ((spec.countries && spec.countries.size) || (spec.continents && spec.continents.size)) ? spec : null;
  if (countries.length) paint();      // don't call update() here, it resets the cards
}

/* used by chord */
function atlasContext() {
  return {
    continent: state.continent,
    country: state.country ? countryName(state.country) : null,
    continents: Object.entries(CONTINENTS).map(([name, v]) => ({ name, color: v.color })),
    members: countries.filter(f => f.continent === state.continent)
      .map(f => ({ name: countryName(f), color: COUNTRY_PALETTE[f.colorIdx], feature: f })),
  };
}

function update(animate = true) {
  document.body.classList.toggle("country-view", state.level === "country");
  document.getElementById("panel").setAttribute("aria-hidden", state.level !== "country");

  paint();

  document.getElementById("map-hint").textContent =
    state.level === "world" ? "Click a continent to explore" :
    state.level === "continent" ? "Click a country to see its mammals" : "";

  renderBreadcrumb();
  if (state.level === "country") renderPanel();
  layout(animate);
  RealmChord.refresh();
}

/* colors */
function paint() {
  const activeRange = TimeFilter.getRange();
  document.getElementById("discovery-map-note-text").textContent = highlight
    ? "Grey: outside shared-species highlight or no records in selected years"
    : "Grey: no mapped records in selected years";
  g.selectAll("path")
    .style("fill", d => {
      if (activeRange && AnimalCards.isReady() && !timeCountryCounts.get(countryName(d))) return "#dcd8cd";
      if (highlight) {
        return (highlight.countries && highlight.countries.get(countryName(d)))
          || (highlight.continents && highlight.continents.get(d.continent)) || "#dcd8cd";
      }
      return state.level !== "world" && d.continent === state.continent
        ? COUNTRY_PALETTE[d.colorIdx]
        : CONTINENTS[d.continent].color;
    })
    .classed("dim", d => !highlight && state.level !== "world" && d.continent !== state.continent)
    .classed("selected", d => d === state.country);
}

function goWorld()          { state.level = "world"; state.continent = state.country = null; update(); }
function goContinent(name)  { state.level = "continent"; state.continent = name; state.country = null; update(); }
function goCountry(feature) { AnimalCards.hideCard(); state.level = "country"; state.country = feature; state.continent = feature.continent; update(); }

function closeOtherViews(keep) {
  if (keep !== "chord") RealmChord.close();
  if (keep !== "discovery" && DiscoveryStreamgraph.isOpen()) DiscoveryStreamgraph.close();
  if (keep !== "tree") MammalTree.shrink();
}

function goBack() {
  if (state.level === "country") goContinent(state.continent);
  else if (state.level === "continent") goWorld();
}

/* mouse / keys */

function onClick(e, d) {
  e.stopPropagation();   // else the ocean click fires too
  if (state.level === "world") goContinent(d.continent);
  else goCountry(d);
}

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

svg.on("click", goBack);
document.getElementById("panel-close").onclick = goBack;
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (DiscoveryStreamgraph.isOpen() && document.activeElement?.closest("#discovery-panel")) {
    DiscoveryStreamgraph.close();
    document.getElementById("discovery-open").focus();
  } else goBack();
});

const countryName = d => d.properties.NAME;

function renderBreadcrumb() {
  const items = [{ text: "World", fn: goWorld }];
  if (state.continent) items.push({ text: state.continent, fn: () => goContinent(state.continent) });
  if (state.country)   items.push({ text: countryName(state.country) });

  const nav = d3.select("#breadcrumb").html("");
  items.forEach((it, i) => {
    if (i) nav.append("span").attr("class", "sep").text("›");
    const last = i === items.length - 1;
    const el = nav.append(last ? "span" : "a").text(it.text);
    if (last) el.attr("class", "cur");
    else el.on("click", it.fn);
  });
}

/* right panel */

function renderPanel() {
  const d = state.country;
  document.getElementById("panel-title").textContent = countryName(d);
  document.getElementById("panel-sub").textContent = d.continent;
  AnimalCards.setCountry(countryName(d));
  CountryCharts.setCountry(countryName(d));
}

AnimalCards.load().then(refreshMapTime);            // kick off
AnimalCards.bindControls();
CountryCharts.bind();
MammalTree.init();
RealmChord.init();
AnimalCards.setContinentColors(Object.fromEntries(Object.entries(CONTINENTS).map(([k, v]) => [k, v.color])));

// tree first, cards need it
TimeFilter.subscribe(MammalTree.refreshTime);
TimeFilter.subscribe(AnimalCards.refreshTime);
TimeFilter.subscribe(CountryCharts.refreshTime);
TimeFilter.subscribe(RealmChord.refreshTime);
TimeFilter.subscribe(refreshMapTime);
AuthorityTimeline.init();
DiscoveryStreamgraph.init();
