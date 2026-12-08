"""Convert any GeoJSON (Polygon / MultiPolygon, WGS84 lon/lat) into the skill's map-data format.

usage:
  python prep_geojson.py input.geojson output.json --name NAME_FIELD [--id ID_FIELD]
         [--alt FIELD,FIELD] [--group FIELD] [--tol 0.012] [--attribution "credit line"]

Fields are property names in the GeoJSON. --tol is the simplification distance in degrees
(0.012 ≈ 1.3 km; use 0.03–0.05 for continent-size maps). The attribution text is shown on
every video, so put the data's author and licence there.
"""
import argparse, json


def simp(ring, tol):
    out = [ring[0]]
    for p in ring[1:]:
        if (p[0] - out[-1][0]) ** 2 + (p[1] - out[-1][1]) ** 2 > tol * tol:
            out.append(p)
    return [[round(x, 4), round(y, 4)] for x, y, *_ in out]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("dst")
    ap.add_argument("--name", required=True); ap.add_argument("--id")
    ap.add_argument("--alt", default=""); ap.add_argument("--group")
    ap.add_argument("--tol", type=float, default=0.012)
    ap.add_argument("--attribution", default="")
    a = ap.parse_args()
    g = json.load(open(a.src, encoding="utf-8"))
    feats = []
    for i, f in enumerate(g["features"]):
        geom, p = f.get("geometry") or {}, f.get("properties") or {}
        polys = geom.get("coordinates", [])
        if geom.get("type") == "Polygon":
            polys = [polys]
        elif geom.get("type") != "MultiPolygon":
            continue
        out = []
        for poly in polys:
            rings = [simp(r, a.tol) for r in poly]
            rings = [rings[0]] + [h for h in rings[1:] if len(h) >= 4]
            if len(rings[0]) >= 4:
                out.append(rings)
        if not out:
            continue
        feats.append({"id": str(p.get(a.id, i)) if a.id else str(i), "name": str(p.get(a.name, "")),
                      "alt": [str(p[k]) for k in a.alt.split(",") if k and p.get(k)],
                      "group": str(p.get(a.group, "")) if a.group else "", "polys": out})
    json.dump({"name": a.dst, "attribution": a.attribution, "features": feats},
              open(a.dst, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"{len(feats)} areas -> {a.dst}")


if __name__ == "__main__":
    main()
