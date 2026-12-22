"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  FileText,
  FolderOpen,
  Target,
  Layers3,
  Settings2,
  ShieldCheck,
  Menu,
  X,
  Plus,
  RefreshCw,
  Bookmark,
  MapPin,
  Search,
  SlidersHorizontal,
  ChevronDown,
  ArrowDownWideNarrow,
  MessageCircle,
  LockKeyhole,
  Inbox,
  Building2,
  ClipboardCheck,
} from "lucide-react";
import {
  blank,
  iso,
  flip,
  dedup,
  fit,
  split,
  norm,
  lifecycle,
  parseJobs,
  matchingSkills,
  value,
  unique,
  pages,
  type Job,
  type Vault,
  type Skill,
  type Application,
  type Fact,
} from "@/lib/core";
import { load, save, protectedByPassword, waitForSave } from "@/lib/vault";
import { Coverage, FeedTools, Stamp, Eligibility } from "./discovery";
import {
  cycle,
  reconcile,
  priorityBoards,
  readRadar,
  isExpired,
  type BoardReport,
} from "@/lib/discovery";
import { endpointFor, readBoard, track2028 } from "@/lib/boards";
import { type Action, relevant } from "@/lib/assistant";
import { asText, loadReference, type Resume } from "@/lib/resume";
import { exportPdf } from "@/lib/cv-layout";
import { currentModel, refreshCloud, subscribeAI } from "@/lib/engine";
import { Assistant } from "./assistant";
import seed from "@/lib/listings.json";
import { Brand, Empty, Modal, Posting, Tags } from "./ui";
import {
  Import,
  Skills,
  Files,
  CV,
  Preferences,
  FactEditor,
  SkillEditor,
} from "./profile";
import { BrowserAssist } from "./browser-assist";
import { Applied, Apply, JobForm, Mail, Extension, Tracking } from "./workflow";

