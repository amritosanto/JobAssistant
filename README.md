# JobAssistant

A private, single-person job search app. The six pages share one locally encrypted profile. Review document facts before saving. Imported originals are never sent to the server and are discarded after review. Use Settings to require a separate passphrase and to export or restore an encrypted backup. A browser reset destroys local data.

## Development

The repository includes the CPU inference runtime in compressed form under `vendor/`. Both `npm run dev` and `npm run build` automatically restore the original file and verify its SHA-256 digest. To restore it separately, run `node scripts/restore-runtime.mjs`.

Your profile, uploaded documents and the hosted starting CV are private to your browser or hosting environment. A fresh checkout can start a CV manually in **CV** or use approved facts from **Files**. The optional hosted starter uses the server-side `JA_GENERAL_CV` secret.

Use Node 22.19 or newer. Run npm ci, npm ci --prefix deps, npm run dev, npm test, npx tsc --noEmit and npm run build. The app uses the Vinext server and the bundled assets in public. Rebuild extraction and WebLLM assets if needed with cd deps && npm ci && node build.mjs && node browser.mjs. Run npm run start to test a built worker. The source under companion is also distributed as an optional unpacked Chromium extension. For another hostname, change the owner origin in its manifest, popup and background script, then run node browser.mjs from deps to rebuild the isolated reader and package the helper.

## Behavior

Daily workflow: import a CV in Files, approve facts, review skills, refresh the universal CV, set location and company preferences, then scan and queue jobs. The Apply flow prepares a separate copy. Only the user submits. Keep sensitive documents separate from a CV. Use the official employer page to check eligibility, deadlines and work authorization.

### Discovery and freshness

