import { useRef, useState, useEffect } from "react";
import {
  Sparkles,
  History,
  ArrowUp,
  Paperclip,
  ChevronUp,
  Trash2,
  Square,
  LoaderCircle,
  ChevronDown,
  X,
  ArrowUpRight,
} from "lucide-react";
import {
  type Action,
  type Context,
  coach,
  coachPrompt,
  cloudPrompt,
  coachSystem,
} from "@/lib/assistant";
import {
  loadModel,
  infer,
  currentModel,
  resetModel,
  stopCloud,
  modelNames,
  type ModelSize,
} from "@/lib/engine";
import { useCloud } from "./cloud";
import { ModelPicker } from "./browser-assist";
import { Copy } from "./ui";

const hints = [
  ["Best matches", "Find remote internships", "Compare first two roles"],
  ["Summarize applications", "Show follow-ups", "Draft a follow-up"],
  ["Review my CV", "Review updates", "Download PDF"],
  ["Summarize my facts", "Show embedded links", "Import document"],
  ["Review my skills", "Check missing evidence", "Add a skill"],
  ["Show top gaps", "Weekly learning plan", "Show required skills"],
];
const placeholders = [
  "Find a role, compare matches or ask about a posting…",
  "Which applications need a follow-up?",
  "Ask about your CV or request a rewrite…",
  "Ask about saved facts, documents or links…",
  "Which of my skills need evidence?",
  "What should I learn next?",
];
type Props = {
  context: Context;
  act: (a: Action) => void;
  save: (q: string, a: string) => void;
  clear: () => void;
  enable: (b: boolean) => void;
  expanded: boolean;
  expand: (b: boolean) => void;
};
export function Assistant({
  context,
  act,
  save,
  clear,
  enable,
  expanded,
  expand,
}: Props) {
  const { page, v } = context;
  const [input, change] = useState(""),
    [actions, offer] = useState<Action[]>([]),
    [focus, target] = useState(""),
    [working, report] = useState(""),
    [pending, hold] = useState(""),
    [settings, setup] = useState(false),
    [error, fail] = useState(""),
    [question, setQuestion] = useState("");
  const cloud = useCloud();
  const [include, share] = useState(false);
  const [model, pick] = useState<ModelSize>(() => currentModel() || "cloud");
  const thread = useRef<HTMLDivElement>(null),
    run = useRef(0);
  const current = currentModel();
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [expanded, v.chat.length, question, settings, v.chat]);
  const contextForQuestion = { ...context, focus };
  function complete(q: string, a: string, buttons: Action[]) {
    save(q, a);
    offer(buttons);
    hold("");
    setup(false);
    fail("");
    expand(true);
  }
  async function reason(q: string, size: ModelSize) {
    pick(size);
    const id = ++run.current;
    fail("");
    report("Starting…");
    setQuestion(q);
    expand(true);
    offer([]);
    try {
      const { focus: jobId, actions: follow } = coach(q, contextForQuestion);
      await loadModel((status) => {
        if (id === run.current) report(status);
      }, size);
      if (id !== run.current) return;
      enable(true);
      setup(false);
      hold("");
      if (q) {
        report(
          size === "cloud"
            ? "Waiting for the free cloud model…"
            : "Reading your workspace and writing an answer…",
        );
        const text = await infer(
          coachSystem,
          size === "cloud"
            ? cloudPrompt(q, contextForQuestion, jobId, include)
            : coachPrompt(q, contextForQuestion, jobId),
          size === "cloud" ? 1000 : size === "cpu" ? 350 : 550,
        );
        if (id !== run.current) return;
        if (!text.trim())
          throw Error("The model returned an empty answer. Try another model.");
        target(jobId || focus);
        complete(q, text.trim().slice(0, 15000), follow);
      }
    } catch (e) {
      if (id !== run.current) return;
      enable(!!currentModel());
      setup(true);
      hold(q);
      fail(
        e instanceof Error
          ? e.message
          : "Model unavailable. Retry or choose a different model.",
      );
    } finally {
      if (id === run.current) {
        report("");
        setQuestion("");
      }
    }
  }
  function stop() {
    run.current++;
    if (currentModel() === "cloud") stopCloud();
    else {
      resetModel("Stopped by user");
      enable(false);
    }
    report("");
    change(question);
    setQuestion("");
    hold("");
    setup(false);
    fail("");
  }
  function ask(text: string, force = false) {
    const q = text.trim();
    if (!q || working) return;
    change("");
    fail("");
    setup(false);
    hold("");
    expand(true);
    const result = coach(q, contextForQuestion);
    if (result.reason || force) {
      if (current && (!settings || current === model)) {
        void reason(q, current);
        return;
      }
      hold(q);
      setup(true);
      offer([]);
      return;
    }
    target(result.focus || "");
    if (result.effect) act(result.effect);
    complete(q, result.answer, result.actions);
  }
  function click(a: Action) {
    if (a.kind === "ask") {
      ask(a.value || a.label);
      return;
    }
    if (a.kind === "detail" || a.kind === "apply" || a.kind === "queue")
      target(a.value || "");
    if (a.kind === "queue") offer(actions.filter((x) => x !== a));
    act(a);
  }
  const last = v.chat.at(-1);
  const toggleModel = () => {
    if (!settings) {
      pick(current || model);
      expand(true);
    } else {
      if (pending) change(pending);
      hold("");
      fail("");
    }
    setup(!settings);
  };
  return (
    <section
      className={"coach" + (expanded ? " coachOpen" : "")}
      aria-label="JobAssistant"
    >
      <div className="coachHead">
        <span className="coachMark">
          <Sparkles />
        </span>
        <strong>JobAssistant</strong>
        <button
          className="modelBtn"
          disabled={!!working}
          onClick={toggleModel}
          aria-expanded={settings}
          title="Choose cloud or local AI"
        >
          <i className={current ? "online" : ""} />
          {current ? modelNames[current].split(" ·")[0] : "Choose AI"}
          <ChevronDown />
        </button>
        <div className="coachTools">
          {expanded && last && !working && (
            <button
              className="icon"
              onClick={() => {
                if (confirm("Clear your saved conversations?")) {
                  clear();
                  offer([]);
                  target("");
                }
              }}
              aria-label="Clear history"
              title="Clear history"
            >
              <Trash2 />
            </button>
          )}
          <button
            className="icon"
            title={expanded ? "Collapse conversation" : "Conversation history"}
            aria-label={
              expanded ? "Collapse conversation" : "Conversation history"
            }
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <ChevronUp /> : <History />}
          </button>
        </div>
      </div>
      {expanded && (
        <>
          <div className="thread" ref={thread} aria-live="polite">
            {!last && !question && !pending && !settings && (
              <p>
                Ask about this page or choose a suggestion. For writing and
                deeper analysis, choose free cloud AI or a local model.
              </p>
            )}
            {v.chat.map(({ q, a }, i) => (
              <div key={i} className="turn">
                <div className="userLine">{q}</div>
                <div className="botLine">
                  {a.split(/(https?:\/\/[^\s]+)/g).map((s, n) =>
                    n % 2 ? (
                      <a key={n} href={s} target="_blank" rel="noreferrer">
                        {s}
                      </a>
                    ) : (
                      s
                    ),
                  )}
                </div>
              </div>
            ))}
            {last && !working && !pending && !settings && (
              <div className="coachActions">
                {actions.map((a, i) => (
                  <button key={i} onClick={() => click(a)}>
                    {a.label}
                    <ArrowUpRight />
                  </button>
                ))}
                <Copy text={last.a} />
                <button onClick={() => ask(last.q, true)}>
                  {current === "cloud"
                    ? "Ask cloud AI"
                    : current
                      ? "Ask Qwen"
                      : "Ask AI"}
                </button>
              </div>
            )}
            {(question || pending) && (
              <div className="userLine">{question || pending}</div>
            )}
          </div>
          {settings && !working && (
            <div className="modelBox">
              <div className="row between">
                <b>
                  {pending
                    ? "Choose AI for this question"
                    : "Choose your AI model"}
                </b>
                <button
                  className="icon"
                  aria-label="Close model options"
                  onClick={toggleModel}
                >
                  <X />
                </button>
              </div>
              {model !== "cloud" && (
                <p>
                  Local Qwen keeps your questions in this browser. The first use
                  downloads model files.
                </p>
              )}
              <ModelPicker model={model} change={pick} disabled={!!working} />
              {error && (
                <p className="danger" role="alert">
                  {error}
                </p>
              )}
              <div className="row wrap">
                <button
                  className="primary"
                  disabled={
                    model === "cloud" &&
                    (!cloud.linked || !!(pending && cloud.retryAt))
                  }
                  onClick={() => void reason(pending, model)}
                >
                  {pending
                    ? model === "cloud"
                      ? cloud.retryAt
                        ? "Waiting to retry"
                        : error
                          ? "Retry question"
                          : "Send question to cloud"
                      : "Load and answer"
                    : current === model
                      ? "Ready"
                      : model === "cloud"
                        ? "Use cloud AI"
                        : "Load model"}
                </button>
                {pending && (
                  <button onClick={toggleModel}>Edit question</button>
                )}
                {error && model !== "cpu" && (
                  <button onClick={() => pick("cpu")}>Choose CPU</button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {working && (
        <div className="working" role="status">
          <LoaderCircle className="spin" />
          <span>{working}</span>
          <button onClick={stop}>
            <Square /> Stop
          </button>
        </div>
      )}
      {(settings ? model : current) === "cloud" && (
        <label className="cloudContext">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => share(e.target.checked)}
          />
          Include skills, job details and relevant CV excerpts in cloud chat
        </label>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <button
          type="button"
          className="icon"
          title="Import a document"
          aria-label="Import a document"
          onClick={() =>
            act({ kind: "dialog", value: "import", label: "Import" })
          }
        >
          <Paperclip />
        </button>
        <textarea
          id="coachInput"
          aria-label="Ask JobAssistant"
          rows={1}
          maxLength={2000}
          value={input}
          onChange={(e) => change(e.target.value)}
          placeholder={placeholders[page]}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              ask(input);
            }
          }}
        />
        <button
          className="primary icon"
          type="submit"
          aria-label="Send question"
          disabled={!input.trim() || !!working}
        >
          <ArrowUp />
        </button>
      </form>
      <div className="coachHints">
        {hints[page].map((s) => (
          <button key={s} disabled={!!working} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>
    </section>
  );
}
