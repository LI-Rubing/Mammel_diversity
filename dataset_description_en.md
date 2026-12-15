# Mammal Diversity Database (MDD v2.5): Dataset Description

This document describes the structure of the three data files in the project folder, the meaning of each column, the missing values in each column, and which columns each of the five visualization views needs. All statistics were computed by reading the files with a script.

| File | Size | Rows × columns | One row represents |
|---|---|---|---|
| `MDD_v2.5_6904species.csv` (main table, "**MDD**") | 9.3 MB | 6,904 × 52 | One currently valid mammal species |
| `Species_Syn_v2.5.csv` (synonym table, "**SYN**") | 68 MB | 66,616 × 44 | One scientific name (valid names, synonyms, doubtful names) |
| `META_v2.5.csv` (metadata, "**META**") | 28 KB | 95 × 3 | A text explanation of one column |

**How missing values are counted.** The files use two kinds of missing value: the literal string `NA` and the empty string. "Missing" in the tables below is the sum of both, with the share of rows in parentheses. `pandas.read_csv` reads both as NaN by default, so after loading you can test them uniformly with `isna()`.

---

## 1. META_v2.5.csv: data dictionary

- Structure: `Tabs` (which table), `Columns` (column name), `Explanation` (description).
- `Tabs` has only two values: `MDD_Current` (the MDD table) and `Species_Syn_Current` (the SYN table). They appear only on the first row of each section and are blank on the other rows; these blanks are group headings, not missing data.
- This is a reference file and is not used by any view. Use it to look up what a column means.

---

## 2. MDD_v2.5_6904species.csv (main table)

### 2.1 Keys and joins

- `id` (7-digit integer starting at 1000001) is the primary key. It has no missing values and 6,904 unique values.
- `sciName` (`Genus_epithet`, e.g. `Ornithorhynchus_anatinus`) is also unique and complete.
- `id` corresponds to `MDD_species_id` in SYN.

### 2.2 Taxonomic hierarchy columns

The full taxonomic tree is: `subclass → infraclass → magnorder → superorder → order → suborder → infraorder → parvorder → superfamily → family → subfamily → tribe → subtribe → genus → subgenus → specificEpithet`.

| Column | Unique values | Missing (share) | Description |
|---|---|---|---|
| `phylosort` | 27 | 0 | Phylogenetic sort number of the order (1–27); use it to order the "order" level |
| `subclass` | 2 | 0 | Subclass (Prototheria / Theria) |
| `infraclass` | 3 | 0 | Infraclass |
| `magnorder` | 2 | 438 (6.3%) | Magnorder |
| `superorder` | 6 | 5 (0.1%) | Superorder, includes `incertae sedis` |
| **`order`** | 27 | 0 | **Order** |
| `suborder` | 27 | 446 (6.5%) | Suborder |
| `infraorder` | 21 | 3,254 (47.1%) | Infraorder |
| `parvorder` | 9 | 6,071 (87.9%) | Parvorder |
| `superfamily` | 50 | 1,427 (20.7%) | Superfamily |
| **`family`** | 169 | 0 | **Family** |
| `subfamily` | 193 | 1,015 (14.7%) | Subfamily |
| `tribe` | 193 | 2,903 (42.0%) | Tribe |
| `subtribe` | 52 | 6,225 (90.2%) | Subtribe |
| **`genus`** | 1,363 | 0 | **Genus** |
| `subgenus` | 228 | 5,608 (81.2%) | Subgenus |
| `specificEpithet` | 4,843 | 0 | Specific epithet |

Conclusion: **`order`, `family` and `genus` are complete**, so they are suitable as the main hierarchy levels. The intermediate ranks have heavy gaps and cannot be treated as mandatory levels.

### 2.3 Names, authors and years

