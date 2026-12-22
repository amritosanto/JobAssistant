import { Eligibility, Stamp } from "./discovery";
import { useState } from "react";
import {
  Download,
  Printer,
  MonitorCheck,
  CalendarClock,
  ShieldCheck,
  ExternalLink,
} from "lucide-react";
import {
  matchingSkills,
  fit,
  extractSkills,
  iso,
  uid,
  value,
  split,
  unique,
  tailor,
  urlOK,
  stages,
  inferStatus,
  fields,
  type Vault,
  type Job,
  type Application,
} from "@/lib/core";
import { isSensitive } from "@/lib/extraction";
import { evidence } from "@/lib/form-plan";
import { redact } from "@/lib/cloud-text";
import { CloudAllowance, useCloud } from "./cloud";
import { generate, currentModel } from "@/lib/engine";
import { download } from "@/lib/vault";
import { Modal, Brand, Posting, Empty, Copy, PrintCV } from "./ui";
import type { Props } from "./profile";
type Close = { close: () => void };
type Open = { open: (k: string) => void };
export function JobForm({
  job,
  save,
  close,
  log,
}: Close & {
  job: Job | null;
  log: boolean;
  save: (j: Job, b: boolean) => void;
}) {
  const [details, set] = useState(job?.description || ""),
    [error, fail] = useState("");
  function field(
    label: string,
    key: keyof Job,
    required = false,
    type = "text",
    hint = "",
  ) {
    return (
      <label>
        {label}
        <input
          name={key}
          type={type}
          required={required}
          maxLength={600}
          placeholder={hint}
          defaultValue={String(job?.[key] || "")}
        />
      </label>
    );
  }
  return (
    <Modal
      title={log ? "Log an application" : job ? "Edit job" : "Add a job"}
      close={close}
      wide
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const get = (k: string) => String(form.get(k) || "").trim();
          if (get("url") && !urlOK(get("url"))) {
            fail("Use an HTTPS posting link.");
            return;
          }
          if (!get("title") || !get("company")) {
            fail("Enter a role and an employer.");
            return;
          }
          save(
            {
              title: get("title"),
              company: get("company"),
              id: job?.id || uid(),
              location: get("location") || "Unspecified",
              url: get("url"),
              source: "Manual",
              type: get("type"),
              mode: get("mode"),
              skills: unique([
                ...split(get("skills")),
                ...extractSkills(details),
              ]),
              description: details,
              date: job?.date || iso(),
              start: get("start"),
              deadline: get("deadline"),
            },
            log,
          );
        }}
      >
        <div className="twoCol">
          {field("Job title", "title", true)}
          {field("Company", "company", true)}
          {field("Location", "location")}
          <label>
            Type
            <select name="type" defaultValue={job?.type || "Full-time"}>
              {["Full-time", "Internship", "Part-time", "Contract", "Job"].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
          </label>
          {field(
            "Work arrangement",
            "mode",
            false,
            "text",
            "Hybrid, remote or on-site",
          )}
          {field("Posting URL", "url", false, "url", "https://…")}
          {field("Deadline", "deadline", false, "date")}
          {field("Start date", "start", false, "date")}
        </div>
        <label>
          Job description
          <textarea
            rows={5}
            maxLength={20000}
            value={details}
            onChange={(e) => set(e.target.value)}
            placeholder="Paste the listing to detect skill requirements."
          />
        </label>
        {details && (
          <small>
            Detected skills ·{" "}
            {extractSkills(details).join(", ") || "Add skills manually below"}
          </small>
        )}
        {field("Additional skills", "skills", false, "text", "Comma-separated")}
        {error && <p className="danger">{error}</p>}
        <button className="primary">
          {log ? "Continue to tracking" : "Save job"}
        </button>
      </form>
    </Modal>
  );
}
export function Apply({
  job: j,
  v,
  patch,
  close,
  open,
  linked,
  ai,
}: Props & Close & Open & { job: Job; linked: boolean; ai: boolean }) {
  const cloudStatus = useCloud();
  const cloud = currentModel() === "cloud";
  const [draftError, fail] = useState("");
  const [extra, answerField] = useState<Record<string, string>>({});
  const [step, set] = useState(0),
    [question, ask] = useState(""),
    [answer, reply] = useState(""),
    [working, wait] = useState(false),
    [reviewed, check] = useState(false);
  const draft = v.drafts[j.id] ?? tailor(v, j);
  const match = fit(j, matchingSkills(v));
  const missing = [
    "Full name",
    "Email",
    "Phone",
    "Location",
    "Education",
    "Work authorization",
  ].filter((k) => !value(v, k));
  const saveDraft = (text: string) =>
    patch({ drafts: { ...v.drafts, [j.id]: text } });
  async function suggest() {
    fail("");
    wait(true);
    try {
      reply(
        await generate(
          "Draft a short answer for the candidate to review: " +
            (cloud ? redact(question) : question),
          "Job: " +
            j.company +
            " " +
            j.title +
            " " +
            j.skills.join(", ") +
            "\nApproved CV: " +
            (cloud
              ? redact(
                  evidence(v, draft)
                    .filter((t) => !isSensitive(t))
                    .slice(0, 10)
                    .join("\n"),
                )
              : draft),
        ),
      );
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Could not prepare an answer. Retry or edit manually.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="Prepare application" close={close} wide>
      <div className="row">
        <Brand name={j.company} />
        <div>
          <h3>{j.title}</h3>
          <p>
            {j.company} · {j.location}
          </p>
        </div>
      </div>
      <div className="segments">
        {["Review fit", "Tailor CV", "Apply"].map((s, i) => (
          <button
            key={s}
            onClick={() => set(i)}
            className={step === i ? "picked" : ""}
          >
            {s}
          </button>
        ))}
      </div>
      {step !== 1 && (
        <div className="browserOffer">
          <div>
            <h3>
              <MonitorCheck />
              AI browser
            </h3>
            <p>
              Fill supported steps with your saved details, attach your CV and
              stop for your final review.
            </p>
          </div>
          <button className="primary" onClick={() => open("browser")}>
            {linked ? "Open AI browser" : "Set up AI browser"}
          </button>
        </div>
      )}
      {step === 0 && (
        <>
          <Stamp job={j} />
          <Eligibility job={j} v={v} open={open} />
          <div className="notice">
            <strong>
              {match.hit.length} of {j.skills.length} skills on your profile or
              CV
            </strong>
            <p>{match.hit.join(", ") || "No overlap found yet."}</p>
            <p>
              To check: {match.missing.join(", ") || "No other listed skills"}
            </p>
          </div>
          <details>
            <summary>Read the job description</summary>
            <p className="pre">
              {j.description ||
                "Check the employer’s description before applying."}
            </p>
          </details>
          <details open={!!missing.length}>
            <summary>Profile review · {missing.length} fields to check</summary>
            <p>
              Check location, dates, sponsorship and eligibility yourself.
              Missing fields are left blank.
            </p>
            {missing.length > 0 && (
              <div className="stack">
                <p>
                  Would you like to add these details to your master profile?
                </p>
                <div className="twoCol">
                  {missing.map((key) => (
                    <label key={key}>
                      {key}
                      <input
                        value={extra[key] || ""}
                        maxLength={450}
                        onChange={(e) =>
                          answerField({ ...extra, [key]: e.target.value })
                        }
                      />
                    </label>
                  ))}
                </div>
                <button
                  disabled={!missing.some((k) => extra[k]?.trim())}
                  onClick={() => {
                    patch({
                      facts: [
                        ...v.facts,
                        ...missing
                          .filter((k) => extra[k]?.trim())
                          .map((label) => ({
                            id: uid(),
                            label,
                            value: extra[label].trim(),
                            source: "Application review",
                          })),
                      ],
                    });
                    answerField({});
                  }}
                >
                  Approve and save these fields
                </button>
              </div>
            )}
            <button onClick={() => open("import")}>
              Import profile details
            </button>
          </details>
          <div className="row wrap">
            <Posting job={j} />
            <button
              className="primary"
              onClick={() => {
                if (draft) saveDraft(draft);
                set(1);
              }}
            >
              Review tailored CV
            </button>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <p>
            Matched skills and relevant bullet points are prioritized in a
            separate copy. Verify every claim before sharing.
          </p>
          <textarea
            aria-label="Tailored CV"
            rows={13}
            maxLength={75000}
            value={draft}
            onChange={(e) => saveDraft(e.target.value)}
            placeholder="Add your CV text here or import a document in Files and refresh your master CV."
          />
          <div className="row wrap">
            <button
              onClick={() => {
                if (confirm("Rebuild this draft from your latest master CV?"))
                  saveDraft(tailor(v, j));
              }}
            >
              Rebuild
            </button>
            <button
              disabled={!draft}
              onClick={() => download(draft, j.company + "-CV.txt")}
            >
              <Download />
              Text
            </button>
            <button disabled={!draft} onClick={() => window.print()}>
              <Printer />
              Print / PDF
            </button>
            <button
              className="primary"
              onClick={() => {
                if (draft) saveDraft(draft);
                open("browser");
              }}
            >
              AI browser
            </button>
            <button onClick={() => set(2)}>Review form</button>
          </div>
          <div className="printOnly">
            <PrintCV text={draft} />
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <p>
            Use the AI browser above or open the posting yourself. Check the
            answers, CV and other attachments before submitting on the
            employer’s site.
          </p>
          <Posting job={j} />
          <details>
            <summary>Copy approved contact fields manually</summary>
            {fields
              .slice(0, 7)
              .filter((k) => value(v, k))
              .map((k) => (
                <div className="item" key={k}>
                  <div>
                    <small>{k}</small>
                    <p>{value(v, k).split("\n")[0]}</p>
                  </div>
                  <Copy text={value(v, k).split("\n")[0]} />
                </div>
              ))}
            {!v.facts.length && (
              <p>Import contact facts in Files to enable filling.</p>
            )}
          </details>
          <label>
            Employer question
            <textarea
              rows={2}
              value={question}
              onChange={(e) => ask(e.target.value)}
              placeholder="Paste a question you need to answer."
            />
          </label>
          {draftError && <small role="alert">{draftError}</small>}
          {cloud && (cloudStatus.retryAt > 0 || cloudStatus.alternate) && (
            <CloudAllowance />
          )}
          {ai && cloud && (
            <small>
              Send this question, role, skills and selected CV excerpts to
              OpenRouter.
            </small>
          )}
          {ai ? (
            <button
              disabled={
                !question || working || (cloud && !!cloudStatus.retryAt)
              }
              onClick={suggest}
            >
              {working
                ? "Drafting…"
                : cloud
                  ? "Draft with cloud AI"
                  : "Suggest answer from CV"}
            </button>
          ) : (
            <small>
              Enable AI in Settings for a suggested answer, or draft one below.
            </small>
          )}
          <label>
            Your answer
            <textarea
              rows={4}
              value={answer}
              onChange={(e) => reply(e.target.value)}
            />
          </label>
          <Copy text={answer} label="Copy answer" />
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={() => check(!reviewed)}
            />
            I reviewed and submitted this application on the employer’s site.
          </label>
          <button
            disabled={!reviewed}
            className="primary"
            onClick={() => {
              if (draft) saveDraft(draft);
              open("record");
            }}
          >
            Log submitted application
          </button>
        </>
      )}
    </Modal>
  );
}
export function Tracking({
  job,
  row,
  v,
  record,
  close,
}: Close & {
  job: Job;
  row?: Application;
  v: Vault;
  record: (a: Application) => void;
}) {
  const [stage, set] = useState(row?.stage || "Pending");
  return (
    <Modal
      title={row ? "Update application" : "Record submission"}
      close={close}
    >
      <h3>
        {job.company} · {job.title}
      </h3>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const get = (s: string) => String(f.get(s) || "");
          record({
            job,
            stage,
            submitted: get("submitted"),
            changed: stage !== row?.stage ? iso() : row.changed,
            start: get("start"),
            follow: get("follow"),
            notes: get("notes"),
            history: [
              ...(row?.history || []),
              iso() +
                " • " +
                stage +
                (stage === row?.stage ? " (details updated)" : ""),
            ],
            cv: row?.cv ?? v.drafts[job.id] ?? v.master,
          });
        }}
      >
        <label>
          Status
          <select value={stage} onChange={(e) => set(e.target.value)}>
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <div className="twoCol">
          <label>
            Applied on
            <input
              name="submitted"
              type="date"
              required
              max={iso()}
              defaultValue={row?.submitted || iso()}
            />
          </label>
          <label>
            Start date
            <input
              name="start"
              type="date"
              defaultValue={row?.start || job.start}
            />
          </label>
          <label>
            Follow up on
            <input name="follow" type="date" defaultValue={row?.follow} />
          </label>
        </div>
        <label>
          Contact and notes
          <textarea
            name="notes"
            maxLength={9000}
            rows={4}
            defaultValue={row?.notes}
          />
        </label>
        <small>
          A pending application becomes an inferred rejection on its start date.
          Rejections are removed from Applied after seven days. Correct an
          inference here before then.
        </small>
        {row && (
          <details>
            <summary>History and saved CV</summary>
            {row.history.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
            {row.cv && (
              <button
                type="button"
                onClick={() =>
                  download(row.cv, job.company + "-submitted-CV.txt")
                }
              >
                Download saved CV
              </button>
            )}
          </details>
        )}
        <div className="row wrap">
          <button className="primary">
            {row ? "Save update" : "Save application"}
          </button>
          <Posting job={job} />
        </div>
      </form>
    </Modal>
  );
}
export function Applied({
  v,
  patch,
  status,
  setStatus,
  edit,
  open,
}: Props &
  Open & {
    status: string;
    setStatus: (s: string) => void;
    edit: (a: Application) => void;
  }) {
  const visible = v.applied.filter(
    (a) =>
      !status ||
      (status === "Follow-ups"
        ? a.follow && a.follow <= iso()
        : a.stage === status),
  );
  return (
    <>
      <div className="sectionTitle">
        <h2>
          Applications <small>{visible.length}</small>
        </h2>
        <select
          aria-label="Application status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {[...stages, "Follow-ups"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {!visible.length && (
        <Empty
          title={status ? "Nothing in this view" : "No applications logged yet"}
        >
          <p>
            Track submissions, follow-ups, interview invitations and offers
            here.
          </p>
          <button onClick={() => open("log")}>Log application</button>
        </Empty>
      )}
      <div className="jobList">
        {visible.map((a) => (
          <div className="card application" key={a.job.id}>
            <Brand name={a.job.company} />
            <div className="grow">
              <h3>{a.job.title}</h3>
              <p>
                {a.job.company} · Applied {a.submitted}
              </p>
              <span className="pill">{a.stage}</span>
              {a.follow && (
                <p>
                  <CalendarClock />
                  Follow up {a.follow}
                  {a.follow <= iso() ? " · Due" : ""}
                </p>
              )}
              {a.stage.startsWith("Rejected") && (
                <small>Removed seven days after {a.changed}</small>
              )}
            </div>
            <div className="stack">
              <button onClick={() => edit(a)}>Update</button>
              <button
                className="link danger"
                onClick={() => {
                  if (confirm("Delete this application from your tracker?"))
                    patch({ applied: v.applied.filter((b) => b !== a) });
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="footnote">
        Pending roles are marked “Rejected (inferred)” on the start date.
        Rejections leave this list after seven days. Check email for updates
        before then.
      </p>
    </>
  );
}
export function Mail({
  v,
  patch,
  inbox,
  linked,
  close,
  open,
}: Props & Close & Open & { inbox: string[]; linked: boolean }) {
  const [text, set] = useState(""),
    [id, choose] = useState(""),
    [stage, status] = useState(""),
    [seen, show] = useState(false);
  function inspect(t: string) {
    set(t);
    const matches = v.applied.filter((a) =>
      t.toLowerCase().includes(a.job.company.toLowerCase()),
    );
    choose(matches.length === 1 ? matches[0].job.id : "");
    status(inferStatus(t));
  }
  return (
    <Modal title="Review email updates" close={close}>
      <p>
        Paste an email or load a text or EML file. Only the status you confirm
        is saved. You can also use the optional helper with a visible Gmail
        inbox.
      </p>
      <div className="row wrap">
        <a
          className="btn"
          target="_blank"
          rel="noreferrer"
          href="https://mail.google.com/mail/u/0/#search/newer_than%3A30d+%7Binterview+application+offer+assessment%7D"
        >
          <ExternalLink />
          Open Gmail
        </a>
        {linked ? (
          <button
            onClick={() => {
              window.postMessage({ kind: "ja-email-check" }, location.origin);
              show(true);
            }}
          >
            Check visible messages
          </button>
        ) : (
          <button onClick={() => open("helper")}>Set up helper</button>
        )}
      </div>
      {seen && !inbox.length && (
        <small>
          No matches received yet. Check that Gmail is open and the helper has
          email access enabled.
        </small>
      )}
      {inbox.map((s, i) => (
        <button key={i} onClick={() => inspect(s)}>
          {s}
        </button>
      ))}
      <input
        type="file"
        aria-label="Read email"
        accept=".eml,.txt"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file)
            inspect(
              (await file.slice(0, 150000).text())
                .replace(/=\r?\n/g, "")
                .replace(/<[^>]*>/g, " "),
            );
        }}
      />
      <label>
        Email text
        <textarea
          rows={5}
          value={text}
          onChange={(e) => inspect(e.target.value)}
        />
      </label>
      <label>
        Application
        <select value={id} onChange={(e) => choose(e.target.value)}>
          <option value="">Choose an application</option>
          {v.applied.map((a) => (
            <option key={a.job.id} value={a.job.id}>
              {a.job.company} · {a.job.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Suggested status
        <select value={stage} onChange={(e) => status(e.target.value)}>
          <option value="">No clear signal</option>
          {stages.slice(0, -1).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <button
        className="primary"
        disabled={!id || !stage || !text.trim()}
        onClick={() => {
          patch({
            applied: v.applied.map((a) =>
              a.job.id === id
                ? {
                    ...a,
                    stage,
                    changed: stage === a.stage ? a.changed : iso(),
                    history: [
                      ...a.history,
                      iso() + " • Email reviewed · " + stage,
                    ],
                  }
                : a,
            ),
          });
          close();
        }}
      >
        Confirm update
      </button>
    </Modal>
  );
}
export function Extension({ linked, close }: Close & { linked: boolean }) {
  return (
    <Modal title="Browser helper" close={close}>
      <div className="notice">
        <ShieldCheck />
        {linked
          ? "Connected to this browser."
          : "Optional desktop extension for Chrome and Edge."}
      </div>
      <p>
        Use the AI browser to fill application steps and attach your CV. You can
        also review each answer first or opt in to Gmail checks. The helper
        never submits a form, sends email or reads passwords.
      </p>
      <a
        className="btn primary"
        href="/JobAssistant-Helper.zip?v=3"
        download="JobAssistant-Helper.zip"
      >
        <Download />
        Download helper 3.0
      </a>
      <ol>
        <li>
          Unzip the folder. Open chrome://extensions or edge://extensions.
        </li>
        <li>
          Enable Developer mode, choose Load unpacked and select the extracted
          folder. If you already installed an older version, replace the files
          in its folder and click Reload on its extension card. Refresh
          JobAssistant.
        </li>
        <li>
          Choose Apply, open AI browser and select Fill application. If site
          access is needed, click the extension and choose Read or resume
          application. Check the answers and submit yourself.
        </li>
        <li>
          For email, opt in from the extension. Keep a Gmail inbox or search
          results tab open. While the browser is running, visible rows are
          checked every 30 minutes and suggestions appear under Applied. Confirm
          each update.
        </li>
        <li>
          For new job alerts with this tab closed, enable job alerts in the
          extension. It checks selected boards from the original 18 employers
          every 6 hours while the browser runs. A badge shows new listings since
          the previous check.
        </li>
      </ol>
      <small>
        Reconfirm the destination if a recruiter redirects you. Embedded forms,
        special widgets, file uploads and sensitive questions may require manual
        entry.
      </small>
    </Modal>
  );
}
