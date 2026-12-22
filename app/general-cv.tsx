import { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Download,
  FileText,
  History,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
  Check,
  ChevronRight,
  ZoomIn,
  RotateCcw,
} from "lucide-react";
import { Modal, Copy } from "./ui";
import { type Vault, flip } from "@/lib/core";
import { download } from "@/lib/vault";
import { layout, exportPdf, pageH, pageW } from "@/lib/cv-layout";
import {
  asText,
  applyUpdates,
  emptyResume,
  entry,
  saveResume,
  updates,
  safeLink,
  type Resume,
  type Entry,
} from "@/lib/resume";
type Props = {
  v: Vault;
  patch: (d: Partial<Vault>) => void;
  open: (dialog: string) => void;
  dialog: string;
  retry: () => void;
  loadError: boolean;
};
export function Paper({ data }: { data: Resume }) {
  return (
    <div className="sheets">
      {layout(data).map((page, i) => (
        <svg
          key={i}
          role="img"
          className="sheet"
          viewBox={"0 0 " + pageW + " " + pageH}
          aria-label={"General CV · page " + (i + 1)}
        >
          <rect width={pageW} height={pageH} fill="white" />
          {page.map((p, n) => {
            if (p.rule)
              return (
                <path
                  key={n}
                  d={"M34 " + p.y + " H561"}
                  stroke={p.color}
                  strokeWidth=".5"
                />
              );
            if (p.person)
              return (
                <g
                  key={n}
                  transform={"translate(" + p.x + " " + p.y + ")"}
                  fill="none"
                  stroke="#000"
                  strokeWidth=".65"
                >
                  <circle cx="3" cy="-4.8" r="1.3" />
                  <path d="M0.5 0 Q3 -6 5.5 0" />
                </g>
              );
            const span = (
              <text
                key={n}
                xmlSpace="preserve"
                x={p.x}
                y={p.y}
                fill={p.color}
                fontSize={p.size}
                fontFamily={"cv-" + p.font}
              >
                {p.text}
              </text>
            );
            return p.url ? (
              <a key={n} href={p.url} target="_blank" rel="noreferrer">
                {span}
              </a>
            ) : (
              span
            );
          })}
        </svg>
      ))}
    </div>
  );
}
function Input({
  label,
  val,
  update,
  long = false,
  link = false,
}: {
  label: string;
  val: string;
  update: (s: string) => void;
  long?: boolean;
  link?: boolean;
}) {
  return (
    <label>
      {label}
      {long ? (
        <textarea
          value={val}
          rows={Math.min(10, Math.max(3, val.split("\n").length + 1))}
          maxLength={6000}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          value={val}
          maxLength={500}
          onChange={(e) => update(e.target.value)}
        />
      )}
      {link && val && !safeLink(val) && (
        <small className="danger">
          Start with https://, mailto: or tel: for a clickable link.
        </small>
      )}
    </label>
  );
}
function editCopy(r: Resume, fn: (d: Resume) => void) {
  const d = structuredClone(r);
  fn(d);
  return d;
}
const named = (k: string) =>
  k === "Education"
    ? "education entry"
    : k === "Projects"
      ? "project"
      : k === "Experience"
        ? "role"
        : k === "Skills"
          ? "skill group"
          : "entry";
