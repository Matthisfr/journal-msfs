import csv, io, json, pathlib, datetime, urllib.request
root = pathlib.Path(__file__).resolve().parents[1]
target = root / "public/airport_frequencies.json"
if target.exists():
    try:
        old = json.loads(target.read_text())
        if datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(old["checked_at"]) < datetime.timedelta(days=7):
            raise SystemExit(0)
    except (ValueError, KeyError):
        pass
url = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airport-frequencies.csv"
with urllib.request.urlopen(url, timeout=60) as response:
    rows = csv.DictReader(io.StringIO(response.read().decode("utf-8-sig")))
    airports = {}
    for row in rows:
        code = row["airport_ident"].strip().upper()
        try:
            freq = float(row["frequency_mhz"])
        except ValueError:
            continue
        if not 118 <= freq <= 136.975:
            continue
        entry = {"type": row["type"].strip().upper(), "description": row["description"].strip(), "mhz": f"{freq:.3f}"}
        airports.setdefault(code, []).append(entry)
if len(airports) < 1000:
    raise RuntimeError("Incomplete frequency database")
tmp = target.with_suffix(".tmp")
tmp.write_text(json.dumps({"checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "airports": airports}, ensure_ascii=False, separators=(",", ":")))
tmp.replace(target)
print(f"Frequencies: {len(airports)} airports")