| Column | Missing (share) | Description |
|---|---|---|
| `mainCommonName` | 0 | Primary English common name; all 6,904 are distinct |
| `otherCommonNames` | 2,410 (34.9%) | Other common names, separated by `\|` |
| **`authoritySpeciesAuthor`** | 0 | Author who named the species; 1,787 distinct strings. Formats such as `G. K. Shaw` and `Flannery & Groves`; 1,507 rows contain `&` (multiple authors) and need to be split |
| **`authoritySpeciesYear`** | 0 | Year the species was named, range **1758–2026**, 264 distinct years |
| `authorityParentheses` | 0 | 0/1: 1 means the author is shown in parentheses, i.e. the species was later moved to a different genus (1 is the majority) |
| `originalNameCombination` | 0 | Original name combination, e.g. `Platypus anatinus` |
| `authoritySpeciesCitation` | 0 | Full citation of the naming publication |
| `authoritySpeciesLink` | 383 (5.5%) | Link to the naming publication (mostly BHL) |
| `nominalNames` | 0 | All names under the species, separated by `\|` |

### 2.4 Type specimens and collection sites

| Column | Missing (share) | Description |
|---|---|---|
| `typeVoucher` | 633 (9.2%) | Type specimen number |
| `typeKind` | 468 (6.8%) | Type kind: holotype 5,154, syntypes 509, lectotype 423, nonexistent 247, neotype 103 |
| `typeVoucherURIs` | 3,211 (46.5%) | Specimen links |
| **`typeLocality`** | 0 | Free-text description of the type locality; some characters are garbled by encoding errors (`�`) |
| **`typeLocalityLatitude`** | **3,982 (57.7%)** | Latitude. Only 2,922 rows have a value, of which 2,867 parse as numbers (range -68 to 73.45); about 55 rows are non-numeric text and need cleaning |
| **`typeLocalityLongitude`** | **3,982 (57.7%)** | Longitude, with the same missing pattern as latitude |

### 2.5 Geographic distribution

Multi-valued fields are always separated by `|`. **An entry ending in `?` marks an uncertain distribution record.**

| Column | Unique values | Missing (share) | Description |
|---|---|---|---|
| **`continentDistribution`** | 43 | 19 (0.3%) | Continents. After splitting there are 7 continents (Oceania is written `Oceania (Continent)`); 9 rows contain `?` |
| **`countryDistribution`** | 2,146 | 2 (0.03%) | Countries. About 466 distinct spellings after splitting; 715 species have at least one country with `?`, 1,892 country entries in total end in `?`; about 242 countries remain after stripping `?` |
| `subregionDistribution` | 299 | 6,404 (92.8%) | Province/state within a country, format `Australia(NSW,QLD)`. Coverage is very low, only a few countries have it. 69 rows contain `?` |
| `biogeographicRealm` | 24 | 18 (0.3%) | Biogeographic realm: Neotropic, Afrotropic, Palearctic, Indomalaya, Australasia, Nearctic, Marine, `Oceania (Biorealm)`. 1 row contains `?` |
| `distributionNotes` | 174 | 6,729 (97.5%) | Distribution notes, almost empty |
| `distributionNotesCitation` | 84 | 6,804 (98.6%) | Citation for the notes, almost empty |

### 2.6 Conservation status and flags

| Column | Missing | Description |
|---|---|---|
| **`iucnStatus`** | 0 | IUCN category. **The values are dirty**: there are 295 distinct strings because 286 rows carry a suffix such as `LC (as Dermanura gnoma)`. Taking the first word before the parenthesis gives the 9 standard values (see below) |
| **`extinct`** | 0 | 0/1: 113 species are extinct |
| `domestic` | 0 | 0/1: 17 are domesticated |
| `flagged` | 0 | 0/1: 228 are flagged (questionable taxonomic treatment) |

Cleaned `iucnStatus` distribution (6,904 in total):

| Category | LC | NE | DD | VU | EN | NT | CR | EX | EW |
|---|---|---|---|---|---|---|---|---|---|
| Species | 3,324 | 1,065 | 721 | 552 | 535 | 391 | 231 | 84 | 1 |

- **Share of uncertainty**: `DD` (Data Deficient) + `NE` (Not Evaluated) = 1,786 species, or **25.9%**, consistent with the "about 25%" in the project brief.
- `iucnStatus` itself has no empty cells; lack of information shows up as the values `DD` and `NE`.
- Of the 113 species with `extinct=1`, 82 are rated EX, 29 NE and 2 NT, so the extinction flag does not fully agree with the IUCN category.

