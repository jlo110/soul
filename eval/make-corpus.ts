// Writes the corpus files that cannot be edited by hand. Run once: node --import tsx eval/make-corpus.ts
// Every name and number here is invented.
import { writeFileSync } from "node:fs";
import { pdf } from "../scripts/pdf.ts";

const out = (name: string, data: string | Buffer) => writeFileSync(new URL(`corpus/${name}`, import.meta.url), data);

out(
  "lease-2026.pdf",
  pdf([
    [
      "Tenancy agreement for the flat at Larkspur Nook",
      "This agreement replaces the 2024 agreement from 1 March 2026.",
      "Landlord: Thimblewood Lettings (a made-up company).",
      "The monthly rent is EUR 1,175, due on the first day of each month.",
      "The deposit held under this agreement is EUR 1,355.",
      "The tenancy ends on 28 February 2027.",
    ].join("\n"),
    [
      "Terms",
      "Either side may end the tenancy by giving 60 days notice in writing.",
      "The tenant may keep one cat. No other animals are allowed.",
      "The oven and the fridge belong to the landlord.",
      "No parking space is included with the flat.",
    ].join("\n"),
    "", // a signature page scanned as an image
  ]),
);

out(
  "bank-export.csv",
  "\uFEFF" +
    [
      "date,description,amount_eur,category",
      "2026-03-02,Thimblewood Lettings,1175.00,rent",
      '2026-03-05,"Bramblefig Grocers, market hall",63.40,groceries',
      "2026-03-14,Copperwhistle Energy,64.20,energy",
      "2026-03-21,Puffin and Pebble Cafe,11.80",
      "2026-04-01,Thimblewood Lettings,1175.00,rent",
      '2026-04-09,"Bramblefig Grocers, market hall",88.15,groceries',
      "2026-04-14,Copperwhistle Energy,71.85,energy",
      '2026-04-18,Cogwheel Cycles,42.50,repairs,"new brake pads, front"',
      "2026-04-27,Owlglass Opticians,95.00,health",
      "2026-05-01,Thimblewood Lettings,1175.00,rent",
      '2026-05-07,"Bramblefig Grocers, market hall",57.90,groceries',
      "2026-05-14,Copperwhistle Energy,58.40,energy",
    ].join("\r\n") +
    "\r\n",
);

out(
  "warranty.txt",
  Buffer.from(
    (
      "Warranty card for the Teakettle Deluxe “Whistler”\r\n" +
      "Bought 12 January 2026 from Brightspoon Hardware.\r\n" +
      "The kettle is covered for 18 months from the day of purchase.\r\n" +
      "Limescale damage is not covered. Café use voids the cover.\r\n"
    )
      // Windows-1252 has the curly quotes at 0x93 and 0x94; "latin1" writes those bytes for U+0093 and U+0094.
      .replace("“", "\u0093")
      .replace("”", "\u0094"),
    "latin1",
  ),
);
