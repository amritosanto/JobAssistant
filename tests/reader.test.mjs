import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  extractDocument,
  classify,
  duplicateKey,
  isSensitive,
  guessDocument,
} from "../lib/extraction.ts";
import {
  plainPart,
  part,
  readHtml,
  destination,
  table,
} from "../lib/documents.ts";
import { office } from "../lib/office.ts";
import { pdfLayer, pdfParts } from "../lib/reader.ts";
import { blank, cv } from "../lib/core.ts";
const require = createRequire(new URL("../deps/package.json", import.meta.url));
const { JSDOM } = require("jsdom"),
  { strToU8, zipSync, unzipSync } = require("fflate");
const { window } = new JSDOM("");
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
function list(...parts) {
  return extractDocument({ name: "Sample", parts, warnings: [] }).rows;
}
const fields = (s) => list(plainPart(s));
const has = (rows, label, value) =>
  assert.ok(
    rows.some((r) => r.label === label && r.value === value),
    "Missing " +
      label +
      " = " +
      value +
      " from " +
      JSON.stringify(rows.map((r) => [r.label, r.value])).slice(0, 600),
  );
function archive(files) {
  return office(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([k, v]) => [k, strToU8(v)]),
      ),
    ),
    unzipSync,
  );
}
test("reads through a long transcript, custom fields and repeated values in different categories", () => {
  const data =
    Array.from({ length: 1960 }, (_, i) => "Course " + i + ": A").join("\n") +
    "\nUniversity: Example School\nCGPA: 8.02\nLocation: London\nCity: London";
  const rows = fields(data);
  assert.equal(rows.length, 1964);
  has(rows, "Course 1959", "A");
  has(rows, "City", "London");
  has(rows, "University", "Example School");
});
test("profile sections, labels in different languages and unclassified text remain reviewable", () => {
  const rows = fields(
    "নাম: উদাহরণ\nPhone: +91 12345 67890\nEducation\nM.Tech in Artificial Intelligence\nExample University\nTechnical Skills\nJulia, NumPy\nProjects\nBuilt a test pipeline.\nAchievements\nPrize for best paper\nPersonal details\nঅজানা তথ্য\nPassport no: XX1234567",
  );
  has(rows, "Full name", "উদাহরণ");
  has(rows, "Degree", "M.Tech in Artificial Intelligence");
  has(rows, "University", "Example University");
  has(rows, "Phone", "+91 12345 67890");
  has(rows, "Other", "অজানা তথ্য");
  has(rows, "Passport number", "XX1234567");
  has(rows, "Awards", "Prize for best paper");
  const v = blank();
  v.facts = rows;
  assert.match(cv(v), /Example University/);
  assert.doesNotMatch(cv(v), /XX1234567/);
  assert.equal(guessDocument("UNIVERSITY\nPROJECTS\nSKILLS"), "CV or résumé");
  assert.equal(isSensitive("Passport number"), true);
});
test("HTML, Markdown and raw URLs keep actual targets and reject active schemes", () => {
  const html = readHtml(
    '<p>Name: Example Tester</p><a href="https://github.com/Sample/Repo?x=1&amp;y=2">Code</a><a href="javascript:alert(1)">Bad</a><a href="mailto:user@example.org?subject=Hi">Mail</a><script>alert(1)</script>',
  );
  assert.equal(html.links.length, 2);
  assert.doesNotMatch(html.text, /alert/);
  const rows = list(
    html,
    plainPart(
      "[Profile](https://linkedin.com/in/demo/) and https://doi.org/10.1000/example.\nVisit https://example.org/Abc, https://example.org/abc.",
    ),
  );
  has(rows, "GitHub repository", "https://github.com/Sample/Repo?x=1&y=2");
  has(rows, "Email", "user@example.org");
  has(rows, "LinkedIn", "https://linkedin.com/in/demo/");
  has(rows, "Publication URL", "https://doi.org/10.1000/example");
  has(rows, "Website URL", "https://example.org/Abc");
  has(rows, "Website URL", "https://example.org/abc");
  assert.equal(destination("data:text/plain,hi"), undefined);
  assert.equal(destination("https://user:password@example.org"), undefined);
});
test("Word reads labelled runs, header links, table entries and field codes", () => {
  const out = archive({
    "word/document.xml":
      '<w:document xmlns:w="urn:w" xmlns:r="urn:r"><w:p><w:r><w:t>Em</w:t></w:r><w:r><w:t>ail: demo@example.org</w:t></w:r></w:p><w:tr><w:tc><w:p><w:r><w:t>University</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Sample University</w:t></w:r></w:p></w:tc></w:tr><w:p><w:instrText> HYPERLINK "https://example.org/test" </w:instrText></w:p></w:document>',
    "word/header1.xml":
      '<w:hdr xmlns:w="urn:w" xmlns:r="urn:r"><w:p><w:hyperlink r:id="id9"><w:r><w:t>Social</w:t></w:r></w:hyperlink></w:p></w:hdr>',
    "word/_rels/header1.xml.rels":
      '<Relationships><Relationship Type="x/hyperlink" Id="id9" Target="https://linkedin.com/in/sample"/></Relationships>',
  });
  assert.deepEqual(out.warnings, []);
  const rows = list(...out.parts);
  has(rows, "LinkedIn", "https://linkedin.com/in/sample");
  has(rows, "Email", "demo@example.org");
  has(rows, "University", "Sample University");
  has(rows, "Website URL", "https://example.org/test");
  assert.equal(rows.find((r) => r.label === "LinkedIn").evidence, "Social");
});
test("OpenDocument, PowerPoint and Excel links and values", () => {
  const open = archive({
    "content.xml":
      '<office xmlns:t="urn:t" xmlns:x="urn:x"><t:p>Projects: Sample</t:p><t:p><t:a x:href="https://github.com/sample">Source</t:a></t:p></office>',
  });
  has(list(...open.parts), "GitHub", "https://github.com/sample");
  const deck = archive({
    "ppt/slides/slide1.xml":
      '<slide xmlns:a="urn:a" xmlns:r="urn:r"><a:p><a:r><a:rPr><a:hlinkClick r:id="id2"/></a:rPr><a:t>Read the paper</a:t></a:r></a:p></slide>',
    "ppt/slides/_rels/slide1.xml.rels":
      '<Relationships><Relationship Type="x/hyperlink" Id="id2" Target="https://arxiv.org/abs/1234.56789"/></Relationships>',
  });
  has(
    list(...deck.parts),
    "Publication URL",
    "https://arxiv.org/abs/1234.56789",
  );
  const book = archive({
    "xl/sharedStrings.xml": "<sst><si><t>Credential ID</t></si></sst>",
    "xl/worksheets/sheet1.xml":
      '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>ID-88</t></is></c></row><row><c r="A2"><f>HYPERLINK("https://example.org/verify/5","Certificate")</f></c></row></worksheet>',
  });
  has(list(...book.parts), "Credential ID", "ID-88");
  has(list(...book.parts), "Credential URL", "https://example.org/verify/5");
});
test("CSV quoting, nested JSON and TSV key value pairs", () => {
  has(
    list(plainPart('Full Name,Location\nA Person,"Dhaka, Bangladesh"', "csv")),
    "Location",
    "Dhaka, Bangladesh",
  );
  has(
    list(
      plainPart(
        '{"user":{"firstName":"Alex","current_company":"Example"}}',
        "json",
      ),
    ),
    "First name",
    "Alex",
  );
  assert.match(
    table([
      ["Degree", "MSc"],
      ["Country", "India"],
    ]),
    /Country: India/,
  );
});
test("model only provides known categories, never new facts or sensitive labels", async () => {
  const row = fields("123 unusual words here")[0];
  const raw = row.value;
  assert.equal(await classify(row, async () => "Research"), "Research");
  assert.equal(
    await classify(row, async () => "Research and invented work"),
    undefined,
  );
  assert.equal(row.value, raw);
  assert.equal(
    await classify({ ...row, label: "Passport number" }, async () => {
      throw Error();
    }),
    undefined,
  );
  assert.notEqual(duplicateKey("City", "X"), duplicateKey("Location", "X"));
});
test("PDF combines split text runs, annotations and non-password form fields", () => {
  const word = (str, x) => ({
    str,
    width: str.length * 5,
    height: 10,
    transform: [10, 0, 0, 10, x, 70],
  });
  const layer = pdfLayer(
    [word("Link", 10), word("edIn", 30)],
    [
      { rect: [10, 68, 51, 82], url: "https://linkedin.com/in/demo" },
      { subtype: "Widget", fieldName: "Degree", fieldValue: "MSc" },
      {
        subtype: "Widget",
        fieldName: "Password",
        fieldValue: "secret",
        password: true,
      },
    ],
  );
  assert.deepEqual(layer.links, [
    { url: "https://linkedin.com/in/demo", title: "LinkedIn" },
  ]);
  assert.match(layer.text, /LinkedIn\nDegree: MSc/);
  assert.doesNotMatch(layer.text, /secret/);
});
test("end-to-end PDF.js reads an actual clickable annotation whose destination is absent from visible text", async () => {
  const pdf = await import(
    "../deps/node_modules/pdfjs-dist/legacy/build/pdf.mjs"
  );
  const stream = "BT /F1 12 Tf 50 700 Td (View project) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /Annots [6 0 R] >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [45 690 135 720] /A << /S /URI /URI (https://github.com/example/project) >> >>",
  ];
  let s = "%PDF-1.4\n",
    xref = "xref\n0 7\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(s.length).padStart(10, "0") + " 00000 n \n";
    s += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  s +=
    xref +
    "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n" +
    s.length +
    "\n%%EOF";
  const parts = await pdfParts(
    pdf,
    strToU8(s),
    { mode: "digital", language: "eng" },
    () => {},
    () => {
      throw Error();
    },
    [],
  );
  assert.match(parts[0].text, /View project/);
  assert.doesNotMatch(parts[0].text, /github/);
  const rows = list(...parts);
  has(rows, "GitHub repository", "https://github.com/example/project");
  assert.match(rows[0].source, /Page 1/);
});

test("inline contact labels stay separate, hidden captions do not become projects and identifiers stay intact", () => {
  const rows = list(
    part(
      "Page 1",
      "Name: Alex Chen  Email: alex@example.com  Phone: +91 12345 67890\nEducation\nM.Tech in AI, IIT Gandhinagar | 2026–2028\nView project\nCredential ID: 12345678901\nResearch topic:\nModel compression",
      [{ title: "View project", url: "https://github.com/sample/test" }],
    ),
  );
  has(rows, "Full name", "Alex Chen");
  has(rows, "University", "IIT Gandhinagar");
  has(rows, "Degree", "M.Tech in AI");
  has(rows, "Education dates", "2026–2028");
  has(rows, "Credential ID", "12345678901");
  has(rows, "Research topic", "Model compression");
  assert.equal(rows.filter((r) => r.label === "Phone").length, 1);
  assert.ok(rows.every((r) => r.value !== "View project"));
});
