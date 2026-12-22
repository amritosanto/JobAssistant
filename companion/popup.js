const $ = (id) => document.getElementById(id);
const mail = ["https://mail.google.com/*"],
  jobs = ["https://boards-api.greenhouse.io/*", "https://api.ashbyhq.com/*"];
async function configure(id, origins, title) {
  const btn = $(id);
  const on = await chrome.permissions.contains({ origins });
  btn.textContent = (on ? "Disable " : "Enable ") + title;
  btn.onclick = async () => {
    if (on) await chrome.permissions.remove({ origins });
    else if (!(await chrome.permissions.request({ origins }))) return;
    await chrome.runtime.sendMessage({ kind: "configure", id, on: !on });
    $("info").textContent = on
      ? "Disabled."
      : "Enabled. Open the app to see updates.";
    await configure(id, origins, title);
  };
}
configure("mail", mail, "Gmail checks");
configure("jobs", jobs, "job alerts");
async function start() {
  const { run } = await chrome.storage.session.get("run");
  const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
  if (!run || run.expiry < Date.now() || !tab?.url?.startsWith("https://"))
    return;
  const origin = new URL(tab.url).origin;
  if (origin === new URL($("app").href).origin) return;
  const changed =
    tab.id !== run.target ||
    origin !== run.origin ||
    (run.auto &&
      (run.url ? run.url !== tab.url.split(/[?#]/)[0] : !!run.tenant));
  $("message").textContent = run.company + " · " + origin;
  $("target").hidden = !changed;
  $("read").disabled = changed;
  $("confirm").onchange = () => {
    $("read").disabled = !$("confirm").checked;
  };
  $("read").onclick = async () => {
    $("read").disabled = true;
    $("info").textContent = "Reading visible fields…";
    try {
      const result = await chrome.runtime.sendMessage({
        kind: "connect",
        session: run.session,
        origin,
        tabId: tab.id,
        confirmed: $("confirm").checked,
      });
      if (result.ok) window.close();
      else
        $("info").textContent =
          result.error +
          " Keep JobAssistant open, then retry on a supported form.";
    } catch {
      $("info").textContent =
        "Reopen the application in JobAssistant and try again.";
    }
    $("read").disabled = false;
  };
}
start();