export function CV({ v, patch, open, dialog, retry, loadError }: Props) {
  const r = v.general;
  const [draft, set] = useState<Resume | null>(null),
    [section, select] = useState(-1),
    [selected, tick] = useState<string[]>([]),
    [show, preview] = useState(false),
    [note, notify] = useState(""),
    [busy, wait] = useState(false),
    [zoom, expand] = useState(false);
  const direct = /^cv(?:Add|Section):/.test(dialog);
  const index = direct ? Number(dialog.split(":")[1]) : -1;
  const base = r || emptyResume();
  const initial =
    dialog.startsWith("cvAdd:") && base.sections[index]
      ? editCopy(base, (d) => d.sections[index].items.push(entry()))
      : base;
  const data = draft || initial;
  const active = direct ? index : section;
  const g = data.sections[active];
  const proposals = updates(data, v);
  const changed = (fn: (d: Resume) => void) => set(editCopy(data, fn));
  const replace = (i: number, key: keyof Entry, s: string) =>
    changed((d) => {
      d.sections[active].items[i][key] = s;
    });
  const view = (idx: number) => {
    if (direct) {
      open("cvEdit");
    }
    select(idx);
    preview(false);
    document.querySelector("dialog[open]")?.scrollTo({ top: 0 });
  };
  function start(idx = -1) {
    set(r || emptyResume());
    view(idx);
    open("cvEdit");
    notify("");
  }
  function close() {
    if (
      draft &&
      (dialog === "cvEdit" || direct) &&
      JSON.stringify(draft) !== JSON.stringify(r || emptyResume()) &&
      !confirm("Discard unsaved edits?")
    )
      return;
    set(null);
    tick([]);
    preview(false);
    notify("");
    open("");
  }
  function commit(doc: Resume) {
    try {
      patch(saveResume(v, doc));
      set(null);
      tick([]);
      preview(false);
      notify("");
      open("");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Could not save this edit.");
    }
  }
  async function pdf() {
    if (!r) return;
    wait(true);
    notify("");
    try {
      await exportPdf(r);
    } catch {
      notify("PDF creation failed. Check your connection and try again.");
    } finally {
      wait(false);
    }
  }
  const addSection = () => {
    changed((d) =>
      d.sections.push({
        name: "Additional information",
        kind: "work",
        items: [entry()],
      }),
    );
    view(data.sections.length);
  };
  const editor = dialog === "cvEdit" || direct;
  const masterDifferent = !!(r && v.master && asText(r) !== v.master);
  return (
    <>
      {r ? (
        <section className="cvDesk">
          <div className={"paperFrame" + (zoom ? " expanded" : "")}>
            <div className="paperHeader row between wrap">
              <div className="row">
                <FileText />
                <b>General CV</b>
                <small>
                  A4 · {layout(r).length}{" "}
                  {layout(r).length === 1 ? "page" : "pages"}
                </small>
              </div>
              <div className="row">
                <button
                  className="icon"
                  title={zoom ? "Fit preview" : "Enlarge preview"}
                  aria-label={zoom ? "Fit preview" : "Enlarge preview"}
                  onClick={() => expand(!zoom)}
                >
                  <ZoomIn />
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void pdf()}
                >
                  <Download />
                  {busy ? "Preparing…" : "Download PDF"}
                </button>
              </div>
            </div>
            <Paper data={r} />
          </div>
          <div className="cvRail stack">
            {note && !editor && (
              <p className="danger" role="alert">
                {note}
              </p>
            )}
            {masterDifferent && (
              <div className="notice stack">
                Your earlier master is still used for applications. You can
                switch and keep the old text in version history.
                <button onClick={() => commit(r)}>
                  Use general CV for applications
                </button>
              </div>
            )}
            <section className="cvPanel">
              <div className="row between">
                <h3>Edit sections</h3>
                <PenLine />
              </div>
              {["Header & summary", ...r.sections.map((s) => s.name)].map(
                (t, i) => (
                  <button
                    key={i}
                    className="chapter"
                    onClick={() => start(i - 1)}
                  >
                    <span>{t}</span>
                    {i !== 0 && <small>{r.sections[i - 1].items.length}</small>}
                    <ChevronRight />
                  </button>
                ),
              )}
              <button
                className="chapter"
                onClick={() => {
                  start();
                  set({
                    ...r,
                    sections: [
                      ...r.sections,
                      {
                        name: "Additional information",
                        kind: "work",
                        items: [entry()],
                      },
                    ],
                  });
                  select(r.sections.length);
                }}
              >
                <Plus />
                Add section
              </button>
            </section>
            <section className="cvPanel stack">
              <h3>Profile updates</h3>
              <small>
                {updates(r, v).length} suggestions from your approved facts and
                skills. Review additions before updating your CV.
              </small>
              <button
                onClick={() => {
                  tick([]);
                  open("refresh");
                }}
              >
                <RefreshCw />
                Review updates
              </button>
              <button onClick={() => open("import")}>Import a document</button>
            </section>
            <section className="cvPanel stack">
              <button onClick={() => open("cvHistory")}>
                <History />
                Version history
              </button>
              <div className="row wrap">
                <Copy text={asText(r)} />
                <button onClick={() => download(asText(r), "General-CV.txt")}>
                  Text file
                </button>
              </div>
              <small>
                The starting text comes from your private site. Edits and
                earlier versions are saved in this browser.
              </small>
            </section>
          </div>
        </section>
      ) : (
        <section className="stack card">
          <h2>General CV</h2>
          <p role="status">
            {loadError
              ? "Your starting CV could not be loaded. Retry while signed in, or start from your saved profile."
              : "Loading your private CV…"}
          </p>
          {loadError && (
            <div className="row wrap">
              <button className="primary" onClick={retry}>
                Retry
              </button>
              <button onClick={() => start()}>Start a CV</button>
              <button onClick={() => open("refresh")}>Use profile facts</button>
            </div>
          )}
          {v.master && (
            <details>
              <summary>Existing master CV</summary>
              <p className="pre">{v.master}</p>
              <Copy text={v.master} />
            </details>
          )}
        </section>
      )}
      {editor && (
        <Modal title="Edit general CV" wide close={close}>
          <div className="row between wrap">
            <select
              className="chapterPick"
              aria-label="Section to edit"
              value={active}
              onChange={(e) => {
                if (direct && !draft) set(data);
                view(Number(e.target.value));
              }}
            >
              <option value={-1}>Header & summary</option>
              {data.sections.map((s, i) => (
                <option key={i} value={i}>
                  {s.name || "Untitled section"}
                </option>
              ))}
            </select>
            <button onClick={() => preview(!show)}>
              {show ? "Keep editing" : "Preview changes"}
            </button>
          </div>
          {show ? (
            <Paper data={data} />
          ) : !g ? (
            <div className="stack">
              <div className="twoCol">
                <Input
                  val={data.name}
                  label="Full name"
                  update={(s) =>
                    changed((d) => {
                      d.name = s;
                    })
                  }
                />
                <Input
                  val={data.title}
                  label="Headline"
                  update={(s) =>
                    changed((d) => {
                      d.title = s;
                    })
                  }
                />
              </div>
              <Input
                val={data.summary}
                label="Summary"
                long
                update={(s) =>
                  changed((d) => {
                    d.summary = s;
                  })
                }
              />
              <h3>Contact & links</h3>
              {data.contacts.map((c, i) => (
                <div key={i} className="contactRow">
                  <Input
                    label="Display text"
                    val={c.text}
                    update={(s) =>
                      changed((d) => {
                        d.contacts[i].text = s;
                      })
                    }
                  />
                  <Input
                    label="Destination"
                    val={c.url}
                    link
                    update={(s) =>
                      changed((d) => {
                        d.contacts[i].url = s;
                      })
                    }
                  />
                  <button
                    className="icon"
                    aria-label={"Remove contact " + (i + 1)}
                    onClick={() => changed((d) => d.contacts.splice(i, 1))}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              <button
                onClick={() =>
                  changed((d) => d.contacts.push({ text: "", url: "" }))
                }
              >
                <Plus />
                Add contact
              </button>
            </div>
          ) : (
            <>
              <div className="twoCol">
                <Input
                  label="Section name"
                  val={g.name}
                  update={(s) =>
                    changed((d) => {
                      d.sections[active].name = s;
                    })
                  }
                />
                <label>
                  Layout
                  <select
                    value={g.kind}
                    onChange={(e) =>
                      changed((d) => {
                        d.sections[active].kind = e.target
                          .value as typeof g.kind;
                      })
                    }
                  >
                    <option value="study">Education</option>
                    <option value="work">Title & bullet points</option>
                    <option value="skills">Grouped skills</option>
                  </select>
                </label>
              </div>
              {g.items.map((m, i) => (
                <div className="cvEntry stack" key={i}>
                  <div className="row between wrap">
                    <b>
                      {g.name} · {i + 1}
                    </b>
                    <div className="row">
                      {[-1, 1].map((n) => (
                        <button
                          aria-label={n < 0 ? "Move up" : "Move down"}
                          key={n}
                          className="icon"
                          disabled={i + n < 0 || i + n >= g.items.length}
                          onClick={() =>
                            changed((d) => {
                              const a = d.sections[active].items;
                              a.splice(i + n, 0, ...a.splice(i, 1));
                            })
                          }
                        >
                          {n < 0 ? <ArrowUp /> : <ArrowDown />}
                        </button>
                      ))}
                      <button
                        className="icon"
                        aria-label={"Remove entry " + (i + 1)}
                        onClick={() =>
                          changed((d) => d.sections[active].items.splice(i, 1))
                        }
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </div>
                  <Input
                    label={
                      g.kind === "skills"
                        ? "Group"
                        : g.kind === "study"
                          ? "Institution"
                          : "Title or organization"
                    }
                    val={m.heading}
                    update={(s) => replace(i, "heading", s)}
                  />
                  <Input
                    label={
                      g.kind === "skills"
                        ? "Skills"
                        : g.kind === "study"
                          ? "Degree"
                          : "Role or technologies"
                    }
                    val={m.detail}
                    update={(s) => replace(i, "detail", s)}
                  />
                  {g.kind !== "skills" && (
                    <>
                      <div className="twoCol">
                        <Input
                          label="Location"
                          val={m.place}
                          update={(s) => replace(i, "place", s)}
                        />
                        <Input
                          label="Dates or status"
                          val={m.dates}
                          update={(s) => replace(i, "dates", s)}
                        />
                      </div>
                      {g.kind === "study" && (
                        <Input
                          label="Grade or distinction"
                          val={m.extra}
                          update={(s) => replace(i, "extra", s)}
                        />
                      )}
                      <Input
                        label="Project or reference link"
                        val={m.url}
                        link
                        update={(s) => replace(i, "url", s)}
                      />
                      <Input
                        long
                        label="Bullet points · one per line"
                        val={m.points}
                        update={(s) => replace(i, "points", s)}
                      />
                    </>
                  )}
                </div>
              ))}
              <div className="row between wrap">
                <button
                  onClick={() =>
                    changed((d) => d.sections[active].items.push(entry()))
                  }
                >
                  <Plus />
                  Add {named(g.name)}
                </button>
                <button
                  className="link danger"
                  onClick={() => {
                    if (confirm("Remove this section from your draft?")) {
                      changed((d) => d.sections.splice(active, 1));
                      view(-1);
                    }
                  }}
                >
                  Remove section
                </button>
              </div>
            </>
          )}
          {note && <p role="alert">{note}</p>}
          <div className="docFoot row between wrap">
            <button onClick={addSection}>
              <Plus />
              Add section
            </button>
            <button
              className="primary"
              disabled={!data.name.trim()}
              onClick={() => commit(data)}
            >
              <Check />
              Save changes
            </button>
          </div>
        </Modal>
      )}
      {dialog === "refresh" && (
        <Modal title="Update general CV" close={close} wide>
          <p>
            Choose additions, then review the layout before saving. Name,
            summary, phone and email replace the matching fields. Other entries
            are added.
          </p>
          {!proposals.length && (
            <p>
              No new approved facts found. Edit a section directly or import
              another document.
            </p>
          )}
          {proposals.map((f) => (
            <label key={f.id} className="check pickUpdate">
              <input
                type="checkbox"
                checked={selected.includes(f.id)}
                onChange={() => tick(flip(selected, f.id))}
              />
              <span>
                <b>
                  {f.label} · {f.target}
                </b>
                <span>{f.value}</span>
              </span>
            </label>
          ))}
          <div className="docFoot row wrap between">
            <button
              onClick={() => {
                close();
                open("import");
              }}
            >
              Import document
            </button>
            <button
              className="primary"
              onClick={() => {
                set(
                  applyUpdates(
                    data,
                    proposals.filter((f) => selected.includes(f.id)),
                  ),
                );
                preview(true);
                select(-1);
                open("cvEdit");
              }}
            >
              {selected.length
                ? "Preview " + selected.length + " updates"
                : "Edit manually"}
            </button>
          </div>
        </Modal>
      )}
      {dialog === "cvHistory" && (
        <Modal close={close} title="Version history" wide>
          {r && masterDifferent && (
            <details>
              <summary>Earlier master CV</summary>
              <p className="pre">{v.master}</p>
              <Copy text={v.master} />
            </details>
          )}
          {!v.generalHistory?.length &&
            !v.cvHistory.length &&
            !masterDifferent && (
              <p>Your first edit will create a restore point here.</p>
            )}
          {v.generalHistory?.map((doc, i) => (
            <details key={i}>
              <summary>
                {i === 0 ? "Last saved version" : "Saved version " + (i + 1)} ·{" "}
                {doc.name}
              </summary>
              <Paper data={doc} />
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Restore this version and keep the current one in history?",
                    )
                  )
                    commit(doc);
                }}
              >
                <RotateCcw />
                Restore version
              </button>
            </details>
          ))}
          {v.cvHistory.map((s, i) => (
            <details key={"old" + i}>
              <summary>Earlier text {i + 1}</summary>
              <p className="pre">{s}</p>
              <Copy text={s} />
              <button onClick={() => download(s, "Earlier-CV.txt")}>
                Download text
              </button>
            </details>
          ))}
        </Modal>
      )}
    </>
  );
}
