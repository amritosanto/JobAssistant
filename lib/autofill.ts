import type { Proposal } from "./form-plan";
import { manualOnly } from "./form-reader";
import { isSensitive } from "./extraction";
import { makePdf } from "./cv-layout";
import type { Resume } from "./resume";

// The model can select a CV excerpt or a named profile fact. It cannot
// invent arbitrary form values or supply browser commands.
export function forAutoFill(rows: Proposal[]) {
  return rows
    .filter((row) => {
      if (!row.value || manualOnly(row.label) || row.value.length > row.limit)
        return false;
      if (row.kind === "direct" || row.kind === "edit") return true;
      if (row.kind !== "model") return false;
      if (row.source.startsWith("Local match · ")) return true;
      if (isSensitive(row.label)) return false;
      if (row.source.startsWith("AI-selected CV evidence")) return true;
      const key = row.source.split(" · ").at(-1) || "";
      const tests: Record<string, RegExp> = {
        University: /universit|school|college|institut|where.*study/i,
        Major: /study|major|speciali[sz]|discipline/i,
        Degree: /degree|level of education|qualification/i,
        Experience: /experience|background/i,
        Skills: /skills|technologies|tools/i,
        Projects: /projects/i,
        Certifications: /certificat/i,
        Education: /educat|studies/i,
        Languages: /languages/i,
        "Job title": /current role|title|designation/i,
        "Current company": /employer|company|where.*work/i,
        "Full name": /\b(?:your|legal|full|candidate) name\b/i,
        "First name": /\b(?:first|given) name\b/i,
        "Last name": /\b(?:last name|surname|family name)\b/i,
        Email: /\b(?:your |contact |personal )?e[ -]?mail\b/i,
        Phone: /\b(?:phone|mobile|telephone|cell)\b/i,
        LinkedIn: /linkedin/i,
        GitHub: /github/i,
        Portfolio: /portfolio/i,
        "Graduation year": /graduat.*year|year.*graduat/i,
        City: /city|town/i,
        State: /state|province/i,
        Location: /location|based in/i,
        Country: /country/i,
      };
      return (
        !/refere|manager|supervisor|someone|parent|emergency|contact person|former|previous|other person/i.test(
          row.label,
        ) && tests[key]?.test(row.label)
      );
    })
    .map(({ id, value }) => ({ id, value }));
}
export async function pdfForApplication(general?: Resume, chosen?: File) {
  const file =
    chosen ||
    (general
      ? await makePdf(general, async (name) => {
          const res = await fetch("/cv/" + name + ".ttf");
          if (!res.ok) throw Error("CV fonts unavailable.");
          return new Uint8Array(await res.arrayBuffer());
        })
      : undefined);
  if (!file) return "";
  if (file.size > 4500000) throw Error("Choose a PDF smaller than 4.5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let data = "";
  for (let i = 0; i < bytes.length; i += 16384)
    data += String.fromCharCode(...bytes.subarray(i, i + 16384));
  if (!data.startsWith("%PDF-")) throw Error("Choose a valid PDF.");
  return btoa(data);
}
