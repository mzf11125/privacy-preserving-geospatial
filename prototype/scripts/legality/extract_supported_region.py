import json
import sys
import zipfile
import shapefile


def main():
    if len(sys.argv) != 3:
        print("Usage: extract_supported_region.py <ne_10m_admin_0_countries.zip> <out.geojson>", file=sys.stderr)
        sys.exit(2)
    zip_path, out_path = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(zip_path) as z:
        sf = shapefile.Reader(
            shp=z.open("ne_10m_admin_0_countries.shp"),
            dbf=z.open("ne_10m_admin_0_countries.dbf"),
        )
        fields = [f[0] for f in sf.fields[1:]]
        features = []
        for sr in sf.iterShapeRecords():
            rec = dict(zip(fields, sr.record))
            if rec.get("ADM0_A3") == "IDN":
                features.append({
                    "type": "Feature",
                    "properties": {
                        "ADM0_A3": rec.get("ADM0_A3"),
                        "NAME": rec.get("NAME"),
                        "SOVEREIGNT": rec.get("SOVEREIGNT"),
                    },
                    "geometry": sr.shape.__geo_interface__,
                })
    if len(features) != 1:
        raise RuntimeError(f"Expected 1 IDN feature, got {len(features)}")
    fc = {"type": "FeatureCollection", "features": features}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(fc, f, separators=(",", ":"))
    print(f"Wrote {len(features)} feature(s) to {out_path}")


if __name__ == "__main__":
    main()