The directory has 214 employer sources and two job feeds. JobAssistant reads public postings from Greenhouse, Ashby and Lever, searches Microsoft Careers, Google Careers and Amazon Jobs, and imports Jobicy and Arbeitnow listings. The [Simplify internship index](https://github.com/SimplifyJobs/Summer2026-Internships) provided public links for identifying employer boards. Results are requested from the current sources. Static examples only appear in saved work. The budget is 75 prioritized postings per source, with up to four internship, entry-level or AI highlights from each additional board. Select a company in Settings for its full capped result set. Source pages and search APIs may return fewer roles or become unavailable.

The hosted private site stores public listings in D1. A scheduled task checks the directory every six hours at 00:00, 06:00, 12:00 and 18:00 India time. See [FEED.md](FEED.md) and the migration under drizzle for setup on a different host. A checkout needs its own database binding, owner authentication and scheduler. Client-side scans can still fetch selected boards with no shared cache. The optional browser badge separately checks selected boards among the original 18 Greenhouse and Ashby employers. Email checks are limited to visible Gmail rows.

The app hides expired results with known deadlines and marks stale or unconfirmed results. A role can disappear because it closed, fell out of a limited search or changed its link. Saved applications and drafts are retained. Use the original posting for deadlines and requirements. The 2028 view highlights relevant roles and indicates whether the posting mentions 2028. The eligibility check compares job details against career evidence. Neither feature establishes eligibility.

## Optional cloud AI

On the private HTTPS site, select **Choose AI → Cloud AI · Gemma 4 → Connect OpenRouter**. Approve access in the new tab and return to JobAssistant. This selects cloud AI in the current browser. No local model or GPU is needed. The default is Gemma 4 31B with NVIDIA Nemotron 3.5 Super VL and GLM 5.3 as free alternatives. If providers are busy, your next attempt can use a separate pool with Nemotron 3.5 Lightning, Gemma 4 26B A4B and INTELLECT-4. The server only permits the explicit free variants with a zero price ceiling. Free capacity, quotas and availability vary. Select **Check free requests** to see the daily counter when available. On a rate limit, the app checks the counter, respects the reported wait time and leaves retrying up to you. No prompt is resubmitted automatically. All free models share the account allowance. A local Qwen model remains available during a limit. JobAssistant never switches to paid inference.

Built-in commands, document reading, OCR and direct form matches run locally. Cloud chat sends the current question. Enable the context checkbox to include relevant CV excerpts, skills and a job. Document classification sends up to 16 previewable lines per request. Cloud form analysis sends unmatched questions, allowed label names and relevant role or CV excerpts in a single batch. Drafting an application answer also sends the question and career excerpts. Cloud requests go through the private site to OpenRouter and its providers, who may store or train on the text. Filtering can miss sensitive data. Check what you share and use local AI for confidential work. Automatic filling is an opt-in session. Choose per-answer review to approve fields one by one.

For a separate deployment, configure JA_CLOUD_SESSION_KEY as a private runtime secret containing 32 cryptographically random bytes encoded as base64url. The server needs trusted, signed-in site identity and HTTPS. Keep the secret out of client bundles, backups and Git. The app requests a key through OpenRouter's authorization flow with PKCE and stores the result in an encrypted, user-bound HttpOnly cookie for up to 90 days. Disconnect clears this browser's cookie. To revoke the grant itself, remove the JobAssistant key in [OpenRouter settings](https://openrouter.ai/settings/keys). Rotate the site secret to invalidate all existing cookies.

## Document reader

Use Files to import one or more documents, paste rich text, or drop a photo. Select the OCR languages first. Automatic mode checks for sparse PDF text layers and larger image regions. Deep OCR adds every PDF page and supported images inside Office files. Optical recognition, table layouts and category guesses are fallible. Check the extracted text, link destinations and original evidence before saving. A screenshot can only supply visible text.

The reader handles PDF annotations, Word and slide relationships, spreadsheet cells and links, OpenDocument text, HTML, Markdown, delimited tables and JSON. External link destinations remain inert until explicitly opened. Unrecognized lines remain available for manual labeling. Optional local or cloud classification may choose a known category for an unclear line. It cannot generate a new value. Review shows sensitive and uncertain fields separately. Only approved values, labels, source references and skills enter the encrypted profile. Source documents are transient and must be imported again to find newly supported fields.

Limits are 40 MB per file, 350 PDF pages, 3.5 million extracted characters and 60,000 lines per document. Export older binary Office formats as modern Office documents or PDF. Decrypt password-protected files locally first.

## AI browser

1. Download JobAssistant-Helper.zip from Settings and extract it. In Chrome or Edge, enable Developer mode on the extensions page, choose **Load unpacked** and select the directory containing manifest.json. To update, replace the old files, reload the extension and refresh the app. Check that version 3 is connected.
2. In **Apply → AI browser**, check the destination, saved facts and PDF choice. Select **Fill application** for automatic operation or **Review each answer first** for individual approvals. Employers may save answers and attachments immediately. Always check that you trust the destination.
3. The helper can open common Ashby and Lever application paths directly. Greenhouse, Ashby, Lever, Microsoft and Amazon have named host permissions. On other HTTPS sites, use the toolbar action **Read or resume application** to grant temporary access to the current tab. Verify each changed destination.
4. The built-in nearest-neighbor text classifier, exact matches and CV evidence ranking operate locally without a model download, paid service or GPU. For remaining questions you may additionally enable local Qwen or explicitly opt into a connected free cloud model. Only known facts or answers based on selected evidence go to fields. Review predictions, especially names, education and personal statements.
5. Automatic sessions last up to 30 minutes and stop after 12 steps without a manual resume. The helper rechecks the active document and fields, fills supported empty inputs, chooses unique options, and can attach the general CV or a selected PDF up to 4.5 MB to an identifiable résumé upload. Only unambiguous non-submit navigation buttons and same-origin application links are followed. A model cannot supply commands, destinations or selectors.
6. Sign-ins, CAPTCHA, declarations, work authorization, unsupported custom widgets, embedded forms, missing details and ambiguous navigation can need manual action. After intervening, use **Resume after my edits** or the toolbar action. Check the result on the employer page and click the final submission yourself. No helper can guarantee an employer's behavior on autosave or step changes.

### Open-source browser assistant

The original code in companion/, app/browser-assist.tsx, lib/autofill.ts, lib/field-intent.ts, lib/form-plan.ts and lib/form-reader.ts is available under the [MIT license](companion/LICENSE). Run **cd deps && node browser.mjs** to regenerate the reader and ZIP. The extension includes the license. Other bundled components, third-party services and optional models retain their own terms.

## Build prompt

Build a six-page chat-controlled JobAssistant for discovering and tracking jobs and internships. Review structured facts from resumes, forms, education records and exported chat history before inserting them into one encrypted profile. Keep documents transient. Give the owner complete control of skills, missing skills, preferred companies, filters, queue, rejection and applications. Match personal evidence against real job listings, tailor a copy of one master CV, ask about gaps and prepare common form fields. Never submit for the user. Suggest application updates from email, label unanswered applications at the start date as inferred rejections, and remove rejected entries after one week. Keep costs at zero with open-source browser tools and optional local or free cloud inference.
