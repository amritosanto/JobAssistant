import { useState, useEffect, useEffectEvent, useRef } from "react";
import {
  Sparkles,
  BookOpen,
  MonitorCheck,
  RefreshCw,
  FileCheck2,
  Download,
  LoaderCircle,
  ShieldCheck,
  Globe,
  Check,
  SquarePen,
} from "lucide-react";
import { type Job, type Vault, blank, tailor } from "@/lib/core";
import { type Scan, type Result, makeReader } from "@/lib/form-reader";
import {
  type Proposal,
  analyze,
  localPlan,
  plan,
  profileChoices,
  fitValue,
} from "@/lib/form-plan";
import {
  modelNames,
  storageNotes,
  currentModel,
  loadModel,
  cloudBatch,
  stopCloud,
  infer,
  type ModelSize,
} from "@/lib/engine";
import { forAutoFill, pdfForApplication } from "@/lib/autofill";
import { Modal } from "./ui";

type Run = {
  session: string;
  token: string;
  origin: string;
  scan?: Scan;
  report?: Result;
  demo: boolean;
  auto?: boolean;
};
type Props = {
  job: Job;
  v: Vault;
  connected: boolean;
  old: boolean;
  close: () => void;
  open: (k: string) => void;
  enable: (b: boolean) => void;
};
const sample = blank();
sample.facts = [
  ["Full name", "Alex Chen"],
  ["Email", "alex@example.org"],
  ["University", "Example Institute"],
  ["Degree", "Master’s"],
  [
    "Projects",
    "Built a Python tool that tests search quality using a small set of labeled examples.",
  ],
].map(([label, value], i) => ({
  id: String(i),
  label,
  value,
  source: "Practice",
}));
sample.skills = [
  { name: "Python", level: "Intermediate", evidence: "Search project" },
];
const sampleJob: Job = {
  title: "Research Engineering Intern",
  company: "Example Labs",
  location: "Remote",
  type: "Internship",
  skills: ["Python", "Retrieval"],
  date: "",
  mode: "Remote",
  url: "",
  source: "Practice",
  id: "example",
  description: "",
};
function post(
  session: string,
  kind: string,
  data: Record<string, unknown> = {},
) {
  window.postMessage({ session, kind, ...data }, location.origin);
}
import { CloudConnection, useCloud } from "./cloud";
export function ModelPicker({
  model,
  change,
  disabled,
}: {
  model: ModelSize;
  change: (n: ModelSize) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <label>
        AI model
        <select
          disabled={disabled}
          value={model}
          onChange={(e) => change(e.target.value as ModelSize)}
        >
          {(Object.keys(modelNames) as ModelSize[]).map((k) => (
            <option value={k} key={k}>
              {modelNames[k]}
            </option>
          ))}
        </select>
        <small>
          {model === "cloud"
            ? storageNotes.cloud
            : currentModel() === model
              ? "Loaded in this tab."
              : storageNotes[model] +
                " The browser can reuse downloaded files."}
        </small>
      </label>
      {model === "cloud" && <CloudConnection disabled={disabled} />}
    </>
  );
}
function SampleForm() {
  return (
    <div className="sampleForm stack">
      <h3>Example Labs · Practice application</h3>
      <label>
        Full name
        <input required />
      </label>
      <label>
        Email
        <input type="email" required />
      </label>
      <label>
        Where are you currently studying?
        <input />
      </label>
      <label>
        Degree
        <select defaultValue="">
          <option value="">Select</option>
          <option>Bachelor’s</option>
          <option>Master’s</option>
          <option>PhD</option>
        </select>
      </label>
      <label>
        Why are you interested in this research role?
        <textarea rows={3} />
      </label>
      <label>
        Location
        <input defaultValue="Remote" />
      </label>
      <label>
        Do you need sponsorship?
        <select defaultValue="">
          <option value="">Select</option>
          <option>Yes</option>
          <option>No</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" />I certify this information is accurate
      </label>
    </div>
  );
}
export function BrowserAssist({
  job,
  v,
  connected,
  old,
  close,
  open,
  enable,
}: Props) {
  const cloud = useCloud();
  const [model, pick] = useState<ModelSize>(() => currentModel() || "cloud");
  const [run, set] = useState<Run | null>(null),
    [rows, propose] = useState<Proposal[]>([]),
    [busy, setBusy] = useState(""),
    [note, show] = useState(""),
    [error, fail] = useState(""),
    [pending, setPending] = useState(false);
  const [attach, toggleAttach] = useState(!!v.general),
    [chosen, choose] = useState<File>(),
    [assist, toggleAI] = useState(
      !!currentModel() && currentModel() !== "cloud",
    ),
    [progress, log] = useState<string[]>([]),
    [paused, pause] = useState(false),
    [partial, warn] = useState("");
  const live = useRef(""),
    generation = useRef(0),
    root = useRef<HTMLDivElement>(null),
    reader = useRef<ReturnType<typeof makeReader> | null>(null),
    box = useRef<HTMLDivElement>(null);
  function cancel() {
    generation.current++;
    if (live.current) post(live.current, "ja-stop");
    live.current = "";
    set(null);
    log([]);
    pause(false);
    warn("");
    reader.current = null;
    setBusy("");
    propose([]);
    fail("");
    show("");
    setPending(false);
  }
  async function inspect(r: Run, withAI: boolean) {
    if (!r.scan) return;
    const token = ++generation.current,
      active = () => token === generation.current;
    const profile = r.demo ? sample : v,
      role = r.demo ? sampleJob : job;
    const suggested = plan(r.scan.fields, profile);
    set(r);
    propose(suggested);
    fail("");
    show("");
    setPending(false);
    setBusy("");
    box.current?.closest("dialog")?.scrollTo({ top: 0 });
    if (!withAI || !suggested.length) return;
    if (!suggested.some((p) => p.kind === "question")) {
      show(
        "All detected fields matched approved facts directly. No model download was needed.",
      );
      return;
    }
    try {
      setBusy(
        model === "cloud" ? "Connecting to cloud AI…" : "Starting local AI…",
      );
      await loadModel((s) => {
        if (active()) setBusy(s);
      }, model);
      if (!active()) return;
      enable(true);
      const aiRows = await analyze(
        suggested,
        profile,
        role,
        profile.drafts[role.id] ?? tailor(profile, role),
        model === "cloud" ? cloudBatch : infer,
        (s) => {
          if (active()) setBusy(s);
        },
        active,
        model === "cloud",
      );
      if (!active()) return;
      propose(aiRows);
      const count = aiRows.filter((r) => r.kind === "model").length;
      show(
        count
          ? count +
              " additional suggestion" +
              (count === 1 ? "" : "s") +
              " to review. Select only the answers you approve."
          : "No additional confident suggestions. Enter any missing answers yourself.",
      );
    } catch (e) {
      if (active()) {
        enable(!!currentModel());
        fail(
          (e instanceof Error ? e.message : "Model unavailable.") +
            " You can still review profile matches and type answers.",
        );
      }
    } finally {
      if (active()) setBusy("");
    }
  }
  async function automate(r: Run, skipExtraModel = false) {
    const scan = r.scan!;
    const id = ++generation.current,
      active = () => id === generation.current && r.session === live.current;
    pause(false);
    setPending(false);
    set(r);
    fail("");
    show("Reading the application…");
    const draft = v.drafts[job.id] ?? tailor(v, job);
    let rows = localPlan(plan(scan.fields, v), v, job, draft);
    let pdf = "";
    try {
      if (
        !skipExtraModel &&
        assist &&
        (model !== "cloud" || cloud.linked) &&
        rows.some((p) => p.kind === "question")
      ) {
        setBusy("Matching answers to your profile…");
        await loadModel((s) => {
          if (active()) setBusy(s);
        }, model);
        if (!active()) return;
        enable(true);
        rows = await analyze(
          rows,
          v,
          job,
          draft,
          model === "cloud" ? cloudBatch : infer,
          (s) => {
            if (active()) setBusy(s);
          },
          active,
          model === "cloud",
        );
      }
    } catch (e) {
      if (active())
        warn(
          (e instanceof Error ? e.message : "AI unavailable.") +
            " Continuing with confirmed facts.",
        );
    }
    if (!active()) return;
    if (scan.attachment && attach) {
      setBusy("Preparing your CV…");
      try {
        pdf = await pdfForApplication(v.general, chosen);
      } catch (e) {
        if (active())
          warn(e instanceof Error ? e.message : "Attach the CV manually.");
      }
    }
    if (!active()) return;
    const values = forAutoFill(rows);
    setBusy("");
    propose(rows);
    show("Filling supported answers…");
    setPending(true);
    post(r.session, "ja-auto", {
      token: r.token,
      values,
      pdf,
      expectCV: !!scan.attachment && attach,
      labels: scan.fields.map((f) => f.label),
    });
  }
  const receive = useEffectEvent((e: MessageEvent) => {
    if (
      e.source !== window ||
      e.origin !== location.origin ||
      !live.current ||
      e.data?.session !== live.current ||
      !run ||
      run.demo
    )
      return;
    const m = e.data;
    if (m.kind === "ja-failed") {
      generation.current++;
      pause(true);
      setBusy("");
      show("");
      fail(m.notice);
      setPending(false);
    }
    if (m.kind === "ja-opened") {
      setPending(false);
      show(
        run.auto
          ? "Opening the application. If the form needs access, click JobAssistant Helper in the employer tab and choose Read or resume application."
          : "Open the employer’s application form, click the JobAssistant Helper extension and choose “Read or resume application”. This tab will reopen for review.",
      );
    }
    if (m.kind === "ja-progress" && run.auto) {
      setPending(false);
      setBusy("");
      pause(!!m.pause);
      show(m.notice || "");
      if (m.report)
        log((old) => [
          ...old,
          "Step " +
            (run.scan?.step || 1) +
            " · " +
            m.report.filled.length +
            " filled" +
            (m.report.attached ? " · CV attached" : "") +
            (m.report.skipped.length
              ? " · " + m.report.skipped.length + " skipped"
              : "") +
            (m.report.remaining.length
              ? " · Check " + m.report.remaining.slice(0, 5).join(", ")
              : ""),
        ]);
    }
    if (m.kind === "ja-form" && Array.isArray(m.scan?.fields)) {
      if (run.auto) {
        void automate({
          ...run,
          token: m.token,
          origin: m.origin,
          scan: m.scan,
        });
        return;
      }
      void inspect(
        {
          ...run,
          token: m.token,
          origin: m.origin,
          scan: m.scan,
          report: undefined,
        },
        model !== "cloud",
      );
    }
    if (m.kind === "ja-filled" && m.token === run.token) {
      setPending(false);
      set({ ...run, report: m.report });
      show("");
      fail("");
    }
  });
  useEffect(() => {
    function listen(e: MessageEvent) {
      receive(e);
    }
    const counter = generation;
    window.addEventListener("message", listen);
    return () => {
      window.removeEventListener("message", listen);
      counter.current++;
      if (live.current) post(live.current, "ja-stop");
    };
  }, []);
  useEffect(() => {
    if (!pending) return;
    const timeout = setTimeout(() => {
      setPending(false);
      fail(
        "No response yet. Check the helper version, reload both tabs and try again.",
      );
    }, 20000);
    return () => clearTimeout(timeout);
  }, [pending]);
  function begin(demo: boolean, auto = false) {
    cancel();
    const session = crypto.randomUUID(),
      r = {
        session,
        token: "",
        origin: demo ? "Sample form" : new URL(job.url).origin,
        demo,
        auto,
      };
    set(r);
    if (!demo) {
      live.current = session;
      setPending(true);
      post(session, "ja-start", { company: job.company, url: job.url, auto });
    }
  }
  function sampleScan() {
    if (!root.current || !run) return;
    const token = crypto.randomUUID();
    reader.current = makeReader(root.current);
    const scan = reader.current.inspect(token);
    void inspect({ ...run, token, scan, report: undefined }, false);
  }
  function action(kind: string) {
    if (run) {
      fail("");
      if (kind !== "ja-focus") {
        setPending(true);
        pause(false);
        show("Rescanning…");
      }
      post(run.session, kind);
    }
  }
  const selected = rows.filter(
    (p) => p.selected && p.value.trim() && p.value.length <= p.limit,
  );
  async function apply() {
    if (!run || !selected.length || pending || busy) return;
    setPending(true);
    fail("");
    const values = selected.map(({ id, value }) => ({ id, value }));
    if (run.demo) {
      try {
        const report = await reader.current!.fill(run.token, values);
        set({ ...run, report });
        show("");
      } catch {
        fail("Form changed. Scan the sample again.");
      } finally {
        setPending(false);
      }
    } else post(run.session, "ja-write", { token: run.token, values });
  }
  function edit(id: string, change: Partial<Proposal>) {
    propose(rows.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }
  const scan = run?.scan,
    done = run?.report,
    choices = profileChoices(run?.demo ? sample : v);
  return (
    <Modal title="AI browser" close={close} wide>
      <div className="autoHeader" ref={box}>
        <div className="autoIcon">
          <Sparkles />
        </div>
        <div>
          <h3>{run?.demo ? "Research Engineering Intern" : job.title}</h3>
          <p>
            {run?.demo
              ? "Example Labs · Practice only"
              : job.company + " · " + job.location}
          </p>
        </div>
      </div>
      {!run && (
        <>
          <div className="assistSteps">
            <div>
              <Globe />
              <b>Open the role</b>
              <small>
                Supported portals open directly. On other sites, click the
                toolbar helper to grant access.
              </small>
            </div>
            <div>
              <SquarePen />
              <b>Fill each step</b>
              <small>
                AI matches unfamiliar questions to saved facts and picks CV
                examples for drafts.
              </small>
            </div>
            <div>
              <FileCheck2 />
              <b>Review and submit</b>
              <small>
                Check the details and submit yourself. The helper stops at the
                final button.
              </small>
            </div>
          </div>
          {!connected && (
            <div className="setupHelper">
              <h3>
                {old
                  ? "Update your helper to version 3"
                  : "Install the free browser helper"}
              </h3>
              <p>
                {old
                  ? "Replace your old helper folder with the unzipped files. Click Reload on the extension card and refresh JobAssistant."
                  : "Unzip the download. In chrome://extensions or edge://extensions, enable Developer mode, choose Load unpacked, select the extracted folder and refresh this tab."}
              </p>
              <a
                className="btn primary"
                href="/JobAssistant-Helper.zip?v=3"
                download="JobAssistant-Helper.zip"
              >
                <Download />
                Download helper 3.0
              </a>
            </div>
          )}
          {connected && (
            <div className="notice">
              <ShieldCheck />
              Helper connected. Use the toolbar button only on an application
              page you trust.
            </div>
          )}
          {!profileChoices(v).length && !v.master && (
            <p>
              Add approved facts in Files or write your CV to personalize
              answers. The practice form works without a profile.
            </p>
          )}
          <section className="automaticOptions">
            <h3>Automatic filling</h3>
            <p>
              Built-in AI matches questions to saved facts and CV evidence
              without a GPU or account. The helper follows clear Next buttons.
              Complete sign-ins, verification, declarations and missing
              information yourself. The employer may save responses as they are
              typed.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={assist}
                onChange={() => toggleAI(!assist)}
              />
              Use an additional language model for unmatched questions
            </label>
            {assist && (
              <>
                <ModelPicker model={model} change={pick} />
                {model === "cloud" && (
                  <small>
                    For each step, send unmatched question labels, job details
                    and selected CV excerpts to OpenRouter. If unavailable,
                    filling continues with saved facts.
                  </small>
                )}
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={attach}
                onChange={() => toggleAttach(!attach)}
              />
              Attach a résumé to a matching PDF field
            </label>
            {attach && (
              <>
                <small>
                  {chosen
                    ? "Selected PDF · " + chosen.name
                    : v.general
                      ? "Your general CV will be attached unless you choose another PDF."
                      : "Choose your résumé PDF."}
                </small>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  aria-label="Choose résumé PDF"
                  onChange={(e) => choose(e.target.files?.[0])}
                />
              </>
            )}
            <small>
              Destination ·{" "}
              {job.url
                ? new URL(job.url).hostname
                : "Add the employer link first"}
            </small>
          </section>
          <div className="row wrap">
            {connected && job.url && (
              <>
                <button
                  className="primary"
                  disabled={attach && !chosen && !v.general}
                  onClick={() => begin(false, true)}
                >
                  <MonitorCheck />
                  Fill application
                </button>
                <button onClick={() => begin(false)}>
                  Review each answer first
                </button>
              </>
            )}
            <button onClick={() => begin(true)}>
              <BookOpen />
              Try a sample form
            </button>
            <button className="link" onClick={() => open("apply")}>
              Back to application
            </button>
          </div>
          {!job.url && (
            <p>Save an HTTPS posting URL to connect to an employer.</p>
          )}
          <small>
            Automatic mode runs for up to 12 steps or 30 minutes. Keep this tab
            open. You can end the session at any time.
          </small>
        </>
      )}
      {run && (
        <>
          <div className="row between wrap">
            <span className="destination">
              <Globe />
              {run.origin}
            </span>
            <button className="link" onClick={cancel}>
              {run.demo ? "End practice" : "End session"}
            </button>
          </div>
          {run.demo && (
            <div className="notice">
              Practice uses a fictional candidate, Alex Chen. Nothing is saved
              or submitted.
            </div>
          )}
          {run.demo && !scan && (
            <button className="primary" onClick={sampleScan}>
              Scan sample form
            </button>
          )}
          {run.auto && (
            <section className="automaticOptions">
              <b>{paused ? "Your review" : "Automatic filling"}</b>
              {progress.map((t, i) => (
                <small key={i}>{t}</small>
              ))}
              {partial && <small role="alert">{partial}</small>}
              {paused && (
                <button
                  disabled={pending || !!busy}
                  onClick={() => action("ja-rescan")}
                >
                  Resume after my edits
                </button>
              )}
              <small>Only you can submit this application.</small>
            </section>
          )}
          {note && <p role="status">{note}</p>}
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
          {pending && (
            <p role="status">
              <LoaderCircle className="spin" /> Waiting for the browser helper…
            </p>
          )}
          {busy && (
            <div className="notice">
              <LoaderCircle className="spin" />
              {busy}{" "}
              <button
                className="link"
                disabled={busy === "Preparing your CV…"}
                onClick={() => {
                  generation.current++;
                  if (run.auto) pause(true);
                  if (model === "cloud") stopCloud();
                  setBusy("");
                  if (run.auto && run.scan) void automate(run, true);
                  else show("Showing direct profile matches only.");
                }}
              >
                Skip AI suggestions
              </button>
            </div>
          )}
          {!run.demo && !done && (
            <div className="row wrap">
              <button disabled={pending} onClick={() => action("ja-focus")}>
                View employer tab
              </button>
              {run.token && !run.auto && (
                <button
                  disabled={pending || !!busy}
                  onClick={() => action("ja-rescan")}
                >
                  <RefreshCw />
                  Scan this step again
                </button>
              )}
            </div>
          )}
          {scan && !done && !run.auto && (
            <>
              <div className="scanCounts">
                <span>
                  <b>{rows.length}</b> detected
                </span>
                <span>
                  <b>{scan.existing}</b> already filled
                </span>
                <span>
                  <b>{scan.manual}</b> manual
                </span>
              </div>
              {!rows.length && (
                <p>
                  No empty supported fields found. Open the actual form and scan
                  again. Embedded frames and custom widgets may require manual
                  entry.
                </p>
              )}
              {!busy && rows.some((r) => r.kind !== "direct") && (
                <details open={model === "cloud" || run.demo || !!error}>
                  <summary>AI suggestions</summary>
                  <ModelPicker model={model} change={pick} />
                  {model === "cloud" && (
                    <p>
                      Analyze sends unmatched questions, field names, job
                      details and relevant CV excerpts to the cloud. Direct
                      matches stay on this device.
                    </p>
                  )}
                  <button
                    disabled={
                      pending ||
                      (model === "cloud" && (!cloud.linked || !!cloud.retryAt))
                    }
                    onClick={() => {
                      if (
                        !rows.some((r) => r.kind === "edit") ||
                        confirm("Replace your edits with fresh suggestions?")
                      )
                        void inspect(run, true);
                    }}
                  >
                    <Sparkles />
                    {model === "cloud"
                      ? "Analyze with cloud AI"
                      : "Analyze with Qwen"}
                  </button>
                </details>
              )}
              {!!rows.length && (
                <>
                  <h3>Review answers</h3>
                  <small>
                    Direct matches may be preselected. Check names, AI matches
                    and drafts yourself. Leave any uncertain answers unchecked.
                  </small>
                  {rows.map((p) => {
                    const usable =
                      !p.options.length && p.kind !== "direct"
                        ? choices.filter((c) => fitValue(p, c))
                        : [];
                    const change = (value: string) =>
                      edit(p.id, {
                        value,
                        kind: "edit",
                        source: "Your edit",
                        selected: !!value.trim(),
                      });
                    return (
                      <div
                        className={
                          "reviewField " + (p.selected ? "approved" : "")
                        }
                        key={p.id}
                      >
                        <div className="row between wrap">
                          <label className="check">
                            <input
                              type="checkbox"
                              aria-label={"Use " + p.label}
                              disabled={!p.value.trim() || pending || !!busy}
                              checked={p.selected}
                              onChange={() =>
                                edit(p.id, { selected: !p.selected })
                              }
                            />
                            {p.label}
                            {p.required ? " *" : ""}
                          </label>
                          <small>{p.source}</small>
                        </div>
                        {usable.length > 0 && (
                          <div className="row">
                            <select
                              aria-label={
                                "Choose a profile fact for " + p.label
                              }
                              value=""
                              disabled={pending || !!busy}
                              onChange={(e) => {
                                if (e.target.value)
                                  change(usable[Number(e.target.value)].value);
                              }}
                            >
                              <option value="">Use a saved fact…</option>
                              {usable.map((c, i) => (
                                <option key={i} value={i}>
                                  {c.name} · {c.value.slice(0, 58)}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {p.options.length ? (
                          <select
                            aria-label={p.label}
                            value={p.value}
                            disabled={pending || !!busy}
                            onChange={(e) => change(e.target.value)}
                          >
                            <option value="">Choose an answer</option>
                            {p.options.map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        ) : p.type === "textarea" || p.value.length > 90 ? (
                          <textarea
                            aria-label={p.label}
                            rows={4}
                            disabled={pending || !!busy}
                            maxLength={p.limit}
                            value={p.value}
                            placeholder="Write your answer or leave blank"
                            onChange={(e) => change(e.target.value)}
                          />
                        ) : (
                          <input
                            aria-label={p.label}
                            type={p.type}
                            maxLength={p.limit}
                            disabled={pending || !!busy}
                            value={p.value}
                            placeholder="Enter your answer or skip"
                            onChange={(e) => change(e.target.value)}
                          />
                        )}
                      </div>
                    );
                  })}
                  <small>
                    Complete consent, work eligibility, pay, sensitive questions
                    and file uploads on the employer’s site. Existing answers
                    are preserved.
                  </small>
                  <div className="row between wrap">
                    <button
                      className="link"
                      onClick={() =>
                        propose(rows.map((p) => ({ ...p, selected: false })))
                      }
                      disabled={!!busy || pending}
                    >
                      Clear selections
                    </button>
                    <button
                      className="primary"
                      onClick={apply}
                      disabled={!selected.length || pending || !!busy}
                    >
                      <Check />
                      Fill {selected.length} selected{" "}
                      {selected.length === 1 ? "field" : "fields"}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          {done && (
            <>
              <div className="notice" role="status">
                <strong>
                  {done.filled.length} filled · {done.skipped.length} skipped
                </strong>
                {done.skipped.length > 0 && (
                  <p>
                    Check changed or unsupported fields manually.{" "}
                    {rows
                      .filter((p) => done.skipped.includes(p.id))
                      .map((p) => p.label)
                      .join(", ")}
                  </p>
                )}
                <p>
                  {run.demo
                    ? "Review the sample below. No answers were sent."
                    : "Review the employer form. If you continue to another step, scan it again. No submission was made."}
                </p>
              </div>
              {!run.demo && (
                <div className="row wrap">
                  <button onClick={() => action("ja-focus")}>View form</button>
                  <button
                    className="primary"
                    disabled={pending}
                    onClick={() => action("ja-rescan")}
                  >
                    Scan next step
                  </button>
                  <button onClick={() => open("apply")}>
                    Return to application
                  </button>
                </div>
              )}
            </>
          )}
          {run.demo && (
            <div ref={root}>
              <SampleForm />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
