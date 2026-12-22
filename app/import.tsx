import { useEffect, useRef, useState, useMemo } from "react";
import {
  FileUp,
  ScanText,
  ShieldCheck,
  Plus,
  Check,
  Sparkles,
  Search,
  Link2,
  X,
  FileText,
  LoaderCircle,
} from "lucide-react";
import {
  type Vault,
  flip,
  uid,
  norm,
  extractSkills,
  unique,
  fields,
} from "@/lib/core";
import {
  type Scanned,
  readHtml,
  plainPart,
  destination,
} from "@/lib/documents";
import { readDocument, accepted, type ScanOptions } from "@/lib/reader";
import {
  type Candidate,
  duplicateKey,
  eligible,
  classify,
  cloudEligible,
  classifyBatch,
  isSensitive,
  categoryOf,
  extractDocument,
  factLabels,
} from "@/lib/extraction";
import { browserFields } from "@/lib/form-plan";
import {
  currentModel,
  infer,
  cloudBatch,
  stopCloud,
  loadModel,
  type ModelSize,
} from "@/lib/engine";
import { useCloud } from "./cloud";
import { ModelPicker } from "./browser-assist";
import { Modal } from "./ui";

type InputProps = {
  v: Vault;
  patch: (delta: Partial<Vault>) => void;
  close: () => void;
  message: (s: string) => void;
  ai: boolean;
  enable: (b: boolean) => void;
};
const types = [
  "CV or résumé",
  "Transcript or marksheet",
  "Degree or diploma",
  "Certificate",
  "Employment letter",
  "Identity document",
  "Chat history",
  "Other",
];
const pageSize = 12;
const sensitive = (r: Candidate) => isSensitive(r.label + " " + r.value);
export function Import({ v, patch, close, message, ai, enable }: InputProps) {
  const [docs, setDocs] = useState<Scanned[]>([]),
    [raw, write] = useState(""),
    [pasteLinks, paste] = useState<Scanned["parts"][number]["links"]>([]);
  const [mode, setMode] = useState<ScanOptions["mode"]>("auto"),
    [language, lang] = useState("eng"),
    [type, choose] = useState("");
  const [rows, results] = useState<Candidate[] | null>(null),
    [checked, tick] = useState<string[]>([]),
    [skills, tags] = useState<string[]>([]),
    [approved, accept] = useState<string[]>([]);
  const [summary, describe] = useState(""),
    [error, fail] = useState(""),
    [busy, status] = useState(""),
    [thinking, think] = useState(""),
    [notice, notify] = useState("");
  const [query, search] = useState(""),
    [filter, filterBy] = useState("All"),
    [index, move] = useState(0);
  const cloud = useCloud();
  const [model, pick] = useState<ModelSize>(() => currentModel() || "cloud");
  const running = useRef<AbortController | null>(null),
    gen = useRef(0),
    anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seq = gen,
      scan = running;
    return () => {
      seq.current++;
      scan.current?.abort();
    };
  }, []);
  function stop() {
    gen.current++;
    if (thinking && model === "cloud") stopCloud();
    think("");
    running.current?.abort();
    status("");
  }
  function top() {
    anchor.current?.closest("dialog")?.scrollTo({ top: 0 });
  }
  function reset() {
    filterBy("All");
    search("");
    move(0);
    top();
  }
  async function scan(files: File[]) {
    if (!files.length || busy) return;
    const ctrl = new AbortController();
    running.current = ctrl;
    const errors: string[] = [];
    fail("");
    for (const [i, file] of files.entries()) {
      if (ctrl.signal.aborted) break;
      try {
        const report = (s: string) => {
          if (!ctrl.signal.aborted)
            status(
              (files.length > 1 ? i + 1 + "/" + files.length + " · " : "") + s,
            );
        };
        report("Opening " + file.name + "…");
        const doc = await readDocument(
          file,
          { mode, language, signal: ctrl.signal },
          report,
        );
        if (!ctrl.signal.aborted) setDocs((ds) => [...ds, doc]);
      } catch (e) {
        if (!ctrl.signal.aborted)
          errors.push(
            file.name +
              " · " +
              (e instanceof Error ? e.message : "Unable to read this file."),
          );
      }
    }
    if (!ctrl.signal.aborted) {
      status("");
      fail(errors.join(" · "));
      running.current = null;
    }
  }
  const known = useMemo(
    () => new Set(v.facts.map((f) => duplicateKey(f.label, f.value))),
    [v.facts],
  );
  async function suggest(list: Candidate[]) {
    const id = ++gen.current,
      active = () => id === gen.current;
    const queue =
      model === "cloud"
        ? list.filter(cloudEligible).slice(0, 16)
        : list.filter(eligible);
    if (!queue.length) return;
    notify("");
    try {
      think(
        model === "cloud"
          ? "Reviewing categories in one cloud request…"
          : "Starting local AI…",
      );
      await loadModel((s) => {
        if (active()) think(s);
      }, model);
      if (!active()) return;
      enable(true);
      if (model === "cloud") {
        const labels = await classifyBatch(queue, cloudBatch);
        if (!active()) return;
        const changes = new Map(queue.map((r, i) => [r.id, labels[i]]));
        results(
          (old) =>
            old?.map((r) => {
              const label = changes.get(r.id);
              if (!label || r.tag === "Manual") return r;
              return {
                ...r,
                label: label === "Other" ? r.label : label,
                tag: "Cloud AI" as const,
                uncertain: label === "Other",
              };
            }) ?? null,
        );
        notify(
          labels.filter((x) => x !== "Other").length +
            " categories suggested across " +
            queue.length +
            " lines. Check the labels before saving.",
        );
        return;
      }
      let count = 0;
      for (const [i, row] of queue.entries()) {
        if (!active()) return;
        think("Suggesting categories · " + (i + 1) + " of " + queue.length);
        const label = await classify(row, infer);
        if (!active()) return;
        if (label) {
          count++;
          results(
            (old) =>
              old?.map((r) =>
                r.id === row.id && r.tag !== "Manual"
                  ? { ...r, label, tag: "Local AI", uncertain: false }
                  : r,
              ) ?? null,
          );
        }
      }
      notify(
        count
          ? count + " categories suggested by Qwen. Verify them before saving."
          : "No further matches. You can assign categories yourself.",
      );
    } catch (e) {
      if (active()) {
        enable(!!currentModel());
        notify(
          (e instanceof Error ? e.message : "Local AI unavailable.") +
            " Your scan is still available.",
        );
      }
    } finally {
      if (active()) think("");
    }
  }
  async function review() {
    if (busy) return;
    status("Identifying facts and categories…");
    const pasted = plainPart(raw, "");
    pasted.links = [...pasteLinks, ...pasted.links];
    const batch =
      raw.trim() || pasted.links.length
        ? [...docs, { name: "Pasted text", warnings: [], parts: [pasted] }]
        : docs;
    const seen = new Set(known),
      all: Candidate[] = [],
      labels: string[] = [],
      suggestions: string[] = [];
    let previous = 0;
    try {
      for (const d of batch) {
        const text = d.parts.map((p) => p.text).join("\n");
        if (text.length > 3500000 || text.split("\n").length > 60000)
          throw Error(
            "Split " +
              d.name +
              " into sections under 3.5 million characters and 60,000 lines so you can review every result.",
          );
        const found = extractDocument(d, type, seen);
        labels.push(found.kind);
        for (const r of found.rows) {
          all.push(r);
          seen.add(duplicateKey(r.label, r.value));
          if (r.label === "Skills")
            suggestions.push(
              ...r.value
                .split(/[,;|•]/)
                .map((s) => s.trim())
                .filter(
                  (s) => s.length >= 1 && s.length < 44 && !isSensitive(s),
                ),
            );
        }
        previous += found.previousCount;
        suggestions.push(
          ...extractSkills(text.replace(/https?:\/\/\S+|\S+@\S+/gi, " ")),
        );
      }
      const saved = new Set(v.skills.map((s) => norm(s.name)));
      tags(unique(suggestions).filter((s) => !saved.has(norm(s))));
      tick([]);
      accept([]);
      notify("");
      describe(
        unique(labels).join(" · ") +
          (previous ? " · " + previous + " duplicates skipped" : ""),
      );
      results(all);
      reset();
      if (
        model !== "cloud" &&
        ai &&
        currentModel() === model &&
        all.some(eligible)
      )
        void suggest(all);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not analyze this document.");
    } finally {
      status("");
    }
  }
  const selected = new Set(checked);
  const selectedRows = (rows || []).filter(
    (r) => selected.has(r.id) && r.label.trim() && r.value.trim(),
  );
  const count = selectedRows.length + approved.length;
  function save() {
    const seen = new Set(known);
    const facts = [];
    for (const row of selectedRows) {
      const { id, source } = row,
        label = row.label.trim(),
        value = row.value.trim();
      const key = duplicateKey(label, value);
      if (!seen.has(key)) {
        facts.push({ id, label, value, source });
        seen.add(key);
      }
    }
    const add = approved.map((name) => ({
      name,
      level: "Intermediate",
      evidence: "Confirmed during document review",
    }));
    if (!facts.length && !add.length) {
      notify("All selected fields are already in your profile.");
      return;
    }
    stop();
    patch({ facts: [...v.facts, ...facts], skills: [...v.skills, ...add] });
    close();
    message(
      "Saved " +
        facts.length +
        (facts.length === 1 ? " fact and " : " facts and ") +
        add.length +
        (add.length === 1 ? " skill." : " skills."),
    );
  }
  const filters: Record<string, (r: Candidate) => boolean> = {
    All: () => true,
    Links: (r) => r.link,
    "Needs review": (r) => r.uncertain || (r.ocr !== undefined && r.ocr < 75),
    Private: sensitive,
    Selected: (r) => selected.has(r.id),
  };
  const list = (rows || []).filter(
    (r) =>
      filters[filter](r) &&
      (!query ||
        norm(
          r.label +
            " " +
            r.value +
            " " +
            r.source +
            " " +
            r.evidence +
            " " +
            categoryOf(r.label),
        ).includes(norm(query))),
  );
  const at = Math.max(
    0,
    Math.min(index, Math.ceil(list.length / pageSize) - 1),
  );
  function edit(id: string, delta: Partial<Candidate>) {
    results(
      (old) =>
        old?.map((r) =>
          r.id === id ? { ...r, ...delta, tag: "Manual" } : r,
        ) ?? null,
    );
  }
  const candidates = (rows || []).filter(
    (r) => eligible(r) && !selected.has(r.id),
  );
  const batch =
    model === "cloud"
      ? candidates.filter(cloudEligible).slice(0, 16)
      : candidates;
  const canReview = !!(docs.length || raw.trim() || pasteLinks.length);
  return (
    <Modal
      title={rows ? "Review extracted information" : "Import documents"}
      close={() => {
        stop();
        close();
      }}
      wide
    >
      <div className="readerTop" ref={anchor}>
        <ShieldCheck />
        <span>
          {rows
            ? "Select the facts you want to save. Check OCR, links and private details carefully."
            : "Your files are read on this device. Only the facts and skills you approve are saved."}
        </span>
      </div>
      {!rows ? (
        <div className="readerStack">
          <div className="twoCol">
            <label>
              Text recognition
              <select
                value={mode}
                disabled={!!busy}
                onChange={(e) => setMode(e.target.value as ScanOptions["mode"])}
              >
                <option value="auto">Automatic</option>
                <option value="deep">Deep OCR · all pages</option>
                <option value="digital">Digital text only for documents</option>
              </select>
            </label>
            <label>
              OCR language
              <select
                value={language}
                disabled={!!busy}
                onChange={(e) => lang(e.target.value)}
              >
                <option value="eng">English</option>
                <option value="eng+ben">Bengali + English</option>
                <option value="eng+hin">Hindi + English</option>
                <option value="eng+ben+hin">All three languages</option>
              </select>
            </label>
          </div>
          <label
            className="upload docDrop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void scan(Array.from(e.dataTransfer.files));
            }}
          >
            <FileUp />
            <b>Drop documents or choose files</b>
            <small>
              PDF, Word (.docx), spreadsheets (.xlsx), slides (.pptx),
              OpenDocument, photos, HTML, CSV, JSON and text · 40 MB each
            </small>
            <input
              multiple
              type="file"
              accept={accepted}
              disabled={!!busy}
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = "";
                void scan(files);
              }}
            />
          </label>
          <small>
            These settings apply to newly added files. Use deep OCR for
            screenshots inside documents. Photos always use OCR.
          </small>
          {busy && (
            <div role="status" className="readerTop">
              <LoaderCircle className="spin" />
              <span>{busy}</span>
              <button onClick={stop}>Stop</button>
            </div>
          )}
          {docs.map((d, i) => (
            <section key={i} className="readResult">
              <div className="row between">
                <div>
                  <b>{d.name}</b>
                  <small>
                    {d.parts
                      .reduce((n, p) => n + p.text.length, 0)
                      .toLocaleString()}{" "}
                    characters ·{" "}
                    {d.parts.reduce((n, p) => n + p.links.length, 0)} embedded
                    links · {d.parts.filter((p) => p.ocr !== undefined).length}{" "}
                    OCR scans
                  </small>
                </div>
                <button
                  className="icon"
                  aria-label={"Remove " + d.name}
                  onClick={() => setDocs(docs.filter((_, j) => i !== j))}
                >
                  <X />
                </button>
              </div>
              {d.warnings.map((w, j) => (
                <small key={j} className="warn">
                  {w}
                </small>
              ))}
              <details>
                <summary>Inspect text and embedded links</summary>
                {d.parts.map((p, j) => (
                  <div className="readerStack" key={j}>
                    <label>
                      {p.section}
                      {p.ocr !== undefined
                        ? " · OCR " + p.ocr + "% confidence"
                        : ""}
                      <textarea
                        rows={5}
                        value={p.text}
                        onChange={(e) =>
                          setDocs(
                            docs.map((entry, k) =>
                              i !== k
                                ? entry
                                : {
                                    ...entry,
                                    parts: entry.parts.map((pt, n) =>
                                      j === n
                                        ? { ...pt, text: e.target.value }
                                        : pt,
                                    ),
                                  },
                            ),
                          )
                        }
                      />
                    </label>
                    {p.links.map((l, n) => (
                      <small key={n}>
                        {l.title || "Embedded link"} · {l.url}
                      </small>
                    ))}
                  </div>
                ))}
              </details>
            </section>
          ))}
          <label>
            Or paste text, links or an image
            <textarea
              rows={docs.length ? 2 : 4}
              value={raw}
              placeholder="Paste a CV, certificate, table or other text…"
              onPaste={(e) => {
                const imgs = Array.from(e.clipboardData.files);
                if (imgs.length) {
                  e.preventDefault();
                  void scan(imgs);
                  return;
                }
                const html = e.clipboardData.getData("text/html");
                if (html) {
                  const result = readHtml(html);
                  if (result.links.length) {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const keep =
                      el.selectionStart === 0 &&
                      el.selectionEnd === el.value.length
                        ? []
                        : pasteLinks;
                    paste([...keep, ...result.links]);
                    write(
                      raw.slice(0, el.selectionStart) +
                        (e.clipboardData.getData("text/plain") || result.text) +
                        raw.slice(el.selectionEnd),
                    );
                  }
                }
              }}
              onChange={(e) => {
                write(e.target.value);
                if (!e.target.value) paste([]);
              }}
            />
          </label>
          {!!pasteLinks.length && (
            <details>
              <summary>{pasteLinks.length} pasted links</summary>
              {pasteLinks.map((l, i) => (
                <div className="row" key={i}>
                  <small>{l.url}</small>
                  <button
                    onClick={() => paste(pasteLinks.filter((_, j) => i !== j))}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </details>
          )}
          <label>
            Document type
            <select value={type} onChange={(e) => choose(e.target.value)}>
              <option value="">Detect automatically</option>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {error && (
            <p role="alert" className="danger">
              {error}
            </p>
          )}
          <button
            className="primary"
            disabled={!canReview || !!busy}
            onClick={() => void review()}
          >
            <ScanText />
            Extract and review
          </button>
        </div>
      ) : (
        <>
          <div className="row between wrap">
            <div>
              <h3>
                {rows.length} new {rows.length === 1 ? "fact" : "facts"}
              </h3>
              <small>{summary}</small>
            </div>
            <button
              onClick={() => {
                stop();
                results(null);
                top();
              }}
            >
              <FileText />
              Review sources
            </button>
          </div>
          {!!skills.length && (
            <details>
              <summary>
                Suggested skills ({skills.length}) · {approved.length} selected
              </summary>
              <small>
                Choose skills you have used at an intermediate level. You can
                adjust levels later.
              </small>
              <div className="row wrap">
                {skills.map((s) => (
                  <button
                    key={s}
                    className={approved.includes(s) ? "picked" : ""}
                    onClick={() => accept(flip(approved, s))}
                  >
                    {approved.includes(s) && <Check />}
                    {s}
                  </button>
                ))}
              </div>
            </details>
          )}
          {(!!candidates.length || thinking || notice) && (
            <div className="localSuggest">
              {thinking ? (
                <div className="row between wrap" role="status">
                  <span>{thinking}</span>
                  <button onClick={stop}>Stop AI</button>
                </div>
              ) : (
                <>
                  {!!candidates.length && (
                    <>
                      <div className="row between wrap">
                        <b>
                          <Sparkles /> Category suggestions
                        </b>
                        <button
                          disabled={
                            !batch.length ||
                            (model === "cloud" &&
                              (!cloud.linked || !!cloud.retryAt))
                          }
                          onClick={() => void suggest(batch)}
                        >
                          Analyze {batch.length} with{" "}
                          {model === "cloud" ? "cloud AI" : "Qwen"}
                        </button>
                      </div>
                      <small>
                        {model === "cloud"
                          ? "Only the lines listed below are sent for labels. Check for private information before sending. Original documents stay on your device."
                          : "Optional on-device AI can suggest labels for unclear lines. It cannot change values."}
                      </small>
                      {model === "cloud" && !!batch.length && (
                        <details>
                          <summary>
                            Review the {batch.length} lines to send
                          </summary>
                          <ol>
                            {batch.map((r) => (
                              <li key={r.id}>{r.value.slice(0, 500)}</li>
                            ))}
                          </ol>
                        </details>
                      )}
                      <details
                        open={
                          model === "cloud" &&
                          (!cloud.linked || !!cloud.retryAt || cloud.alternate)
                        }
                      >
                        <summary>Model options</summary>
                        <ModelPicker model={model} change={pick} />
                      </details>
                    </>
                  )}
                  {notice && <p role="status">{notice}</p>}
                </>
              )}
            </div>
          )}
          {rows.length > 0 && (
            <>
              <label className="search docSearch">
                <Search />
                <input
                  type="search"
                  aria-label="Search extracted information"
                  placeholder="Find a field, value or source…"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    move(0);
                  }}
                />
              </label>
              <div className="row wrap docFilters">
                {Object.entries(filters).map(([k, match]) => (
                  <button
                    key={k}
                    aria-pressed={filter === k}
                    className={filter === k ? "picked" : ""}
                    onClick={() => {
                      filterBy(k);
                      move(0);
                    }}
                  >
                    {k} {rows.filter(match).length}
                  </button>
                ))}
              </div>
            </>
          )}
          {!list.length && (
            <p>
              {rows.length
                ? "No matching fields. Change the filter or search."
                : "No new facts found. Check your sources or add a missing field."}
            </p>
          )}
          {list.slice(at * pageSize, (at + 1) * pageSize).map((r) => {
            const safe = destination(r.value);
            return (
              <section
                className={"docFact " + (selected.has(r.id) ? "approved" : "")}
                key={r.id}
              >
                <div className="row between wrap">
                  <label className="check">
                    <input
                      type="checkbox"
                      aria-label={"Approve " + r.label}
                      checked={selected.has(r.id)}
                      disabled={!!thinking && eligible(r)}
                      onChange={() => tick(flip(checked, r.id))}
                    />
                    {r.link ? <Link2 /> : null}
                    {categoryOf(r.label)}
                  </label>
                  <small className={sensitive(r) ? "warn" : ""}>
                    {sensitive(r) ? "Private · " : ""}
                    {r.tag}
                    {r.ocr !== undefined ? " · OCR " + r.ocr + "%" : ""}
                  </small>
                </div>
                <div className="docFields">
                  <label>
                    Category
                    <input
                      list="labels"
                      value={r.label}
                      maxLength={100}
                      onChange={(e) => edit(r.id, { label: e.target.value })}
                    />
                  </label>
                  <label>
                    Value
                    <textarea
                      value={r.value}
                      rows={r.value.length > 70 ? 3 : 1}
                      maxLength={6000}
                      onChange={(e) => edit(r.id, { value: e.target.value })}
                    />
                  </label>
                </div>
                {r.evidence ? (
                  <details>
                    <summary>
                      {r.source}
                      {r.tag === "Embedded link"
                        ? " · " + r.evidence.slice(0, 85)
                        : ""}
                    </summary>
                    <p className="pre">{r.evidence}</p>
                  </details>
                ) : (
                  <small>{r.source}</small>
                )}
                {safe && /^https?:/i.test(safe.url) && (
                  <a
                    className="readLink"
                    rel="noreferrer noopener"
                    target="_blank"
                    href={safe.url}
                  >
                    Open {new URL(safe.url).hostname}
                  </a>
                )}
              </section>
            );
          })}
          <datalist id="labels">
            {[
              ...new Set([
                ...fields,
                ...factLabels,
                ...browserFields,
                ...rows.map((r) => r.label),
              ]),
            ].map((f) => (
              <option value={f} key={f} />
            ))}
          </datalist>
          {list.length > pageSize && (
            <div className="row between">
              <button
                disabled={at < 1}
                onClick={() => {
                  move(at - 1);
                  top();
                }}
              >
                Previous
              </button>
              <span>
                Page {at + 1} of {Math.ceil(list.length / pageSize)}
              </span>
              <button
                disabled={(at + 1) * pageSize >= list.length}
                onClick={() => {
                  move(at + 1);
                  top();
                }}
              >
                Next page
              </button>
            </div>
          )}
          <div className="docFoot row between wrap">
            <button
              onClick={() => {
                const id = uid();
                results([
                  {
                    id,
                    label: "Other",
                    value: "",
                    source: "Manual",
                    evidence: "",
                    link: false,
                    uncertain: false,
                    tag: "Manual",
                  },
                  ...rows,
                ]);
                reset();
              }}
            >
              <Plus />
              Add fact
            </button>
            <button
              className="primary"
              disabled={!count || !!thinking}
              onClick={save}
            >
              <Check />
              Save approved ({count})
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
