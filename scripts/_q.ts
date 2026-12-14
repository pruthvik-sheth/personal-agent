import { fetchTrace } from "@/lib/tracing";
for (const id of ["bcca8422ddf7eb6f0f3d48dcb053aac5", "77baf2867def017ad4db5dbd701ff7b2", "0d4b6e69d6bea6b26ef3af6a5e50bdcc", "78839f1ec02c2cf8697cc9a3ff1110ac"]) {
  const t = (await fetchTrace(id)) as any; console.log(t.name, t.trace_url, "spans", t.spans.length);
  if (id.startsWith("bcca")) { const t0 = Date.parse(t.spans[0].span_start_time); for (const s of t.spans.filter((s: any) => /^kin\./.test(s.name))) console.log("  ", s.name, ((Date.parse(s.span_start_time) - t0) / 1000).toFixed(0) + "s ->", ((Date.parse(s.span_end_time) - t0) / 1000).toFixed(0) + "s"); }
}
process.exit(0);
