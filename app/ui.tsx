import { useEffect, useRef, type ReactNode } from "react";
import { X, Check, Clipboard, ExternalLink } from "lucide-react";
import { useState } from "react";
import { type Job } from "@/lib/core";

export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className={wide ? "wide" : ""}
      aria-label={title}
    >
      <div className="dialogHead">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="dialogBody">{children}</div>
    </dialog>
  );
}
export function Brand({ name }: { name: string }) {
  const key = name.toLowerCase().replace(/[^a-z]/g, "");
  const [failed, set] = useState(false);
  const local = [
    "google",
    "amazon",
    "openai",
    "anthropic",
    "cloudflare",
    "stripe",
    "gofundme",
    "databricks",
    "airbnb",
    "reddit",
    "vercel",
    "notion",
    "linear",
    "discord",
    "coinbase",
    "dropbox",
    "spotify",
    "duolingo",
    "pinterest",
    "figma",
  ];
  return (
    <div className={"brand b" + key}>
      {failed || !local.includes(key) ? (
        <b>{name.slice(0, 2).toUpperCase()}</b>
      ) : (
        <img
          src={"/brands/" + key + ".svg"}
          width="34"
          height="34"
          onError={() => set(true)}
          alt=""
        />
      )}
    </div>
  );
}
export function Tags({ job, hit = [] }: { job: Job; hit?: string[] }) {
  return (
    <div className="tags">
      {[job.type, job.mode, ...job.skills.slice(0, 3)]
        .filter((s, i, a) => s && a.indexOf(s) === i)
        .map((s, i) => (
          <span
            key={s}
            className={
              hit.includes(s)
                ? "match"
                : i === 0
                  ? s === "Internship"
                    ? "intern"
                    : "jobtype"
                  : ""
            }
          >
            {s}
          </span>
        ))}
    </div>
  );
}
export function Copy({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  const [info, set] = useState("");
  return (
    <button
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Select text to copy");
        }
        setTimeout(() => set(""), 2300);
      }}
    >
      {info === "Copied" ? <Check /> : <Clipboard />}
      {info || label}
    </button>
  );
}
export function Posting({ job }: { job: Job }) {
  return job.url ? (
    <a className="btn" href={job.url} target="_blank" rel="noreferrer">
      <ExternalLink />
      Employer posting
    </a>
  ) : (
    <span>No posting URL saved</span>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}
export function PrintCV({ text }: { text: string }) {
  return (
    <article className="printCV">
      {text
        .split("\n")
        .map((line, i) =>
          !i ? (
            <h1 key={i}>{line}</h1>
          ) : /^[A-Z ]{3,30}:?$/.test(line) ? (
            <h3 key={i}>{line}</h3>
          ) : (
            <div key={i}>{line || " "}</div>
          ),
        )}
    </article>
  );
}
