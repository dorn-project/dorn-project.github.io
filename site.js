import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const upstream = "https://github.com/dorn-project/dorn";
const site = "https://dorn-project.github.io/";
const dataset = "bench/results/compare/2026-12-05-linux-x86_64.json";
const files = [
  dataset,
  "bench/charts/overview.svg",
  "assets/dorn-mark.svg",
  "assets/dorn-wordmark.svg",
];

async function source() {
  const local = process.env.DORN_SOURCE_DIR;
  const gitArgs = local
    ? ["-C", local, "rev-parse", "HEAD"]
    : ["ls-remote", upstream + ".git", "refs/heads/main"];
  const revision = execFileSync("git", gitArgs, { encoding: "utf8" }).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/.test(revision)) throw new Error("Cannot resolve the Dorn source revision");
  const contents = await Promise.all(files.map(async (file) => {
    if (local) return readFile(join(local, file), "utf8");
    const response = await fetch("https://raw.githubusercontent.com/dorn-project/dorn/" + revision + "/" + file);
    if (!response.ok) throw new Error("Cannot load " + file + ": HTTP " + response.status);
    return response.text();
  }));
  return { revision, contents };
}

function median(samples, key) {
  const values = samples.map((sample) => sample[key]).sort((a, b) => a - b);
  if (!values.length || values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("Invalid benchmark samples for " + key);
  }
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function duration(seconds) {
  return seconds.toFixed(3) + " s";
}

export function prerender() {
  let page;
  return {
    name: "dorn-prerender",
    apply: "build",
    async buildStart() {
      const { revision, contents: [raw, chart, mark, wordmark] } = await source();
      const { schema, resolve, build } = JSON.parse(raw);
      if (schema !== 1 || ![resolve, build].every(({ platform }) => /^Linux-.*-x86_64-/.test(platform))) {
        throw new Error("Expected schema 1 Linux x86-64 comparison data");
      }

      const rows = Object.entries({ dorn: "Dorn", conan: "Conan", vcpkg: "vcpkg", spack: "Spack" }).map(([id, label]) => {
        const resolution = resolve.entries.find(({ tool, workload }) => tool === id && workload === "large / lower-only");
        const compiled = build.entries.find(({ tool }) => tool === id);
        if (!resolution || !compiled || !resolution.samples.every(({ packages }) => packages === 64)) {
          throw new Error("Missing the comparison workload for " + label);
        }
        const cells = [
          median(resolution.samples, "seconds"),
          median(compiled.samples, "cold_seconds"),
          median(compiled.samples, "reuse_seconds"),
        ];
        return { label, cells };
      });

      const narrowChart = ["Resolve", "Cold build", "Cache reuse"].map((heading, column) => {
        const max = Math.max(...rows.map(({ cells }) => cells[column]));
        const step = 10 ** Math.floor(Math.log10(max || 1));
        const end = Number((Math.ceil(max / step) * step || 1).toPrecision(1));
        const bars = rows.map(({ label, cells }) =>
          '<div class="bar-row"><span>' + label + '</span><span class="bar-track"><span class="bar-length" style="width:' +
          (100 * cells[column] / end) + '%"></span><span>' + duration(cells[column]) + "</span></span></div>",
        ).join("");
        return '<div class="bar-group"><p>' + heading + '</p>' + bars +
          '<div class="bar-axis"><span>0</span><span>' + end + " s</span></div></div>";
      }).join("");

      const viewBox = chart.match(/\bviewBox="0 0 ([1-9]\d*) ([1-9]\d*)"/);
      if (!viewBox) throw new Error("Expected a positive integer viewBox for the benchmark chart");
      const [, chartWidth, chartHeight] = viewBox;
      page = {
        mark,
        wordmark,
        rows: rows.map(({ label, cells }) => '<tr><th scope="row">' + label + "</th>" +
          cells.map((cell) => "<td>" + duration(cell) + "</td>").join("") + "</tr>").join(""),
        narrowChart,
        chartWidth,
        chartHeight,
        resolveTrials: String(resolve.repeat),
        buildTrials: String(build.repeat),
        report: upstream + "/blob/" + revision + "/docs/performance/benchmarks.md",
        samples: upstream + "/blob/" + revision + "/" + dataset,
      };

      const png = (svg) => new Resvg(svg).render().asPng();
      const embedWordmark = Buffer.from(wordmark).toString("base64");
      const embedMark = Buffer.from(mark).toString("base64");
      const assets = {
        "benchmark.svg": chart,
        "dorn-mark.svg": mark,
        "dorn-wordmark.svg": wordmark,
        "inter-license.txt": await readFile(new URL(import.meta.resolve("@fontsource/inter/LICENSE")), "utf8"),
        "favicon.png": png('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="#f5f5f3"/><image x="14" y="14" width="152" height="152" href="data:image/svg+xml;base64,' + embedMark + '"/></svg>'),
        "social.png": png('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#f5f5f3"/><path d="M72 60H1128 M72 570H1128" fill="none" stroke="#bac0c4" stroke-width="2"/><image x="44" y="101" width="520" height="192.25" href="data:image/svg+xml;base64,' + embedWordmark + '"/><text x="510" y="332" font-size="54" font-family="DejaVu Sans, sans-serif" font-weight="bold" fill="#18212b">A package manager<tspan x="510" dy="60">for C and C++</tspan></text></svg>'),
        "robots.txt": "User-agent: *\nAllow: /\nSitemap: " + site + "sitemap.xml\nSitemap: " + site + "docs/sitemap-index.xml\n",
        "sitemap.xml": '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + site + "</loc></url></urlset>\n",
      };
      for (const [fileName, source] of Object.entries(assets)) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
    transformIndexHtml: {
      order: "post",
      handler: (html) => html.replace(/\{\{(\w+)\}\}/g, (_, key) => page[key]),
    },
  };
}