### 2.7 Taxonomic notes and comparison with earlier checklists

| Column | Missing (share) | Description |
|---|---|---|
| `subspecies` | 5,475 (79.3%) | List of subspecies (including synonyms) |
| `taxonomyNotes` | 3,325 (48.2%) | Taxonomic notes |
| `taxonomyNotesCitation` | 3,323 (48.1%) | Citation for the notes |
| `CMW_sciName` | 639 (9.3%) | Scientific name in the *Checklist of Mammals of the World* |
| `diffSinceCMW` | 0 | Whether it changed relative to CMW (0/1) |
| `MSW3_matchtype` | 11 (0.2%) | Match type with MSW3: sciname match 4,611, unmatched 1,753, manual 274, oldname match 254, etc. |
| `MSW3_sciName` | 1,760 (25.5%) | Scientific name in MSW3 |
| `diffSinceMSW3` | 0 | Whether it changed relative to MSW3 (0/1) |

None of these columns is used by the five views; they matter only for tracing provenance.

---

## 3. Species_Syn_v2.5.csv (synonym table)

### 3.1 Structure and joins

- 66,616 rows; each row is one **scientific name**. 6,904 of them are valid species (`MDD_validity = species`); the rest are synonyms and doubtful names.
- `MDD_validity` values: synonym 58,736, species 6,904, nomen_dubium 763, species_inquirenda 166, hybrid 18, unavailable 16, composite 13.
- **How to join**: `MDD_species_id` corresponds to `id` in MDD. 966 rows have no `MDD_species_id`; 957 of them are nomen_dubium, species_inquirenda, unavailable, hybrid or composite names (not assigned to any current species), and 1 is a valid species that is also missing the id (`Equus ferus`). All the others match MDD.
- `MDD_species` (with a space, e.g. `Abditomys latidens`) is the name of the current valid species the name belongs to. Its spelling differs from `sciName` in MDD (underscore), so **do not use it as a join key**.
- Comparing `MDD_validity = species` rows with MDD: `MDD_year` equals `authoritySpeciesYear` in 100% of the 6,903 rows that can be matched.
- `MDD_syn_ID` should be unique but has 6 duplicate values.
- Note also that SYN writes `MDD_author` as a surname (e.g. `Sanborn`) while MDD writes `authoritySpeciesAuthor` with initials (e.g. `G. K. Shaw`), so **author spellings are inconsistent between the two tables** and cannot be combined directly for counting.

### 3.2 Core columns (naming history)

| Column | Missing (share) | Description |
|---|---|---|
| `MDD_syn_ID` | 0 | Name ID |
| `MDD_species` | 0 | Current valid species the name belongs to; 7,011 distinct values |
| `MDD_root_name` | 0 | Root of the name; 18,264 distinct values |
| **`MDD_author`** | 0 | Author, 4,765 distinct values |
| **`MDD_year`** | 1 (0.002%) | Year the name was published, range **1648–2026** (7 rows earlier than 1758, i.e. pre-Linnaean) |
| `MDD_authority_parentheses` | 0 | Parentheses flag (0/1, with a few other values) |
| **`MDD_nomenclature_status`** | 0 | Nomenclatural status, 96 values, mainly name_combination 29,481, available 26,663, incorrect_subsequent_spelling 3,582, etc. |
| **`MDD_validity`** | 0 | Validity, 7 values (see 3.1) |
| `MDD_original_combination` | 75 (0.1%) | Original combination |
| `MDD_normalized_original_combination` | 75 (0.1%) | Normalized original combination |
| `MDD_original_rank` | 76 (0.1%) | Original rank: species 37,539, subspecies 27,196, variety 771, etc. |
| `MDD_order` | 0 | Order (28 values, one more than MDD, possibly non-extant groups or spelling differences) |
| `MDD_family` | 0 | Family (168) |
| `MDD_genus` | 0 | Genus (1,364) |
| `MDD_specificEpithet` | 0 | Specific epithet |
| `MDD_subspecificEpithet` | 59,588 (89.5%) | Subspecific epithet, present only for subspecies-level names |
| `MDD_species_id` | 966 (1.5%) | See 3.1 |
| `Hesp_id` | 0 | Hesperomys database ID |
| `MDD_variant_of` | 30,067 (45.1%) | Which name this name is a variant of |
| `MDD_senior_homonym` | 65,395 (98.2%) | Senior homonym |
| `MDD_name_usages` | 5,372 (8.1%) | Name usages |
| `MDD_comments` | 65,344 (98.1%) | Comments |