const icons = [
  BriefcaseBusiness,
  ClipboardCheck,
  FileText,
  FolderOpen,
  Layers3,
  Target,
];
const subtitle = [
  "Discover opportunities and manage your job search.",
  "Track progress, review email updates and plan your next step.",
  "Keep a complete general CV and tailor a copy for each role.",
  "Import documents and review the facts in your encrypted profile.",
  "Record what you can do and the evidence behind it.",
  "See what employers mention most and plan what to learn next.",
];
const mainAction = [
  "Add job",
  "Log application",
  "Review updates",
  "Import file",
  "Add skill",
  "Scan jobs",
];
const actionModal = ["add", "log", "refresh", "import", "skill", ""];
const routes = ["jobs", "applied", "cv", "files", "skills", "required"];
const modes = [
  "All types",
  "Internship",
  "Full-time",
  "Contract",
  "Part-time",
  "Job",
];
function locationPage() {
  return Math.max(0, routes.indexOf(window.location.hash.slice(1)));
}
export default function Page() {
  const [v, setV] = useState<Vault>(blank),
    [ready, setReady] = useState(false),
    [locked, setLocked] = useState(false),
    [pwd, setPwd] = useState(""),
    [error, fail] = useState(""),
    [page, setPage] = useState(0),
    [dialog, open] = useState(""),
    [mobile, menu] = useState(false);
  const [selected, select] = useState<Job | null>(null),
    [skill, editSkill] = useState<Skill>(),
    [fact, editFact] = useState<Fact>(),
    [app, editApp] = useState<Application>(),
    [status, changeStatus] = useState("");
  const [feedView, feed] = useState(""),
    [reports, report] = useState<BoardReport[]>([]);
  const [queued, tab] = useState(false),
    [sort, setSort] = useState("Recommended"),
    [filters, showFilters] = useState(false),
    [q, query] = useState(""),
    [type, setType] = useState("All types"),
    [where, place] = useState(""),
    [remote, remoteOnly] = useState(false),
    [count, limit] = useState(15),
    [only, company] = useState("");
  const [busy, setBusy] = useState(false),
    [expanded, expand] = useState(false),
    [cvError, cvFailed] = useState(false),
    [retrySeed, reseed] = useState(0),
    [ai, enable] = useState(false),
    [toast, notify] = useState(""),
    [undo, setUndo] = useState<Job | null>(null),
    [inbox, setInbox] = useState<string[]>([]),
    [linked, link] = useState(false),
    [version, setVersion] = useState(0);
  const state = useRef(v),
    running = useRef(false),
    timer = useRef(0),
    loaded = useRef(false);
  function message(s: string, j?: Job) {
    notify(s);
    setUndo(j || null);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notify(""), 6000);
  }
  function patch(delta: Partial<Vault>) {
    const next = { ...state.current, ...delta };
    state.current = next;
    setV(next);
    save(next).catch((e) =>
      fail(e.message || "Unable to save. Please export your data."),
    );
  }
  const onReference = useEffectEvent((r: Resume) => {
    const current = state.current;
    if (!current.general)
      patch({ general: r, master: current.master || asText(r) });
  });
  const hasGeneral = !!v.general;
  useEffect(() => {
    if (!ready) return;
    const sync = () => enable(!!currentModel());
    sync();
    const unsub = subscribeAI(sync);
    const wake = () => {
      void refreshCloud();
    };
    wake();
    window.addEventListener("focus", wake);
    return () => {
      unsub();
      window.removeEventListener("focus", wake);
    };
  }, [ready]);
  useEffect(() => {
    if (!ready || hasGeneral) return;
    let alive = true;
    loadReference()
      .then((doc) => {
        if (alive) {
          onReference(doc);
          cvFailed(false);
        }
      })
      .catch(() => {
        if (alive) cvFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [ready, hasGeneral, retrySeed]);
  function go(n: number) {
    if (n !== page) expand(false);
    setPage(n);
    menu(false);
    open("");
    if (location.hash !== "#" + routes[n])
      history.pushState(null, "", "#" + routes[n]);
    window.scrollTo({ top: 0 });
    if (n === 1) {
      changeStatus("");
      checkDates();
    }
  }
  function checkDates() {
    const rows = state.current.applied;
    const updated = lifecycle(rows, iso());
    if (
      rows.length !== updated.length ||
      rows.some((a, i) => updated[i] !== a)
    ) {
      const expired = rows
        .filter((a) => !updated.some((b) => b.job.id === a.job.id))
        .map((a) => a.job.id);
      patch({
        applied: updated,
        hidden: [...new Set([...state.current.hidden, ...expired])],
        drafts: Object.fromEntries(
          Object.entries(state.current.drafts).filter(
            ([id]) => !expired.includes(id),
          ),
        ),
      });
    }
  }
  async function init(pass?: string) {
    try {
      const data = await load(pass);
      if (!data) {
        setLocked(true);
        return;
      }
      state.current = data;
      setV(data);
      setReady(true);
      setLocked(false);
      fail("");
      setPage(locationPage());
      checkDates();
    } catch {
      fail(
        pass
          ? "Could not unlock this profile. Check your passphrase."
          : "Could not open local storage. Allow site storage and reload.",
      );
    }
  }
  const onStart = useEffectEvent(() => {
    void init();
  });
  const onCheck = useEffectEvent(() => checkDates());
  const scheduledScan = useEffectEvent(() => void scan(true));
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    onStart();
  }, []);
  useEffect(() => {
    const change = () => {
      setPage(locationPage());
      open("");
      menu(false);
    };
    function receive(e: MessageEvent) {
      if (e.origin !== location.origin || e.source !== window) return;
      if (e.data?.kind === "ja-linked") {
        link(true);
        setVersion(parseInt(e.data.version || "1", 10));
      }
      if (e.data?.kind === "ja-scanned" && ready) scheduledScan();
      if (
        ready &&
        e.data?.kind === "ja-mail" &&
        Array.isArray(e.data.summaries)
      )
        setInbox(
          e.data.summaries
            .filter((x: unknown) => typeof x === "string")
            .slice(0, 80),
        );
      if (e.data?.kind === "ja-filled" && e.data.notice)
        message(String(e.data.notice).slice(0, 220));
    }
    window.addEventListener("hashchange", change);
    window.addEventListener("message", receive);
    window.postMessage({ kind: "ja-ready" }, location.origin);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("message", receive);
    };
  }, [ready]);
  useEffect(() => {
    if (ready && linked)
      window.postMessage(
        { kind: "ja-boards", boards: v.sources },
        location.origin,
      );
  }, [ready, linked, v.sources]);
  useEffect(() => {
    if (!ready) return;
    const run = () => {
      onCheck();
      const a = state.current;
      if (
        a.alerts &&
        (!a.lastScan ||
          (a.discovery !== false && !a.cloudScan && a.unseen === undefined) ||
          Date.now() - Date.parse(a.lastScan) > cycle) &&
        !document.hidden
      )
        scheduledScan();
    };
    const t = window.setTimeout(run, 2000),
      id = window.setInterval(run, 15 * 60000);
    window.addEventListener("focus", run);
    return () => {
      clearTimeout(t);
      clearInterval(id);
      window.removeEventListener("focus", run);
    };
  }, [ready]);
  async function scan(silent = false) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const initial = state.current,
        wide = initial.discovery !== false;
      const sources = [
        ...new Set([...initial.sources, ...(wide ? priorityBoards : [])]),
      ];
      if (!sources.length) {
        message("Select employers or turn on cloud discovery in Settings.");
        return;
      }
      const ok: Record<string, Job[]> = {};
      const directory = wide
        ? readRadar().catch(() => undefined)
        : Promise.resolve(undefined);
      const worker = async () => {
        while (sources.length) {
          const name = sources.shift()!;
          try {
            const res = await fetch(
              "/api/jobs?company=" +
                encodeURIComponent(name) +
                (silent ? "" : "&live=1"),
              {
                cache: "no-store",
                signal: AbortSignal.timeout(
                  priorityBoards.includes(name) ? 65000 : 24000,
                ),
              },
            );
            if (!res.ok) throw Error();
            const data = (await res.json()) as {
              jobs: unknown;
              updated?: string;
              stale?: boolean;
            };
            ok[name] = parseJobs(data.jobs).map((j) => ({
              ...j,
              stale: !!data.stale,
              checked: data.updated || j.checked || new Date().toISOString(),
            }));
          } catch {
            try {
              const r = await fetch(endpointFor(name), {
                credentials: "omit",
                referrerPolicy: "no-referrer",
                signal: AbortSignal.timeout(15000),
              });
              if (r.ok)
                ok[name] = parseJobs(await readBoard(r, name)).map((j) => ({
                  ...j,
                  checked: new Date().toISOString(),
                }));
            } catch {
              /* retain older results with a warning */
            }
          }
        }
      };
      const [radar] = await Promise.all([
        directory,
        worker(),
        worker(),
        worker(),
        worker(),
      ]);
      report(radar?.reports || []);
      const delta = reconcile(state.current, ok, radar);
      patch(delta);
      if (!silent)
        message(
          delta.jobs.length + " listings · See Scan details for source status.",
        );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const due = v.applied.filter(
    (a) =>
      a.follow &&
      a.follow <= iso() &&
      !a.stage.startsWith("Rejected") &&
      !["Withdrawn", "Accepted"].includes(a.stage),
  );
  const removed = new Set([...v.hidden, ...v.applied.map((a) => a.job.id)]);
  // Legacy snapshots are retained only for an explicit save or a draft.
  const pinned = (j: Job) => v.queue.includes(j.id) || !!v.drafts[j.id];
  const stored = dedup([
    ...v.jobs,
    ...seed.filter(pinned).map((j) => ({ ...j, unconfirmed: true })),
  ]).filter((j) => !removed.has(j.id));
  const queue = stored.filter(
    (j) =>
      v.queue.includes(j.id) ||
      (!!v.drafts[j.id] && (j.unconfirmed || isExpired(j))),
  );
  const all = stored.filter(
    (j) => j.source !== "Snapshot" && !j.unconfirmed && !isExpired(j),
  );
  const pool = matchingSkills(v);
  const hasSkills = pool.some((s) => s.level !== "Learning");
  const priority = split(v.companies).map(norm);
  function score(j: Job) {
    const ix = priority.indexOf(norm(j.company));
    const interest = split(v.terms).filter((x) => relevant(j, x)).length * 20;
    const geo = split(v.locations).some((x) =>
      norm(j.location).includes(norm(x)),
    )
      ? 120
      : 0;
    return (
      (ix < 0 ? 0 : (priority.length - ix) * 1000) +
      geo +
      interest +
      fit(j, pool).score +
      (/intern|new grad|graduate|emerging talent|entry.level|student researcher/i.test(
        j.title,
      )
        ? 20
        : 0) +
      (/machine learning|research|applied scien|\bai\b|data scien|inference/i.test(
        j.title,
      )
        ? 9
        : 0) +
      (/india|bengaluru|bangalore|hyderabad/i.test(j.location) && !v.locations
        ? 3
        : 0) -
      (/staff|senior|director|lead |manager|phd/i.test(j.title) ? 25 : 0)
    );
  }
  const filtered = (queued ? queue : all).filter(
    (j) =>
      (queued ||
        !feedView ||
        (feedView === "class" ? track2028(j) : v.unseen?.includes(j.id))) &&
      relevant(j, q) &&
      (type === "All types" || type === j.type) &&
      (!remote || /remote/i.test(j.location + " " + j.mode)) &&
      norm(j.location).includes(norm(where)) &&
      (!only || j.company === only),
  );
  const ordered = filtered
    .map((j, i) => ({ j, i, score: score(j) }))
    .sort((a, b) =>
      sort === "Company"
        ? a.j.company.localeCompare(b.j.company)
        : sort === "Recently listed"
          ? b.j.date.localeCompare(a.j.date)
          : sort === "Skill match"
            ? fit(b.j, pool).score - fit(a.j, pool).score
            : b.score - a.score || a.i - b.i,
    )
    .map((o) => o.j);
  const activeFilters = !!(
    q ||
    where ||
    only ||
    remote ||
    type !== "All types"
  );
  function reset() {
    feed("");
    query("");
    setType("All types");
    place("");
    company("");
    remoteOnly(false);
    showFilters(false);
    limit(15);
  }
  function toggle(j: Job) {
    patch({ queue: flip(v.queue, j.id) });
    message(v.queue.includes(j.id) ? "Removed from queue" : "Added to queue");
  }
  function reject(j: Job) {
    patch({
      hidden: [...v.hidden, j.id],
      queue: v.queue.filter((i) => i !== j.id),
      jobs: v.jobs.filter((i) => i.id !== j.id),
    });
    open("");
    message("Removed " + j.title, j);
  }
  function choose(j: Job, action: string) {
    select(j);
    open(action);
  }
  function popup(k: string) {
    editFact(undefined);
    editSkill(undefined);
    editApp(undefined);
    open(k);
  }
  function correctSkill(s: Skill) {
    editSkill(s);
    open("skill");
  }
  function record(row: Application) {
    patch({
      applied: [row, ...v.applied.filter((a) => a.job.id !== row.job.id)],
      queue: v.queue.filter((id) => id !== row.job.id),
    });
    go(1);
    message("Application saved");
  }
  function saveRole(j: Job, log: boolean) {
    if (all.some((x) => x.url && x.url === j.url && x.id !== j.id) && !log) {
      message("This posting is already in your list.");
      return;
    }
    const old = all.find((x) => x.url && x.url === j.url);
    if (log) {
      editApp(undefined);
      choose(old || j, "record");
      return;
    }
    patch({ jobs: [j, ...v.jobs.filter((a) => a.id !== j.id)] });
    go(0);
    reset();
    tab(false);
    choose(j, "detail");
  }
  function act(a: Action) {
    if (a.page !== undefined) go(a.page);
    const id = a.value || "";
    const j = all.find((x) => x.id === id);
    switch (a.kind) {
      case "view":
        if (a.page === 1) changeStatus(id);
        break;
      case "dialog":
        popup(id);
        break;
      case "filter": {
        const f = a.filter!;
        go(0);
        reset();
        tab(f.queued);
        query(f.words);
        setType(f.mode);
        remoteOnly(f.remote);
        setSort(f.best ? "Skill match" : "Recommended");
        showFilters(f.remote || f.mode !== "All types");
        break;
      }
      case "detail":
      case "browser":
      case "apply":
        if (j) choose(j, a.kind);
        else message("This role is no longer available.");
        break;
      case "record": {
        const row = v.applied.find((a) => a.job.id === id);
        if (row) {
          editApp(row);
          choose(row.job, "record");
        } else message("Application no longer found.");
        break;
      }
      case "skill":
        correctSkill(
          v.skills.find((s) => norm(s.name) === norm(id)) || {
            name: id,
            level: "Learning",
            evidence: "",
          },
        );
        break;
      case "queue":
        if (j) toggle(j);
        else message("This role is no longer available.");
        break;
      case "scan":
        void scan();
        break;
      case "pdf":
        if (v.general)
          void exportPdf(v.general)
            .then(() => message("PDF ready. Check your downloads."))
            .catch(() =>
              message("PDF export failed. Reconnect and retry from CV."),
            );
        else go(2);
        break;
    }
  }
  const saved = protectedByPassword();
  if (!ready)
    return (
      <main className="opening">
        <section className="card stack">
          <img src="/favicon.svg" width="42" height="42" alt="" />
          <h2>{locked ? "Unlock JobAssistant" : "JobAssistant"}</h2>
          {locked ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                void init(pwd);
                setPwd("");
              }}
            >
              <label>
                Profile passphrase
                <input
                  type="password"
                  value={pwd}
                  onChange={(e) => setPwd(e.target.value)}
                  required
                />
              </label>
              <button className="primary">Unlock</button>
            </form>
          ) : error ? (
            <button onClick={() => location.reload()}>Reload</button>
          ) : (
            <p>Opening your workspace…</p>
          )}
          <p role="alert">{error}</p>
        </section>
      </main>
    );
  const complete = [
    value(v, "Full name"),
    value(v, "Email"),
    v.skills.length,
    v.master,
  ].filter(Boolean).length;
  const close = () => open("");
  return (
    <div className="shell">
      <header className="mobile">
        <button
          className="icon"
          onClick={() => menu(true)}
          aria-label="Open navigation"
        >
          <Menu />
        </button>
        <strong>JobAssistant</strong>
        <button
          className="icon"
          onClick={() => {
            expand(true);
            document.getElementById("coachInput")?.focus();
            window.scrollTo({ top: 0 });
          }}
          aria-label="Assistant"
        >
          <MessageCircle />
        </button>
      </header>
      {mobile && <div className="scrim" onClick={() => menu(false)} />}
      <aside className={mobile ? "show" : ""}>
        <div className="logo">
          <img src="/favicon.svg" width="36" height="36" alt="" />
          JobAssistant
          <button
            className="icon mobile"
            aria-label="Close navigation"
            onClick={() => menu(false)}
          >
            <X />
          </button>
        </div>
        <nav>
          {icons.map((Icon, i) => (
            <div key={i}>
              {(i === 0 || i === 3) && (
                <div className="navLabel">{i ? "Profile" : "Workspace"}</div>
              )}
              <button
                className={page === i ? "active" : ""}
                aria-current={page === i ? "page" : undefined}
                onClick={() => go(i)}
              >
                <Icon />
                {pages[i]}
                {i === 1 && v.applied.length > 0 && (
                  <small>{v.applied.length}</small>
                )}
              </button>
            </div>
          ))}
        </nav>
        <div className="sideEnd">
          {complete < 4 && (
            <div className="progressBox">
              <div className="row between">
                <strong>Profile setup</strong>
                <b>{complete * 25}%</b>
              </div>
              <progress value={complete} max="4" />
              <p>
                {!v.facts.length
                  ? "Import your CV to get personalized matches."
                  : "Add your name, email, skills and CV for better matches."}
              </p>
              <button
                onClick={() => {
                  menu(false);
                  if (complete === 3 && v.master === "") {
                    go(2);
                    open("refresh");
                  } else if (!v.skills.length && v.facts.length) go(4);
                  else if (v.facts.length) go(3);
                  else open("import");
                }}
              >
                {!v.facts.length ? "Import CV" : "Continue setup"}
              </button>
            </div>
          )}
          <button
            className="sideBtn"
            onClick={() => {
              menu(false);
              open("settings");
            }}
          >
            <Settings2 />
            Settings
          </button>
          <div className="private">
            <span>
              <ShieldCheck />
            </span>
            <div>
              <strong>
                {value(v, "Full name").split("\n")[0] || "Private workspace"}
              </strong>
              <small>Encrypted on device</small>
            </div>
            {saved && (
              <button
                className="icon"
                aria-label="Lock profile"
                onClick={async () => {
                  await waitForSave();
                  window.postMessage({ kind: "ja-forget" }, location.origin);
                  location.reload();
                }}
              >
                <LockKeyhole />
              </button>
            )}
          </div>
        </div>
      </aside>
      <main className="workspace">
        <div className="inner">
          {error && (
            <div className="notice warn" role="alert">
              {error}
              <button onClick={() => open("settings")}>Backup options</button>
            </div>
          )}
          <div className="pageHead">
            <div>
              <h1>{pages[page]}</h1>
              <p>{subtitle[page]}</p>
            </div>
            <div className="row actions">
              {!page && (
                <button onClick={() => popup("add")}>
                  <Plus />
                  Add job
                </button>
              )}
              {page === 1 && (
                <button onClick={() => open("mail")}>
                  <Inbox />
                  Check email
                </button>
              )}
              {page === 2 && (
                <button onClick={() => open("import")}>
                  <Plus />
                  Import CV
                </button>
              )}
              <button
                className="primary"
                disabled={(page === 0 || page === 5) && busy}
                onClick={() =>
                  page === 0 || page === 5 ? scan() : popup(actionModal[page])
                }
              >
                {page === 0 || page === 5 || page === 2 ? (
                  <RefreshCw className={busy && page !== 2 ? "spin" : ""} />
                ) : (
                  <Plus />
                )}
                {page === 0 || page === 5
                  ? busy
                    ? "Scanning…"
                    : "Scan jobs"
                  : mainAction[page]}
              </button>
            </div>
          </div>
          {page === 0 && (due.length > 0 || inbox.length > 0) && (
            <div className="notice reminders">
              {due.length > 0 && (
                <button
                  onClick={() => {
                    go(1);
                    changeStatus("Follow-ups");
                  }}
                >
                  Follow-ups due ({due.length})
                </button>
              )}
              {inbox.length > 0 && (
                <button onClick={() => open("mail")}>
                  Review email suggestions ({inbox.length})
                </button>
              )}
            </div>
          )}
          <Assistant
            key="assistant"
            context={{ v, page, all, ordered, queue, due }}
            act={act}
            expanded={expanded}
            expand={expand}
            enable={enable}
            save={(q, a) =>
              patch({ chat: [...state.current.chat, { q, a }].slice(-40) })
            }
            clear={() => patch({ chat: [] })}
          />
          {page === 0 && (
            <>
              <FeedTools
                v={v}
                jobs={all}
                view={feedView}
                busy={busy}
                scan={() => open("scan")}
                change={(x) => {
                  reset();
                  tab(false);
                  feed(x);
                  limit(15);
                }}
                clear={() => {
                  patch({ unseen: [] });
                  feed("");
                }}
              />
              <div className="tools">
                <div className="tabs">
                  {["All jobs", "Queued"].map((t, i) => (
                    <button
                      key={i}
                      className={queued === !!i ? "selected" : ""}
                      onClick={() => {
                        tab(!!i);
                        feed("");
                        limit(15);
                      }}
                    >
                      {i === 1 && <Bookmark />}
                      {t}
                      <span>{(i ? queue : all).length}</span>
                    </button>
                  ))}
                </div>
                <div className="row filters">
                  <button
                    className={filters || activeFilters ? "picked" : ""}
                    onClick={() => showFilters(!filters)}
                  >
                    <SlidersHorizontal />
                    Filters{activeFilters ? " •" : ""}
                  </button>
                  <label className="sort">
                    <ArrowDownWideNarrow />
                    <select
                      aria-label="Sort jobs"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      {[
                        "Recommended",
                        "Skill match",
                        "Recently listed",
                        "Company",
                      ].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <ChevronDown />
                  </label>
                </div>
              </div>
              {(filters || activeFilters) && (
                <div className="filtersOpen card">
                  <label className="search">
                    <Search />
                    <input
                      placeholder="Title or skill"
                      aria-label="Search jobs"
                      value={q}
                      onChange={(e) => query(e.target.value)}
                    />
                  </label>
                  <input
                    value={where}
                    onChange={(e) => place(e.target.value)}
                    placeholder="Location"
                    aria-label="Filter location"
                  />
                  <select
                    aria-label="Company"
                    value={only}
                    onChange={(e) => company(e.target.value)}
                  >
                    <option value="">All companies</option>
                    {unique(all.map((j) => j.company))
                      .sort()
                      .map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                  </select>
                  <select
                    aria-label="Job type"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                  >
                    {modes.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={remote}
                      onChange={(e) => remoteOnly(e.target.checked)}
                    />
                    Remote
                  </label>
                  <button className="link" onClick={reset}>
                    Clear
                  </button>
                </div>
              )}
              {sort === "Skill match" && !hasSkills && (
                <div className="notice">
                  Add verified skills before ranking by match.{" "}
                  <button onClick={() => go(4)}>Available skills</button>
                </div>
              )}
              <div className="jobList">
                {!ordered.length && (
                  <Empty
                    title={
                      activeFilters
                        ? "No matching jobs"
                        : queued
                          ? "Your queue is empty"
                          : "No jobs to show"
                    }
                  >
                    <p>
                      {activeFilters
                        ? "Try a different search or clear your filters."
                        : queued
                          ? "Use the bookmark on a job to save it here."
                          : "Try a new scan or add a job manually."}
                    </p>
                    <button
                      onClick={() => {
                        reset();
                        tab(false);
                      }}
                    >
                      {activeFilters ? "Clear filters" : "View all jobs"}
                    </button>
                  </Empty>
                )}
                {ordered.slice(0, count).map((j) => {
                  const f = fit(j, pool),
                    saved = v.queue.includes(j.id);
                  return (
                    <article className="job card" key={j.id}>
                      <Brand name={j.company} />
                      <div className="jobDetails">
                        <button
                          className="title"
                          onClick={() => choose(j, "detail")}
                        >
                          {j.title}
                        </button>
                        <div className="meta">
                          <span>
                            <Building2 />
                            {j.company}
                          </span>
                          <i />
                          <span>
                            <MapPin />
                            {j.location}
                          </span>
                        </div>
                        <Tags job={j} hit={f.hit} />
                        <Stamp job={j} />
                      </div>
                      <div className="jobTools">
                        <div className="row">
                          {hasSkills && j.skills.length > 0 && (
                            <button
                              className="matchScore"
                              title="Share of skills listed in your CV or profile"
                              onClick={() => choose(j, "detail")}
                            >
                              {f.score}% match
                            </button>
                          )}
                          <button
                            className={"icon " + (saved ? "bookmarked" : "")}
                            onClick={() => toggle(j)}
                            aria-label={
                              (saved ? "Unqueue " : "Queue ") + j.title
                            }
                            title={saved ? "Remove from queue" : "Queue"}
                          >
                            <Bookmark fill={saved ? "currentColor" : "none"} />
                          </button>
                          <button
                            className="icon reject"
                            onClick={() => reject(j)}
                            title="Reject"
                            aria-label={"Reject " + j.title}
                          >
                            <X />
                          </button>
                        </div>
                        <button
                          className="apply"
                          onClick={() => choose(j, "apply")}
                        >
                          Apply
                        </button>
                      </div>
                    </article>
                  );
                })}
                {count < ordered.length && (
                  <button onClick={() => limit(count + 20)}>
                    Show more jobs ({ordered.length - count})
                  </button>
                )}
              </div>
              <footer>
                {v.scanInfo.startsWith("0 of") && (
                  <span>Live boards unavailable. Showing saved roles.</span>
                )}
                <button className="link" onClick={() => open("scan")}>
                  Scan details
                </button>
                <span>
                  Check the employer posting for any changes before applying.
                </span>
              </footer>
            </>
          )}
          {page === 1 && (
            <Applied
              v={v}
              patch={patch}
              status={status}
              setStatus={changeStatus}
              edit={(a) => {
                editApp(a);
                choose(a.job, "record");
              }}
              open={open}
            />
          )}
          {page === 2 && (
            <CV
              v={v}
              patch={patch}
              open={open}
              dialog={dialog}
              loadError={cvError}
              retry={() => {
                cvFailed(false);
                reseed((x) => x + 1);
              }}
            />
          )}
          {page === 3 && (
            <Files
              v={v}
              edit={(f) => {
                editFact(f);
                open("fact");
              }}
              open={popup}
            />
          )}
          {(page === 4 || page === 5) && (
            <Skills
              v={v}
              patch={patch}
              jobs={queue.length ? queue : all}
              required={page === 5}
              edit={correctSkill}
              open={popup}
              queued={!!queue.length}
              go={go}
            />
          )}
        </div>
      </main>
      {dialog === "scan" && (
        <Modal title="Job scan" close={close}>
          <p>{v.scanInfo || "Ready to scan selected boards."}</p>
          {v.lastScan && (
            <small>
              Last attempt · {new Date(v.lastScan).toLocaleString()}
            </small>
          )}
          {v.cloudScan && (
            <small>
              Last successful directory update ·{" "}
              {new Date(v.cloudScan).toLocaleString()}
            </small>
          )}
          <p>
            Selected boards contribute up to 75 priority listings each. Cloud
            discovery adds up to four highlights per additional board, plus
            Microsoft, Google, Amazon, Jobicy and Arbeitnow. Failed sources keep
            earlier results for up to 48 hours. Dates may reflect an update.
          </p>
          <Coverage rows={reports} />
          <div className="row">
            <button onClick={() => open("settings")}>Choose employers</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                close();
                void scan();
              }}
            >
              Scan now
            </button>
          </div>
        </Modal>
      )}
      {dialog === "detail" && selected && (
        <Modal title="Job details" close={close} wide>
          <div className="row">
            <Brand name={selected.company} />
            <div>
              <h2>{selected.title}</h2>
              <p>
                {selected.company} · {selected.location}
              </p>
            </div>
          </div>
          <Tags job={selected} />
          <Stamp job={selected} />
          <Eligibility v={v} job={selected} open={open} />
          <small>
            {selected.source === "Snapshot"
              ? "December 2026 snapshot · Check availability"
              : selected.source + (selected.date ? " · " + selected.date : "")}
            {selected.deadline ? " · Deadline " + selected.deadline : ""}
          </small>
          <div className="notice">
            {hasSkills ? (
              <>
                <strong>
                  Skill overlap · {fit(selected, pool).hit.length} of{" "}
                  {selected.skills.length}
                </strong>
                <p>
                  To verify or learn:{" "}
                  {fit(selected, pool).missing.join(", ") ||
                    "No more listed skills"}
                </p>
              </>
            ) : (
              <>Confirm skills in your profile to see your match.</>
            )}
            <p>
              Skills include inferred keywords. Check degree, location, work
              authorization and sponsorship directly with the employer.
            </p>
          </div>
          <p className="pre">
            {selected.description ||
              "Open the employer posting for the full description."}
          </p>
          <div className="row wrap">
            <Posting job={selected} />
            <button onClick={() => toggle(selected)}>
              {v.queue.includes(selected.id) ? "Unqueue" : "Queue"}
            </button>
            {selected.source === "Manual" && (
              <button onClick={() => open("editjob")}>Edit</button>
            )}
            <button className="primary" onClick={() => open("apply")}>
              Apply
            </button>
          </div>
        </Modal>
      )}
      {dialog === "settings" && (
        <Preferences
          v={v}
          patch={patch}
          ai={ai}
          enable={enable}
          open={open}
          close={close}
          linked={version >= 3}
        />
      )}
      {dialog === "import" && (
        <Import
          v={v}
          patch={patch}
          enable={enable}
          ai={ai}
          close={close}
          message={message}
        />
      )}
      {dialog === "skill" && (
        <SkillEditor v={v} patch={patch} skill={skill} close={close} />
      )}
      {dialog === "fact" && (
        <FactEditor v={v} patch={patch} fact={fact} close={close} />
      )}
      {["log", "add", "editjob"].includes(dialog) && (
        <JobForm
          job={dialog === "editjob" ? selected : null}
          close={close}
          save={saveRole}
          log={dialog === "log"}
        />
      )}
      {dialog === "browser" && selected && (
        <BrowserAssist
          job={selected}
          v={v}
          connected={version >= 3}
          old={linked && version < 3}
          close={close}
          open={open}
          enable={enable}
        />
      )}
      {dialog === "apply" && selected && (
        <Apply
          job={selected}
          v={v}
          patch={patch}
          ai={ai}
          linked={version >= 3}
          open={(k) => {
            if (k === "record") editApp(undefined);
            open(k);
          }}
          close={close}
        />
      )}
      {dialog === "record" && selected && (
        <Tracking
          job={selected}
          row={app}
          v={v}
          record={record}
          close={close}
        />
      )}
      {dialog === "mail" && (
        <Mail
          v={v}
          patch={patch}
          inbox={inbox}
          linked={linked}
          close={close}
          open={open}
        />
      )}
      {dialog === "helper" && <Extension linked={version >= 3} close={close} />}
      {toast && (
        <div className="toast" role="status">
          <span>{toast}</span>
          {undo && (
            <button
              onClick={() => {
                patch({
                  hidden: v.hidden.filter((id) => id !== undo.id),
                  jobs: dedup([undo, ...v.jobs]),
                });
                notify("");
              }}
            >
              Undo
            </button>
          )}
          <button
            className="icon"
            onClick={() => notify("")}
            aria-label="Dismiss"
          >
            <X />
          </button>
        </div>
      )}
    </div>
  );
}
