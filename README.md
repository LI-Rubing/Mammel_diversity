# Mammal Diversity Atlas

An interactive world-map visualization of the world's mammals, built with plain JavaScript and [D3 v7](https://d3js.org/). It is based on the [Mammal Diversity Database](https://www.mammaldiversity.org/) (MDD) v2.5, which lists 6,904 species.

Click a continent, then a country, and browse the mammals that live there as visual cards. Explore the mammal family tree, compare how threatened each group is, and see which species are shared between continents or countries.

## Features

**World map with three levels** (World → Continent → Country). Continents get one colour each; inside a continent every country gets a different colour (neighbours never share one). The right-hand panel opens at country level.

**Animal cards** (Species tab)
- Each card is mostly visual: an icon, the common name, and a 7-step IUCN scale (LC → EX) with the current status highlighted.
- Expanding a card shows the conservation ladder, the species' place in the mammal tree, the range as continent/country pills, and a histogram of the decade it was described.
- "More details" lazily loads the rest (other names, full classification, realms, naming citation, notes, subspecies).
- Search by name and filter by IUCN status.

**Country charts** (Charts tab)
- *Conservation status*: number of species per IUCN category.
- *Taxonomy*: drill down Order → Family → Genus with a breadcrumb.
- *Threat range*: the share of threatened species per group, drawn as a lower–upper range (see below).

**Mammal tree** (top-left of the map, or the "Explore mammal tree" button)
- A tree that grows left to right: Phylum → Class → Order → Family → Genus → Species. Branch thickness follows the number of species; leaf colour is the IUCN status.
- Click a node to open or close it. "Show in the tree" on a card opens the path to that species.
- "Threat range" colours each group by its threatened share.

**Shared species chord diagram** ("Shared species" button in the top bar)
- At world level: arcs are the seven continents, ribbons are species living on both.
- Inside a continent: arcs are the ten countries with the most species, ribbons are species living in both.
- Hover an arc or a ribbon for numbers; click an arc to zoom into that continent or country.
- Click a ribbon to list the shared species and highlight the two ends on the map (everything else turns grey). Click a species to open its animal card.
- A brushable histogram of description years sets the same global year filter as Discovery history.

**Discovery history** ("Discovery history" button in the top bar)
- A streamgraph of species descriptions by order, a zero-baseline focus chart, and the composition of the selected years.
- A timeline of the most prolific naming authorities.
- Drag on the streamgraph to select years. The year filter is global: map, cards, charts, tree and chord diagram all follow it. Clear it with the × chip in the top bar.

## The threat range ("uncertainty view")

Some species are *Data Deficient* (DD): they were assessed, but there is too little data to decide whether they are threatened. Reporting a single percentage would hide this, so the app shows two bounds:

| Bound | Formula | Assumption |
|---|---|---|
| Lower | threatened ÷ assessed | every DD species is **not** threatened |
| Upper | (threatened + DD) ÷ assessed | every DD species **is** threatened |

*Threatened* = VU + EN + CR. *Assessed* = LC, NT, VU, EN, CR and DD. NE (not evaluated) and EX/EW (extinct) are not counted. The range is not a statistical confidence interval; it only covers the DD uncertainty. Groups with very few species are unreliable even when their range is narrow.

## Run it locally

The page loads local JSON with `fetch`, so it must be served over HTTP (opening `index.html` by double-click will not work):

```bash
cd world_map
python -m http.server 8000
# open http://localhost:8000
```

An internet connection is needed because D3 (cdnjs) and the Natural Earth country boundaries (jsDelivr) are loaded from CDNs.

## Data pipeline

The generated files `world_map/species.json` and `world_map/species_detail.json` are committed, so you only need to run the preprocessing script if you want to rebuild them.

1. Download MDD v2.5 from [mammaldiversity.org](https://www.mammaldiversity.org/) and place `MDD_v2.5_6904species.csv` in the repository root. The raw CSV files are not stored in this repository.
2. Run:

   ```bash
   python preprocess_species.py
   ```

`preprocess_species.py` (standard library only) produces:

- `species.json` (about 3.3 MB): the compact list loaded at start-up. Fields: `id`, `sci`, `name`, `order`, `family`, `genus`, `year`, `author`, `iucn`, `extinct`, `domestic`, `realm`, `continents`, `countries`.
- `species_detail.json` (about 4.8 MB): per-species details, loaded only when "More details" is opened.

MDD marks uncertain records with a trailing `?`; these are kept as `uncertain: true`. Country names are aligned to the map's names via `world_map/country_alias.json` (15 verified aliases). Countries and territories that do not exist on the 110 m Natural Earth map, mostly small islands, stay in the data but cannot be drawn.

## Project structure

```
.
├── README.md
├── preprocess_species.py        # MDD CSV -> species.json / species_detail.json
├── dataset_description_en.md    # Notes on the MDD columns
└── world_map/
    ├── index.html
    ├── style.css
    ├── main.js                  # map, three-level drill-down, country colouring, highlighting
    ├── animal_cards.js          # species data loading, cards, threat-range helpers
    ├── country_charts.js        # Charts tab (status, taxonomy, threat range)
    ├── mammal_tree.js           # the mammal tree
    ├── realm_chord.js           # shared-species chord diagram
    ├── time_filter.js           # the shared description-year filter
    ├── discovery_streamgraph.js # discovery history streamgraph
    ├── authority_timeline.js    # naming-authority timeline
    ├── discovery.css            # styles for the two discovery views
    ├── country_alias.json       # MDD country name -> map country name
    ├── species.json             # generated
    └── species_detail.json      # generated
```

Each script is a self-contained module that exposes one global object (`AnimalCards`, `CountryCharts`, `MammalTree`, `RealmChord`, `TimeFilter`, `DiscoveryStreamgraph`, `AuthorityTimeline`). They are loaded with plain `<script>` tags in dependency order.

## Notes and limitations

- The phylum (Chordata) and class (Mammalia) in the tree are fixed constants: every species in the data is a mammal, so these two levels are not read from the data. Order, family, genus and species come from MDD.
- The emoji icon on each card is a hand-made mapping from family/order to an emoji. It is decoration, not data.
- Country-to-continent assignment follows the map file (Natural Earth), so it can differ from MDD's continent column in edge cases.
- In the country chord diagram, neighbouring countries share most of their species, so arc length is the total number of shared species rather than the number of species in the country.
- In the chord diagram, a species recorded in three places is counted in each of the pairs it belongs to.

## Credits

- Species data: [Mammal Diversity Database](https://www.mammaldiversity.org/), American Society of Mammalogists. Please follow the MDD's citation and licence terms when reusing the data.
- Country boundaries: [Natural Earth](https://www.naturalearthdata.com/) 110 m, via [natural-earth-vector](https://github.com/nvkelso/natural-earth-vector).
- Charts and maps: [D3](https://d3js.org/).