### 3.3 Citation and type-specimen columns (largely unrelated to the views)

| Column | Missing (share) |
|---|---|
| `MDD_authority_citation` | 3,724 (5.6%) |
| `MDD_unchecked_authority_citation` | 62,947 (94.5%) |
| `MDD_sourced_unverified_citations` | 62,988 (94.6%) |
| `MDD_citation_group` | 151 (0.2%) |
| `MDD_citation_kind` | 3,724 (5.6%) |
| `MDD_authority_page` | 2,603 (3.9%) |
| `MDD_authority_link` | 10,763 (16.2%) |
| `MDD_authority_page_link` | 25,541 (38.3%) |
| `MDD_unchecked_authority_page_link` | 66,357 (99.6%) |
| `MDD_old_type_locality` | 55,131 (82.8%) |
| `MDD_original_type_locality` | 44,174 (66.3%) |
| `MDD_unchecked_type_locality` | 39,486 (59.3%) |
| `MDD_emended_type_locality` | 66,615 (≈100%, only 1 value) |
| `MDD_type_latitude` | 59,559 (89.4%) |
| `MDD_type_longitude` | 59,559 (89.4%) |
| `MDD_type_country` | 36,841 (55.3%) |
| `MDD_type_subregion` | 50,157 (75.3%) |
| `MDD_type_subregion2` | 63,052 (94.7%) |
| `MDD_holotype` | 45,202 (67.9%) |
| `MDD_type_kind` | 44,356 (66.6%) |
| `MDD_type_specimen_link` | 53,248 (79.9%) |
| `MDD_variant_name_citations` | 66,616 (100%, the whole column is empty and can be dropped) |

---

## 4. Columns needed by each view

### View 1: world map with continent-to-country drill-down

| Purpose | Columns | Notes |
|---|---|---|
| Species identity (listed on click) | `id`, `sciName`, `mainCommonName` | No missing values |
| **Continent level** | `continentDistribution` | Split on `\|`; 19 rows missing; rename `Oceania (Continent)`; the 9 rows with `?` should be marked uncertain. A species can belong to several continents, so it appears on several rows after splitting |
| **Country level** | `countryDistribution` | Split on `\|`; 2 rows missing; strip the trailing `?` and mark as "uncertain"; the 466 spellings must be matched to the country names in the map TopoJSON/GeoJSON |
| Optional: province/state within a country | `subregionDistribution` | 92.8% missing, coverage too low; only a supplement, not recommended as a main level |
| Optional: coloring/filtering by realm | `biogeographicRealm` | 18 rows missing; includes `Marine` (132 species, which have no place on the map) |
| Linked filtering | `authoritySpeciesYear`, `order`, `iucnStatus`, `extinct` | To respond to brushing in other views |
| Optional: type-locality points | `typeLocalityLatitude`, `typeLocalityLongitude` | Only about 2,867 usable rows, 57.7% missing |

### View 2: zoomable taxonomic tree (circle packing)

| Purpose | Columns | Notes |
|---|---|---|
| **Hierarchy** | `order` → `family` → `genus` → species | These three levels have no gaps, so the tree can be built directly with `d3.stratify` or `d3.group` |
| Leaf nodes | `sciName` (or `id`) | Leaf size can be a constant 1 |
| Leaf label | `mainCommonName` | Shown on hover |
| Color | `iucnStatus` (cleaned) | Remove the `(as ...)` suffix first |
| Optional: more levels | `subclass`, `infraclass`, `magnorder`, `superorder`, `suborder`, `superfamily`, `subfamily`, `tribe` | **Heavily missing; if added, empty levels must be skipped or the tree breaks.** Using only order/family/genus is recommended |
| Linking | `authoritySpeciesYear` | Responds to the time brush by showing only species named in the selected years |

