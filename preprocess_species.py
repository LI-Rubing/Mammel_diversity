"""
把 MDD 主表预处理成世界地图动物卡片用的 species.json。

用法（在 mammel 目录下）：
    python preprocess_species.py

输入：MDD_v2.5_6904species.csv
输出：world_map/species.json          列表用的精简数据（启动时加载）
      world_map/species_detail.json   详情数据，以 id 为键（点开卡片时才加载），字段见 build_detail

每个物种输出的字段：
    id          物种主键（整数）
    sci         学名，下划线换成空格（如 "Ornithorhynchus anatinus"）
    name        主要英文通用名
    order       目
    family      科
    genus       属
    year        命名年份
    author      命名者
    iucn        IUCN 等级，清洗后的 9 个标准值之一（LC/NT/VU/EN/CR/EX/EW/DD/NE）
    extinct     是否已灭绝（0/1）
    domestic    是否家养（0/1）
    realm       生物地理区列表（去掉 ? 后），如 ["Australasia"]
    continents  大洲列表，每项 {"name": "Oceania", "uncertain": false}
    countries   国家列表，每项 {"name": "Australia", "uncertain": false}
                name 已对齐为地图(Natural Earth)里的 properties.NAME，前端可直接用来匹配

同时在终端打印：没能对齐到地图的国家名（按物种数排序），方便补充 COUNTRY_ALIAS。
"""
import csv
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "MDD_v2.5_6904species.csv"
OUT = ROOT / "world_map" / "species.json"
DETAIL_OUT = ROOT / "world_map" / "species_detail.json"   # 展开卡片时才加载的详情
ALIAS_FILE = ROOT / "world_map" / "country_alias.json"   # 国家名映射表，可直接编辑

# 与前端 main.js 使用同一份地图数据，用它的国家名作为对齐目标
GEO_URL = ("https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/"
           "geojson/ne_110m_admin_0_countries.geojson")

# MDD 里的写法 → 地图里的 NAME，存放在 world_map/country_alias.json。
# 只写两边不一致的；一致的会自动匹配。
COUNTRY_ALIAS = json.loads(ALIAS_FILE.read_text(encoding="utf-8"))

# MDD 大洲写法 → 标准大洲名（与 main.js 的 CONTINENTS 键一致）
CONTINENT_ALIAS = {"Oceania (Continent)": "Oceania"}

IUCN_VALID = {"LC", "NT", "VU", "EN", "CR", "EX", "EW", "DD", "NE"}


def clean(v):
    """CSV 里 NA 和空串都视为缺失，返回 None。"""
    v = (v or "").strip()
    return None if v in ("", "NA") else v


def split_multi(v, alias=None):
    """
    拆分 | 分隔的多值字段。
    以 ? 结尾的条目标为 uncertain 并去掉 ?；同名条目合并（有一条确定即视为确定）。
    返回 [{"name":..., "uncertain":bool}]
    """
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
        # 同一个名字出现多次时，只要有一次确定就算确定
        seen[name] = seen.get(name, True) and unc
    return [{"name": n, "uncertain": u} for n, u in seen.items()]


def clean_iucn(v):
    """取括号前的首个词，如 "LC (as Dermanura gnoma)" → "LC"。"""
    m = re.match(r"\s*(\w+)", v or "")
    code = m.group(1).upper() if m else "NE"
    return code if code in IUCN_VALID else "NE"


# 分类阶元，从高到低。中间阶元缺失很多，缺的直接跳过
RANKS = ["subclass", "infraclass", "magnorder", "superorder", "order", "suborder", "infraorder",
         "parvorder", "superfamily", "family", "subfamily", "tribe", "subtribe", "genus", "subgenus"]


def build_detail(row):
    """
    展开卡片时才用到的详情字段，只写有值的键以节省体积：
        other    其他通用名列表
        tax      分类链 [[阶元, 名称], ...]（已跳过缺失的阶元）
        orig     原始命名组合
        cite     命名文献引用
        link     命名文献链接
        sub     亚种名列表（已去掉括号里的异名）
        subreg   国家下的省/州，原样保留，如 "Australia(NSW,QLD)|..."
        tnotes   分类学备注
        dnotes   分布备注
        flagged  分类处理存疑（1）
    """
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
            d[key] = g(col).replace("�", "")      # 去掉个别乱码字符
    if g("subspecies"):
        # 形如 "_T. a. acanthion_ (Collett, 1885) (synonyms: ...); _T. a. aculeatus_ ..."
        subs = [re.sub(r"\s*\(synonyms:.*$", "", s).strip() for s in g("subspecies").split("; ")]
        d["sub"] = [s for s in subs if s]
    if row["flagged"] == "1":
        d["flagged"] = 1
    return d


def load_map_names():
    """读取地图里的国家名集合，用来检查对齐情况。网络失败时返回 None。"""
    try:
        with urllib.request.urlopen(GEO_URL, timeout=30) as r:
            geo = json.load(r)
        return {f["properties"]["NAME"] for f in geo["features"]}
    except Exception as e:
        print(f"[警告] 无法下载地图数据，跳过国家名对齐检查：{e}")
        return None


def main():
    map_names = load_map_names()
    species = []
    details = {}               # id（字符串）→ 详情，见 build_detail
    unmatched = Counter()      # 没对上地图的国家名 → 涉及物种数
    no_country = 0

    with open(SRC, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            countries = split_multi(row["countryDistribution"], COUNTRY_ALIAS)
            continents = split_multi(row["continentDistribution"], CONTINENT_ALIAS)
            realms = [r["name"] for r in split_multi(row["biogeographicRealm"])]
            # 生物地理区里的 Oceania (Biorealm) 保持原样，它不是大洲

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
        # separators 去掉多余空格以减小体积；ensure_ascii=False 保留非 ASCII 字符
        json.dump(species, f, ensure_ascii=False, separators=(",", ":"))
    with open(DETAIL_OUT, "w", encoding="utf-8") as f:
        json.dump(details, f, ensure_ascii=False, separators=(",", ":"))

    size = OUT.stat().st_size / 1024 / 1024
    dsize = DETAIL_OUT.stat().st_size / 1024 / 1024
    print(f"已写出 {OUT}：{len(species)} 个物种，{size:.2f} MB")
    print(f"已写出 {DETAIL_OUT}：{len(details)} 条详情，{dsize:.2f} MB")
    print(f"没有国家记录的物种：{no_country}")
    print(f"IUCN 分布：{dict(Counter(s['iucn'] for s in species))}")
    if map_names is not None:
        print(f"\n未对齐到地图的国家名：{len(unmatched)} 个（按涉及物种数排序）")
        for name, n in unmatched.most_common():
            print(f"  {n:5d}  {name}")


if __name__ == "__main__":
    main()
