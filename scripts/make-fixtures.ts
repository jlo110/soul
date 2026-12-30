// Writes tests/fixtures. Run once: node --import tsx scripts/make-fixtures.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { pdf } from "./pdf.ts";

const fixtures: Record<string, string | Buffer> = {
  "two-page.pdf": pdf(["The greenhouse thermostat is set to nineteen degrees.", ""]),
  "pantry.csv":
    '\uFEFFitem,quantity,note\nflour,2,"plain, not self raising"\nmarzipan,1\neggs,12,free range,extra column\n',
  "recipe.html":
    "<!doctype html><html><head><title>t</title><style>body{color:red}</style></head><body>" +
    "<nav>Home | About</nav><script>var tracking = 1;</script><h1>Lemon cake</h1>" +
    "<p>Cream butter &amp; sugar, then bake at 180&deg;C.</p><footer>Cookie settings</footer></body></html>",
  "latin1.txt": Buffer.from("Café crème brûlée\n", "latin1"),
  "broken.txt": Buffer.concat([Buffer.from("déjà vu "), Buffer.from([0xff, 0xfe]), Buffer.from(" end\n")]),
  "garden.md": "# Garden\n\nPrune the roses in late winter.\n\nWater the tomatoes every morning.\n",
  "empty.txt": "",
  "unknown.xyz": "not a supported kind\n",
};

mkdirSync("tests/fixtures", { recursive: true });
for (const [name, data] of Object.entries(fixtures)) writeFileSync(`tests/fixtures/${name}`, data);
