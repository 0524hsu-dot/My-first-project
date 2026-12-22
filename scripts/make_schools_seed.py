#!/usr/bin/env python3
"""由 data/schools_seed.csv 產生 supabase/seed/schools.sql（可重複執行，不覆蓋既有資料）。"""
import csv, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
rows = list(csv.DictReader(open(root/'data/schools_seed.csv', encoding='utf-8')))
q = lambda s: "null" if not s else "'" + s.replace("'", "''") + "'"
out = ["-- 自動產生，請勿手改；請改 data/schools_seed.csv 後重跑 scripts/make_schools_seed.py",
       "-- verified_at 一律留空：名單來自公開資料整理，尚未由您逐校查證。",
       "insert into schools (name, level, ownership, county, district, address, website, region_tag, note) values"]
vals = [f"({q(r['name'])}, {q(r['level'])}, {q(r['ownership'])}, {q(r['county'])}, {q(r['district'])}, "
        f"{q(r['address'])}, {q(r['website'])}, {q(r['region_tag'])}, {q(r['note'])})" for r in rows]
out.append(",\n".join(vals))
out.append("on conflict (name) do nothing;")
(root/'supabase/seed').mkdir(exist_ok=True)
(root/'supabase/seed/schools.sql').write_text("\n".join(out)+"\n", encoding='utf-8')
print(len(rows), "schools ->", root/'supabase/seed/schools.sql')
