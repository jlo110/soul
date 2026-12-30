// Writes tests/fixtures. Run once: node --import tsx scripts/make-fixtures.ts
import { mkdirSync, writeFileSync } from "node:fs";

/** A minimal PDF: one page per entry, an empty string gives a page with no text layer. */
function pdf(pages: string[]): string {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((line, i) => {
    const content = line ? `BT /F1 14 Tf 72 720 Td (${line}) Tj ET` : "72 72 200 200 re f";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
  });
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  return out + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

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
