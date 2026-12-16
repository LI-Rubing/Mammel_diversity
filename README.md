# Mammal Diversity Atlas

Our data visualization project about the mammals of the world. We use the [Mammal Diversity Database](https://www.mammaldiversity.org/) (MDD v2.5, 6,904 species) and D3.js.

## Dataset

MDD is a list of all the mammal species we know today, one row per species. We mainly use:

- names (common and scientific)
- taxonomy: order, family, genus
- where it lives: continents and countries
- IUCN status (LC, NT, VU, EN, CR, EW, EX, DD, NE)
- the year it was described and by whom

`preprocess_species.py` cleans these columns and saves them as JSON for the web page.

## How to run

```bash
cd world_map
python -m http.server 8000
```

Then open http://localhost:8000.

Don't just double-click `index.html`, the data won't load. You also need internet, because D3 and the map borders come from a CDN.

## How to use it

**Map**
- Click a continent, then a country. Click the sea, press Esc or use the top breadcrumb to go back.

**Animal cards** (right panel, after clicking a country)
- Type in the search box or choose an IUCN status.
- Click a card to open it. "More details" shows the rest of the information.

**Charts** (the "Charts" tab in the same panel)
- Choose conservation status, taxonomy or threat range.
- Click a bar to go from order to family to genus. Hover to see the numbers.

**Mammal tree**
- Open it with the button at the top left, or "Explore mammal tree" for a big window.
- Click a node to open or close it. "Threat range" colors the groups.
- On a card, "Show in the tree" jumps to that species.

**Shared species** (chord diagram)
- On the world map it compares continents. Inside a continent it compares countries.
- Hover to see numbers. Click a ribbon to highlight both sides on the map and list the species. Click a species to see its card.
- Drag on the small year graph to filter by year.

**Discovery history**
- Drag on the graph to choose years. The map and the other views update too. Click the × at the top to reset.
- Click an order in the legend to look at it alone. Switch between 1 year and 5 years.
- On the right, click a name to highlight that author.

## Threat range

Some species are "Data Deficient" (DD), so we don't know if they are threatened. That is why we show a range instead of one number:

- low = threatened / assessed (no DD species is threatened)
- high = (threatened + DD) / assessed (all DD species are threatened)

Threatened means VU, EN or CR. NE, EW and EX are not counted.

In the tree, the fill color of a node is the low value and the ring is the high value.

## Files

- `world_map/`: the web page (`main.js` is the map, the other JS files are one view each)
- `world_map/species.json`, `species_detail.json`: data used by the page
- `preprocess_species.py`: builds these two files from the MDD csv

You only need the script if you want to rebuild the data: download `MDD_v2.5_6904species.csv` from the MDD website, put it in the root folder and run `python preprocess_species.py`.

## Things to know

- Small islands are missing because we use the 110m map.
- Phylum and class in the tree are fixed (everything here is a mammal).
- In the chord diagram, arc length is the total number of shared species, not the number of species.

## Data

[MDD](https://www.mammaldiversity.org/) for species, [Natural Earth](https://www.naturalearthdata.com/) for country borders.
