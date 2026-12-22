// Connect only the private JobAssistant site declared in manifest.json.
const send = (message) => window.postMessage(message, location.origin);
const ready = () =>
  send({ kind: "ja-linked", version: chrome.runtime.getManifest().version });
const allowed = [
  "ja-email-check",
  "ja-boards",
  "ja-forget",
  "ja-start",
  "ja-auto",
  "ja-rescan",
  "ja-write",
  "ja-focus",
  "ja-stop",
];
window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const msg = event.data;
  if (msg?.kind === "ja-ready") ready();
  if (allowed.includes(msg?.kind))
    chrome.runtime
      .sendMessage(msg)
      .then((r) => {
        if (!r?.ok && msg.session)
          send({
            kind: "ja-failed",
            session: msg.session,
            notice: r?.error || "Reopen the helper on the employer form.",
          });
      })
      .catch(() => {
        if (msg.session)
          send({
            kind: "ja-failed",
            session: msg.session,
            notice: "Refresh JobAssistant to reconnect the browser helper.",
          });
      });
});
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (
    [
      "ja-mail",
      "ja-scanned",
      "ja-opened",
      "ja-form",
      "ja-progress",
      "ja-filled",
      "ja-failed",
    ].includes(msg?.kind)
  ) {
    send(msg);
    reply({ ok: true });
  }
});
ready();
