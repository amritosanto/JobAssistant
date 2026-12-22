# JobAssistant

A private, single-person job search app. The six pages share one locally encrypted profile. Review document facts before saving. Imported originals are never sent to the server and are discarded after review. Use Settings to require a separate passphrase and to export or restore an encrypted backup. A browser reset destroys local data.

## Development

The repository includes the CPU inference runtime in compressed form under `vendor/`. Both `npm run dev` and `npm run build` automatically restore the original file and verify its SHA-256 digest. To restore it separately, run `node scripts/restore-runtime.mjs`.

Your profile, uploaded documents and the hosted starting CV are private to your browser or hosting environment. A fresh checkout can start a CV manually in **CV** or use approved facts from **Files**. The optional hosted starter uses the server-side `JA_GENERAL_CV` secret.

Use Node 22.19 or newer. Run npm ci, npm ci --prefix deps, npm run dev, npm test, npx tsc --noEmit and npm run build. The app uses the Vinext server and the bundled assets in public. Rebuild extraction and WebLLM assets if needed with cd deps && npm ci && node build.mjs && node browser.mjs. Run npm run start to test a built worker. The source under companion is also distributed as an optional unpacked Chromium extension. For another hostname, change the owner origin in its manifest, popup and background script, then run node browser.mjs from deps to rebuild the isolated reader and package the helper.

## Behavior

Daily workflow: import a CV in Files, approve facts, review skills, refresh the universal CV, set location and company preferences, then scan and queue jobs. The Apply flow prepares a separate copy. Only the user submits. Keep sensitive documents separate from a CV. Use the official employer page to check eligibility, deadlines and work authorization.

The job feed reads 18 supported public Greenhouse and Ashby boards, up to 75 priority postings per board. Nine are enabled initially. Requests fall back to the public APIs directly if the server cannot reach them. Scans can fail or be incomplete. Snapshots from December 2026 link to specific postings. No offer, response or eligibility is presumed. Local Qwen inference runs in a web worker with WebLLM on WebGPU or Transformers.js on CPU. The first run downloads public model files. No paid inference API is used. The helper requires explicit setup. Email checks are limited to displayed Gmail rows. Job alerts compare public job IDs while the browser runs. Application filling requires an explicit review and a matching site, document and scan. The helper never submits. No original email is stored in the master profile.

## Optional cloud AI

On the private HTTPS site, select **Choose AI → Cloud AI · Gemma 4 → Connect OpenRouter**. Approve access in the new tab and return to JobAssistant. This selects cloud AI in the current browser. No local model or GPU is needed. The default is Gemma 4 31B with NVIDIA Nemotron 3.5 Super VL and GLM 5.3 as free alternatives. If providers are busy, your next attempt can use a separate pool with Nemotron 3.5 Lightning, Gemma 4 26B A4B and INTELLECT-4. The server only permits the explicit free variants with a zero price ceiling. Free capacity, quotas and availability vary. Select **Check free requests** to see the daily counter when available. On a rate limit, the app checks the counter, respects the reported wait time and leaves retrying up to you. No prompt is resubmitted automatically. All free models share the account allowance. A local Qwen model remains available during a limit. JobAssistant never switches to paid inference.

Built-in commands, document reading, OCR and direct form matches run locally. Cloud chat sends the current question. Enable the context checkbox to include relevant CV excerpts, skills and a job. Document classification sends up to 16 previewable lines per request. Cloud form analysis sends unmatched questions, allowed label names and relevant role or CV excerpts in a single batch. Drafting an application answer also sends the question and career excerpts. Cloud requests go through the private site to OpenRouter and its providers, who may store or train on the text. Filtering can miss sensitive data. Check what you share and use local AI for confidential work. AI form suggestions require approval.

For a separate deployment, configure JA_CLOUD_SESSION_KEY as a private runtime secret containing 32 cryptographically random bytes encoded as base64url. The server needs trusted, signed-in site identity and HTTPS. Keep the secret out of client bundles, backups and Git. The app requests a key through OpenRouter's authorization flow with PKCE and stores the result in an encrypted, user-bound HttpOnly cookie for up to 90 days. Disconnect clears this browser's cookie. To revoke the grant itself, remove the JobAssistant key in [OpenRouter settings](https://openrouter.ai/settings/keys). Rotate the site secret to invalidate all existing cookies.

## Document reader

Use Files to import one or more documents, paste rich text, or drop a photo. Select the OCR languages first. Automatic mode checks for sparse PDF text layers and larger image regions. Deep OCR adds every PDF page and supported images inside Office files. Optical recognition, table layouts and category guesses are fallible. Check the extracted text, link destinations and original evidence before saving. A screenshot can only supply visible text.

The reader handles PDF annotations, Word and slide relationships, spreadsheet cells and links, OpenDocument text, HTML, Markdown, delimited tables and JSON. External link destinations remain inert until explicitly opened. Unrecognized lines remain available for manual labeling. Optional local or cloud classification may choose a known category for an unclear line. It cannot generate a new value. Review shows sensitive and uncertain fields separately. Only approved values, labels, source references and skills enter the encrypted profile. Source documents are transient and must be imported again to find newly supported fields.

Limits are 40 MB per file, 350 PDF pages, 3.5 million extracted characters and 60,000 lines per document. Export older binary Office formats as modern Office documents or PDF. Decrypt password-protected files locally first.

## AI browser

Choose Apply on a job, open AI browser, and use the practice option to test on fictional data. In Chrome or Edge, extract the helper ZIP and load the folder in Developer mode. To update an earlier version, replace the contents in place, reload the extension and refresh JobAssistant. For a live application, start a session in the app, navigate to the actual employer form and press Read form with JobAssistant in the toolbar helper. Review the company and origin, especially after redirects. The helper uses activeTab and a 30-minute session.

For each page the helper sends question labels and choices to the originating JobAssistant tab. Contact fields can match approved facts directly. For unfamiliar fields, the selected model chooses an existing fact label or selects a relevant CV line to use in a short response. If the model cannot choose a CV example, the field stays blank for review. Only answers selected in review go back to the form. Employers may save them immediately. Check the result and scan again after moving to another step. Complete sensitive questions, attachments, custom widgets, sign-in and submission yourself. Model suggestions can be wrong.

## Build prompt

Build a six-page chat-controlled JobAssistant for discovering and tracking jobs and internships. Review structured facts from resumes, forms, education records and exported chat history before inserting them into one encrypted profile. Keep documents transient. Give the owner complete control of skills, missing skills, preferred companies, filters, queue, rejection and applications. Match personal evidence against real job listings, tailor a copy of one master CV, ask about gaps and prepare common form fields. Never submit for the user. Suggest application updates from email, label unanswered applications at the start date as inferred rejections, and remove rejected entries after one week. Keep costs at zero with open-source browser tools and optional local or free cloud inference.
