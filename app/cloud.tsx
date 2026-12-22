"use client";
import { useSyncExternalStore } from "react";
import { Cloud, ExternalLink } from "lucide-react";
import {
  cloudSnapshot,
  serverSnapshot,
  subscribeAI,
  connecting,
  disconnectCloud,
  refreshCloud,
} from "@/lib/engine";

export function useCloud() {
  return useSyncExternalStore(subscribeAI, cloudSnapshot, serverSnapshot);
}
export function CloudConnection({ disabled }: { disabled?: boolean }) {
  const { linked, connecting: waiting, notice, model } = useCloud();
  return (
    <section className="cloudConnection" aria-label="OpenRouter connection">
      <div className="row between wrap">
        <b>
          <Cloud /> {linked ? "OpenRouter connected" : "Free cloud AI"}
        </b>
        <span>Free models only</span>
      </div>
      <small>
        Gemma 4 31B is first choice. Another free model may answer when busy.
        Daily limits apply. Connecting selects cloud AI for future AI requests
        in this browser.
      </small>
      <small>
        OpenRouter and its providers receive your AI questions and any excerpts
        you choose to share. They may retain or train on this text. Avoid
        private details.
      </small>
      {linked && model && <small>Last model · {model}</small>}
      <div className="row wrap">
        {linked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void disconnectCloud()}
          >
            Disconnect
          </button>
        ) : (
          <form
            action="/api/cloud?op=connect"
            method="post"
            target="_blank"
            rel="noopener"
            onSubmit={() => connecting()}
          >
            <button type="submit" className="primary" disabled={disabled}>
              {waiting ? "Open again" : "Connect OpenRouter"} <ExternalLink />
            </button>
          </form>
        )}
        {waiting && (
          <button type="button" onClick={() => void refreshCloud()}>
            Check connection
          </button>
        )}
        {(linked || notice.includes("Revoke")) && (
          <a
            href="https://openrouter.ai/settings/keys"
            target="_blank"
            rel="noopener noreferrer"
          >
            Manage keys
          </a>
        )}
        <a
          href="https://openrouter.ai/settings/privacy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Data settings
        </a>
      </div>
      {waiting && (
        <small role="status">Approve in the new tab, then return here.</small>
      )}
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}