### View 3: species discovery stream graph (brush a time range to filter other views)

| Purpose | Columns | Notes |
|---|---|---|
| **Time axis** | `authoritySpeciesYear` | Complete, 1758–2026, counted per year |
| **Layers (stream colors)** | `order` (27 values, can be merged into the top few plus "Other") or `continentDistribution` | Too many layers are hard to read |
| Auxiliary | `extinct` (to mark extinct species) | |
| Filtering other views after brushing | `id` | The set of `id`s inside the brushed range is the linking condition |
| Optional: full naming history (including synonyms) | SYN `MDD_year`, `MDD_validity`, `MDD_nomenclature_status` | SYN years span 1648–2026 for 66,616 names. Use SYN to plot "all scientific names published"; use MDD to plot "first naming of currently valid species" |

### View 4: author timeline

| Purpose | Columns | Notes |
|---|---|---|
| **Author** | MDD `authoritySpeciesAuthor` | Complete; 1,787 strings, 1,507 rows contain `&` and must be split into individuals before counting, otherwise `A & B` is treated as one person |
| **Year** | MDD `authoritySpeciesYear` | Complete |
| Species of an author | `id`, `sciName`, `order` | Shown on hover for the species the author named |
| Linking | Year range brushed in View 3 | |
| Optional: extend to all names | SYN `MDD_author`, `MDD_year` | 4,765 authors, more complete data; but names are written as surnames (e.g. `Sanborn`), **inconsistent with MDD (`G. K. Shaw`)**, so do not mix the two tables; `MDD_year` is missing on 1 row |

### View 5: uncertainty view (lower and upper bounds of the threatened share per group, shown as intervals)

| Purpose | Columns | Notes |
|---|---|---|
| **Grouping** | `order` (27) or `family` (169) | Complete |
| **IUCN category** | `iucnStatus` | Clean first: take the first word before the parenthesis to get LC/NT/VU/EN/CR/EX/EW/DD/NE |
| Exclude or separate | `extinct`, `domestic` | Depends on the definition (whether extinct species count) |
| Optional: data quality | `flagged` | 228 flagged species |
| Optional: distribution uncertainty | `?` in `countryDistribution` | 715 species have uncertain country records |

**Suggested definition of the bounds.** For a group with N species (optionally excluding EX/EW), let T be the number of CR, EN and VU species and U the number of DD and NE species.

- Lower bound = T / N (assuming all DD/NE species are not threatened)
- Upper bound = (T + U) / N (assuming all DD/NE species are threatened)
- The interval width U / N is the group's "degree of uncertainty". DD+NE make up 25.9% of the whole database, so the overall interval will be wide.

---

## 5. Data cleaning notes

1. **Missing values**: `NA` and empty strings coexist; treat both as missing on load (the pandas default does this).
2. **Splitting multi-valued fields**: `countryDistribution`, `continentDistribution`, `biogeographicRealm`, `subregionDistribution` and `otherCommonNames` are separated by `|`; `authoritySpeciesAuthor` uses `&` or commas between multiple people.
3. **Uncertainty markers**: entries ending in `?` in the distribution fields are uncertain records. Extract a boolean column (`uncertain`), then strip the `?` for matching.
4. **Cleaning `iucnStatus`**: use the regex `^(\w+)` to take the first word, which reduces the 295 values to 9.
5. **Matching map names**: the country names (466 spellings) must be matched to the map data (e.g. world-atlas TopoJSON), and some need manual mapping; `Oceania (Continent)`, `Oceania (Biorealm)` and `Marine` need special handling.
6. **Encoding**: some text columns such as `typeLocality` contain a few garbled characters. Read files with `encoding="utf-8"` and do not use those text columns as main display content.
7. **File size**: SYN is 68 MB and cannot be loaded directly in the front end. If you use it, aggregate it in Python first (for example by year and by author), export a small JSON/CSV, and feed that to D3/Vega-Lite.
