import { useState } from "react";
import {
  Plus,
  FileUp,
  ShieldCheck,
  Pencil,
  BookOpen,
  LockKeyhole,
} from "lucide-react";
import {
  matchingSkills,
  boards,
  fields,
  flip,
  iso,
  levels,
  norm,
  split,
  uid,
  unique,
  type Vault,
  type Fact,
  type Skill,
  type Job,
} from "@/lib/core";
import { categoryOf, factLabels } from "@/lib/extraction";
import { browserFields } from "@/lib/form-plan";
import { useCloud } from "./cloud";
import { ModelPicker } from "./browser-assist";
import { loadModel, currentModel, type ModelSize } from "@/lib/engine";
import {
  backup,
  restore,
  download,
  save,
  protectedByPassword,
} from "@/lib/vault";
import { Modal, Empty } from "./ui";

export type Props = { v: Vault; patch: (delta: Partial<Vault>) => void };
type Close = { close: () => void };
type Open = { open: (k: string) => void };
export function Files({
  v,
  edit,
  open,
}: { v: Vault; edit: (f: Fact) => void } & Open) {
  const [group, groupBy] = useState("All categories"),
    [search, find] = useState("");
  const categories = unique(v.facts.map((f) => categoryOf(f.label)));
  const shown = v.facts.filter(
    (f) =>
      (group === "All categories" || categoryOf(f.label) === group) &&
      norm(f.label + " " + f.value + " " + f.source).includes(norm(search)),
  );
  return (
    <>
      <div className="sectionTitle">
        <h2>
          Master profile{" "}
          <small>
            {v.facts.length} {v.facts.length === 1 ? "fact" : "facts"}
          </small>
        </h2>
        <button onClick={() => open("fact")}>
          <Plus />
          Add fact
        </button>
      </div>
      <div className="notice">
        <ShieldCheck />
        Only facts you approve are saved. Original documents stay on your device
        and are discarded from the app after review. Reattach them directly to
        an employer’s form when required.
      </div>
      {!v.facts.length ? (
        <Empty title="Build your profile from a document">
          <p>
            Use a CV, transcript, certificate, passport, form or exported chat
            history. You can also enter details manually.
          </p>
          <button onClick={() => open("import")}>
            <FileUp />
            Import document
          </button>
        </Empty>
      ) : (
        <>
          <div className="docFields profileFilters">
            <select
              aria-label="Filter saved categories"
              value={group}
              onChange={(e) => groupBy(e.target.value)}
            >
              <option>All categories</option>
              {categories.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <input
              aria-label="Search saved facts"
              placeholder="Search facts and sources…"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
          </div>
          <div className="card list">
            {!shown.length && <p style={{ padding: 18 }}>No matching facts.</p>}
            {shown.map((f) => (
              <button key={f.id} onClick={() => edit(f)} className="item">
                <div>
                  <b>{f.label}</b>
                  <p className="pre">{f.value}</p>
                  <small>{f.source}</small>
                </div>
                <Pencil />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
export function FactEditor({
  v,
  patch,
  fact,
  close,
}: Props & Close & { fact?: Fact }) {
  const [label, setLabel] = useState(fact?.label || "Full name"),
    [text, set] = useState(fact?.value || "");
  return (
    <Modal title={fact ? "Edit fact" : "Add profile fact"} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim() || !text.trim()) return;
          patch({
            facts: [
              ...v.facts.filter((f) => f.id !== fact?.id),
              {
                id: fact?.id || uid(),
                source: fact?.source || "Manual",
                label: label.trim(),
                value: text.trim(),
              },
            ],
          });
          close();
        }}
      >
        <label>
          Field
          <input
            list="fields"
            maxLength={100}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
          />
        </label>
        <datalist id="fields">
          {[...new Set([...fields, ...factLabels, ...browserFields])].map(
            (f) => (
              <option key={f}>{f}</option>
            ),
          )}
        </datalist>
        <label>
          Value
          <textarea
            value={text}
            onChange={(e) => set(e.target.value)}
            required
            rows={5}
            maxLength={6000}
          />
        </label>
        <div className="row">
          {fact && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (
                  confirm(
                    "Delete this fact? Existing CV copies will stay unchanged.",
                  )
                ) {
                  patch({ facts: v.facts.filter((f) => f.id !== fact.id) });
                  close();
                }
              }}
            >
              Delete
            </button>
          )}
          <button className="primary">Save fact</button>
        </div>
      </form>
    </Modal>
  );
}
export { Import } from "./import";
export function Skills({
  v,
  patch,
  required,
  jobs,
  edit,
  open,
  queued,
  go,
}: Props &
  Open & {
    jobs: Job[];
    required: boolean;
    queued: boolean;
    go: (i: number) => void;
    edit: (s: Skill) => void;
  }) {
  const [filter, set] = useState(""),
    [missing, only] = useState(true);
  const pool = matchingSkills(v);
  const fromCV = pool.filter((s) => s.level === "On CV");
  const known = (n: string) =>
    pool.some((s) => norm(s.name) === norm(n) && s.level !== "Learning");
  const sample = jobs.filter((j) =>
    norm([j.company, j.title, j.location, ...j.skills].join(" ")).includes(
      norm(filter),
    ),
  );
  const counts = new Map<string, Job[]>();
  for (const j of sample)
    for (const s of j.skills) counts.set(s, [...(counts.get(s) || []), j]);
  const sorted = [...counts]
    .sort((a, b) => b[1].length - a[1].length)
    .filter(([s]) => !missing || !known(s));
  if (required)
    return (
      <>
        <div className="sectionTitle">
          <h2>Skill gaps</h2>
          <label className="check">
            <input
              type="checkbox"
              checked={missing}
              onChange={() => only(!missing)}
            />
            Missing only
          </label>
        </div>
        <div className="stack card">
          <p>
            Based on {sample.length} {queued ? "queued" : "available"} roles.
            Matching includes skills in your general CV. Frequency shows how
            often a skill appears. A mention can be optional.
          </p>
          <input
            placeholder="Narrow by role, employer, location or skill"
            aria-label="Narrow skill analysis"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
          {v.goals.length > 0 && (
            <>
              <h3>My learning plan</h3>
              <div className="row wrap">
                {v.goals.map((s) => (
                  <button
                    key={s}
                    onClick={() =>
                      edit(
                        v.skills.find((a) => a.name === s) || {
                          name: s,
                          level: "Learning",
                          evidence: "",
                        },
                      )
                    }
                  >
                    <BookOpen />
                    {s}
                  </button>
                ))}
              </div>
            </>
          )}
          {!sorted.length && (
            <p>
              No matching gaps. Try a broader filter or review all mentions.
            </p>
          )}
          {sorted.map(([s, js]) => (
            <div className="gap" key={s}>
              <details>
                <summary>
                  {s}{" "}
                  <small>
                    {known(s)
                      ? "Confirmed"
                      : js.length === 1
                        ? "1 role"
                        : js.length + " roles"}
                  </small>
                </summary>
                <p>
                  {js
                    .slice(0, 6)
                    .map((j) => j.company + " · " + j.title)
                    .join(" / ")}
                </p>
              </details>
              <progress value={js.length} max={sample.length} />
              <b>{Math.round((js.length * 100) / sample.length)}%</b>
              <button onClick={() => patch({ goals: flip(v.goals, s) })}>
                {v.goals.includes(s) ? "Remove" : "Plan"}
              </button>
            </div>
          ))}
        </div>
      </>
    );
  return (
    <>
      <div className="sectionTitle">
        <h2>
          My skills <small>{v.skills.length}</small>
        </h2>
        <button onClick={() => open("import")}>Import from a file</button>
      </div>
      {fromCV.length > 0 && (
        <details className="card cvSkills">
          <summary>{fromCV.length} skills from your general CV</summary>
          <p>
            These count toward matches. Select one to add your level or
            evidence.
          </p>
          <div className="row wrap">
            {fromCV.map((s) => (
              <button
                key={s.name}
                onClick={() => edit({ ...s, level: "Intermediate" })}
              >
                {s.name}
              </button>
            ))}
          </div>
        </details>
      )}
      {!v.skills.length && fromCV.length ? null : !v.skills.length ? (
        <Empty title="No confirmed skills yet">
          <p>
            Add a skill manually or review suggestions from your CV or ChatGPT
            history.
          </p>
          <button onClick={() => open("skill")}>Add a skill</button>
        </Empty>
      ) : (
        <div className="card list">
          {v.skills.map((s) => (
            <button className="item" key={s.name} onClick={() => edit(s)}>
              <div>
                <b>{s.name}</b> <span className="pill">{s.level}</span>
                <p>{s.evidence || "Add supporting evidence"}</p>
              </div>
              <Pencil />
            </button>
          ))}
        </div>
      )}
      <div className="sectionTitle">
        <h3>Learning plan</h3>
        <button onClick={() => go(5)}>Explore gaps</button>
      </div>
      <div className="row wrap">
        {v.goals.length ? (
          v.goals.map((n) => (
            <button
              key={n}
              onClick={() =>
                edit(
                  v.skills.find((s) => s.name === n) || {
                    name: n,
                    level: "Learning",
                    evidence: "",
                  },
                )
              }
            >
              {n}
            </button>
          ))
        ) : (
          <p>Choose skills from Required skills to build your plan.</p>
        )}
      </div>
    </>
  );
}
export function SkillEditor({
  v,
  patch,
  skill,
  close,
}: Props & Close & { skill?: Skill }) {
  const [name, set] = useState(skill?.name || ""),
    [level, rate] = useState(skill?.level || "Intermediate"),
    [evidence, note] = useState(skill?.evidence || "");
  const exists = v.skills.some((s) => s.name === skill?.name);
  return (
    <Modal title={exists ? "Edit skill" : "Confirm skill"} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const names = unique(split(name));
          if (!names.length) return;
          const skills = v.skills.filter(
            (s) =>
              s.name !== skill?.name &&
              !names.some((n) => norm(n) === norm(s.name)),
          );
          const goals =
            level === "Learning"
              ? unique([...v.goals, ...names])
              : v.goals.filter((g) => !names.map(norm).includes(norm(g)));
          patch({
            skills: [
              ...skills,
              ...names.map((name) => ({ name, level, evidence })),
            ],
            goals,
          });
          close();
        }}
      >
        <label>
          Skill or comma-separated skills
          <input
            value={name}
            placeholder="Python, SQL, PyTorch"
            required
            onChange={(e) => set(e.target.value)}
            maxLength={350}
          />
        </label>
        <label>
          Proficiency
          <select value={level} onChange={(e) => rate(e.target.value)}>
            {levels.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Evidence or project link
          <textarea
            rows={4}
            value={evidence}
            maxLength={3000}
            onChange={(e) => note(e.target.value)}
          />
        </label>
        <small>
          Learning skills stay out of match scores. Saving a duplicate updates
          its level and evidence.
        </small>
        <div className="row">
          {exists && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (confirm("Remove this skill?")) {
                  patch({
                    skills: v.skills.filter((s) => s.name !== skill?.name),
                  });
                  close();
                }
              }}
            >
              Delete
            </button>
          )}
          <button className="primary">Save skill</button>
        </div>
      </form>
    </Modal>
  );
}
export { CV } from "./general-cv";
export function Preferences({
  v,
  patch,
  ai,
  enable,
  linked,
  open,
  close,
}: Props &
  Open &
  Close & { ai: boolean; enable: (b: boolean) => void; linked: boolean }) {
  const [p, set] = useState(""),
    [err, fail] = useState(""),
    [status, update] = useState(""),
    [loading, wait] = useState(false),
    [pending, preview] = useState<Vault | null>(null),
    [saving, busy] = useState(false);
  const [searchBoards, setSearchBoards] = useState("");
  const [pw, protect] = useState(protectedByPassword);
  const cloud = useCloud();
  const [model, pick] = useState<ModelSize>(() => currentModel() || "cloud");
  async function run(f: () => Promise<void>) {
    fail("");
    busy(true);
    try {
      await f();
    } catch {
      fail(
        "Could not complete that action. Check your passphrase, backup and browser storage.",
      );
    } finally {
      busy(false);
    }
  }
  return (
    <Modal title="Settings" close={close} wide>
      <h3>Search preferences</h3>
      <div className="twoCol">
        <label>
          Preferred companies, in order
          <input
            value={v.companies}
            placeholder="Microsoft, Google, Amazon"
            onChange={(e) => patch({ companies: e.target.value })}
          />
        </label>
        <label>
          Preferred locations
          <input
            value={v.locations}
            placeholder="India, Remote, London"
            onChange={(e) => patch({ locations: e.target.value })}
          />
        </label>
      </div>
      <label>
        Role or skill priorities
        <input
          value={v.terms}
          placeholder="Machine learning, Python, Research"
          onChange={(e) => patch({ terms: e.target.value })}
        />
      </label>
      <small>
        Comma-separated preferences influence Recommended order. With no
        location preference, early-career AI roles in India get a small boost.
        Add a job manually for employers without a supported board.
      </small>
      <label className="check">
        <input
          type="checkbox"
          checked={v.discovery !== false}
          onChange={() => patch({ discovery: v.discovery === false })}
        />
        Cloud discovery · {Object.keys(boards).length} sources
      </label>
      <small>
        Include directory highlights and dedicated search feeds. Select
        additional employers below for deeper coverage. Use Scan jobs after
        changes.
      </small>
      <details>
        <summary>Employer boards · {v.sources.length} selected</summary>
        <input
          placeholder="Find an employer"
          aria-label="Find an employer"
          value={searchBoards}
          onChange={(e) => setSearchBoards(e.target.value)}
        />
        <div className="twoCol" style={{ maxHeight: 280, overflowY: "auto" }}>
          {Object.keys(boards)
            .filter((b) =>
              b.toLowerCase().includes(searchBoards.trim().toLowerCase()),
            )
            .map((b) => (
              <label key={b} className="check">
                <input
                  type="checkbox"
                  checked={v.sources.includes(b)}
                  onChange={() => patch({ sources: flip(v.sources, b) })}
                />
                {b}
              </label>
            ))}
        </div>
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={v.alerts}
          onChange={() => patch({ alerts: !v.alerts })}
        />
        Sync on open when due and every 6 hours while active
      </label>
      <hr />
      <h3>AI provider</h3>
      <p>
        Choose cloud AI to avoid model downloads or run Qwen on your device.
        Built-in commands and direct profile matching always work locally.
        Review AI answers before using them.
      </p>
      <ModelPicker model={model} change={pick} disabled={loading} />
      <button
        disabled={
          (model === "cloud" && !cloud.linked) ||
          (ai && currentModel() === model) ||
          loading
        }
        onClick={async () => {
          wait(true);
          try {
            await loadModel(update, model);
            enable(true);
            update("Ready in this tab.");
          } catch (e) {
            enable(!!currentModel());
            update(
              e instanceof Error
                ? e.message
                : "Model unavailable. Built-in commands remain available.",
            );
          } finally {
            wait(false);
          }
        }}
      >
        {ai && currentModel() === model
          ? "Model ready"
          : loading
            ? "Loading model…"
            : model === "cloud"
              ? "Use cloud AI"
              : "Enable local AI"}
      </button>
      {status && <small>{status}</small>}
      <button onClick={() => open("helper")}>
        {linked ? "Browser helper 3.0 connected" : "Set up AI browser helper"}
      </button>
      <hr />
      <h3>
        <LockKeyhole />
        Privacy and backups
      </h3>
      <p>
        One encrypted profile is saved in this browser.{" "}
        {pw
          ? "A passphrase is required to unlock it."
          : "It opens automatically with a key stored on this device. Set a passphrase to require a separate unlock."}{" "}
        Export before clearing site data or changing devices. There is no
        password recovery.
      </p>
      <label>
        Passphrase · at least 12 characters
        <input
          type="password"
          autoComplete="new-password"
          value={p}
          onChange={(e) => set(e.target.value)}
          placeholder="For locking, exporting or importing"
        />
      </label>
      <div className="row wrap">
        <button
          disabled={saving || p.length < 12}
          onClick={() =>
            run(async () => {
              if (
                !confirm(
                  "Require this passphrase each time you open the app? Keep it somewhere safe.",
                )
              )
                return;
              await save(v, p);
              protect(true);
              set("");
              fail(
                "Passphrase saved. Use the lock in the sidebar to lock now.",
              );
            })
          }
        >
          {pw ? "Change passphrase" : "Protect profile"}
        </button>
        <button
          disabled={saving || p.length < 12}
          onClick={() =>
            run(async () => {
              download(
                await backup(v, p),
                "JobAssistant-" + iso() + ".json",
                "application/json",
              );
              set("");
              fail("Encrypted backup created.");
            })
          }
        >
          Export encrypted backup
        </button>
      </div>
      <label>
        Restore encrypted backup
        <input
          type="file"
          disabled={saving || p.length < 12}
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f)
              void run(async () => {
                if (f.size > 120e6) throw Error();
                preview(await restore(await f.text(), p));
              });
          }}
        />
      </label>
      {pending && (
        <div className="notice">
          <p>
            {pending.facts.length} facts, {pending.skills.length} skills,{" "}
            {pending.applied.length} applications
          </p>
          <button
            onClick={() => {
              if (
                confirm("Replace the entire local profile with this backup?")
              ) {
                patch(pending);
                close();
              }
            }}
          >
            Replace profile
          </button>
        </div>
      )}
      {err && <p role="status">{err}</p>}
      <small>
        Settings save automatically. Your profile is stored on this device.
        Cloud AI sends requests through OpenRouter. Scans request public job
        boards. No application or email is sent by JobAssistant.
      </small>
    </Modal>
  );
}
