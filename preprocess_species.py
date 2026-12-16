"""Build species.json and species_detail.json from the MDD CSV."""
import csv
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "MDD_v2.5_6904species.csv"
OUT = ROOT / "world_map" / "species.json"
DETAIL_OUT = ROOT / "world_map" / "species_detail.json"
ALIAS_FILE = ROOT / "world_map" / "country_alias.json"

GEO_URL = ("https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/"
           "geojson/ne_110m_admin_0_countries.geojson")

# MDD country name to map name
COUNTRY_ALIAS = json.loads(ALIAS_FILE.read_text(encoding="utf-8"))

CONTINENT_ALIAS = {"Oceania (Continent)": "Oceania"}

IUCN_VALID = {"LC", "NT", "VU", "EN", "CR", "EX", "EW", "DD", "NE"}


def clean(v):
    """Treat NA and empty as missing."""
    v = (v or "").strip()
    return None if v in ("", "NA") else v


def split_multi(v, alias=None):
    """Split a "|" field; "?" marks uncertainty."""
    v = clean(v)
    if not v:
        return []
    seen = {}
    for part in v.split("|"):
        part = part.strip()
        if not part:
            continue
        unc = part.endswith("?")
        name = part.rstrip("?").strip()
        if alias:
            name = alias.get(name, name)
        seen[name] = seen.get(name, True) and unc
    return [{"name": n, "uncertain": u} for n, u in seen.items()]


def clean_iucn(v):
    """First word of the IUCN value."""
    m = re.match(r"\s*(\w+)", v or "")
    code = m.group(1).upper() if m else "NE"
    return code if code in IUCN_VALID else "NE"


RANKS = ["subclass", "infraclass", "magnorder", "superorder", "order", "suborder", "infraorder",
         "parvorder", "superfamily", "family", "subfamily", "tribe", "subtribe", "genus", "subgenus"]


def build_detail(row):
    """Fields shown only in card details."""
    d = {}
    g = lambda k: clean(row[k])

    if g("otherCommonNames"):
        d["other"] = [x.strip() for x in g("otherCommonNames").split("|") if x.strip()]
    d["tax"] = [[r, g(r)] for r in RANKS if g(r)]
    for key, col in [("orig", "originalNameCombination"), ("cite", "authoritySpeciesCitation"),
                     ("link", "authoritySpeciesLink"),
                     ("subreg", "subregionDistribution"), ("tnotes", "taxonomyNotes"),
                     ("dnotes", "distributionNotes")]:
        if g(col):
            d[key] = g(col).replace("�", "")
    if g("subspecies"):
        subs = [re.sub(r"\s*\(synonyms:.*$", "", s).strip() for s in g("subspecies").split("; ")]
        d["sub"] = [s for s in subs if s]
    if row["flagged"] == "1":
        d["flagged"] = 1
    return d


def load_map_names():
    """Country names from the map."""
    try:
        with urllib.request.urlopen(GEO_URL, timeout=30) as r:
            geo = json.load(r)
        return {f["properties"]["NAME"] for f in geo["features"]}
    except Exception as e:
        print(f"Warning: map data unavailable, skipping country-name check: {e}")
        return None


def main():
    map_names = load_map_names()
    species = []
    details = {}
    unmatched = Counter()
    no_country = 0

    with open(SRC, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            countries = split_multi(row["countryDistribution"], COUNTRY_ALIAS)
            continents = split_multi(row["continentDistribution"], CONTINENT_ALIAS)
            realms = [r["name"] for r in split_multi(row["biogeographicRealm"])]

            if map_names is not None:
                for c in countries:
                    if c["name"] not in map_names:
                        unmatched[c["name"]] += 1
            if not countries:
                no_country += 1

            species.append({
                "id": int(row["id"]),
                "sci": row["sciName"].replace("_", " "),
                "name": row["mainCommonName"],
                "order": row["order"],
                "family": row["family"],
                "genus": row["genus"],
                "year": int(row["authoritySpeciesYear"]),
                "author": row["authoritySpeciesAuthor"],
                "iucn": clean_iucn(row["iucnStatus"]),
                "extinct": int(row["extinct"]),
                "domestic": int(row["domestic"]),
                "realm": realms,
                "continents": continents,
                "countries": countries,
            })
            details[row["id"]] = build_detail(row)

    OUT.parent.mkdir(exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(species, f, ensure_ascii=False, separators=(",", ":"))
    with open(DETAIL_OUT, "w", encoding="utf-8") as f:
        json.dump(details, f, ensure_ascii=False, separators=(",", ":"))

    size = OUT.stat().st_size / 1024 / 1024
    dsize = DETAIL_OUT.stat().st_size / 1024 / 1024
    print(f"Wrote {OUT}: {len(species)} species, {size:.2f} MB")
    print(f"Wrote {DETAIL_OUT}: {len(details)} records, {dsize:.2f} MB")
    print(f"Species without country records: {no_country}")
    print(f"IUCN counts: {dict(Counter(s['iucn'] for s in species))}")
    if map_names is not None:
        print(f"\nCountry names not on the map: {len(unmatched)} (by species count)")
        for name, n in unmatched.most_common():
            print(f"  {n:5d}  {name}")


if __name__ == "__main__":
    main()
