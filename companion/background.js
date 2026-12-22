const appOrigin = "https://jobassistant-desk.sheerring33.chatgpt.site";
const supported = {
  OpenAI: "a:openai",
  Stripe: "g:stripe",
  Anthropic: "g:anthropic",
  Databricks: "g:databricks",
  Figma: "g:figma",
  Cloudflare: "g:cloudflare",
  Enterpret: "g:enterpret",
  Reddit: "g:reddit",
  Airbnb: "g:airbnb",
  Vercel: "g:vercel",
  Notion: "a:notion",
  Linear: "a:linear",
  Discord: "g:discord",
  Coinbase: "g:coinbase",
  Dropbox: "g:dropbox",
  Duolingo: "g:duolingo",
  Pinterest: "g:pinterest",
  GoFundMe: "g:gofundme",
};
async function update(msg) {
  const tabs = await chrome.tabs.query({ url: appOrigin + "/*" });
  for (const tab of tabs)
    await chrome.tabs.sendMessage(tab.id, msg).catch(() => {});
}
async function mail() {
  if (
    !(await chrome.permissions.contains({
      origins: ["https://mail.google.com/*"],
    }))
  )
    return;
  if (!(await chrome.tabs.query({ url: appOrigin + "/*" })).length) return;
  const rows = [];
  for (const t of await chrome.tabs.query({
    url: "https://mail.google.com/*",
  })) {
    try {
      const [run] = await chrome.scripting.executeScript({
        target: { tabId: t.id },
        func: () =>
          [...document.querySelectorAll("tr.zA")]
            .filter((el) => el.getClientRects().length)
            .map((el) => el.innerText.replace(/\s+/g, " ").slice(0, 350))
            .filter((str) =>
              /application|interview|employment offer|offer letter|job offer|thank you for applying|candidate|assessment|not moving forward/i.test(
                str,
              ),
            )
            .slice(0, 40),
      });
      rows.push(...run.result);
    } catch {}
  }
  await update({ kind: "ja-mail", summaries: [...new Set(rows)] });
}
async function jobs() {
  if (
    !(await chrome.permissions.contains({
      origins: [
        "https://boards-api.greenhouse.io/*",
        "https://api.ashbyhq.com/*",
      ],
    }))
  )
    return;
  const { boards, seen = {} } = await chrome.storage.local.get([
    "boards",
    "seen",
  ]);
  const changes = [];
  for (const b of boards || Object.keys(supported).slice(0, 9)) {
    if (!Object.hasOwn(supported, b)) continue;
    const [type, slug] = supported[b].split(":");
    try {
      const r = await fetch(
        type === "g"
          ? "https://boards-api.greenhouse.io/v1/boards/" + slug + "/jobs"
          : "https://api.ashbyhq.com/posting-api/job-board/" + slug,
        { signal: AbortSignal.timeout(10000) },
      );
      if (!r.ok) continue;
      const posts = (await r.json()).jobs.filter((j) => j.isListed !== false);
      if (seen[b])
        for (const j of posts) if (!seen[b].includes(j.id)) changes.push(j.id);
      seen[b] = posts.map((j) => j.id);
    } catch {}
  }
  await chrome.storage.local.set({ seen });
  if (changes.length) {
    await chrome.action.setBadgeBackgroundColor({ color: "#6944df" });
    await chrome.action.setBadgeText({ text: String(changes.length) });
    await update({ kind: "ja-scanned" });
  }
}
const MAX_TIME = 30 * 60000;
async function readSession() {
  const { run } = await chrome.storage.session.get("run");
  if (!run || run.expiry < Date.now())
    throw Error("No active application. Start the AI browser in JobAssistant.");
  return run;
}
async function focus(id) {
  const tab = await chrome.tabs.update(id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
async function toApp(run, msg) {
  await chrome.tabs.sendMessage(
    run.app,
    { ...msg, session: run.session },
    { documentId: run.appDoc },
  );
}
async function inspect(run, tabId, origin) {
  const tab = await chrome.tabs.get(tabId);
  if (
    !tab.url ||
    new URL(tab.url).origin !== origin ||
    !origin.startsWith("https://") ||
    origin === appOrigin
  )
    throw Error(
      "Click the helper on the current employer page to grant access.",
    );
  const token = crypto.randomUUID();
  const target = { tabId };
  const [bundle] = await chrome.scripting.executeScript({
    target,
    files: ["reader.js"],
  });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [bundle.documentId] },
    func: (origin, token) => {
      if (location.origin !== origin) return null;
      globalThis.jobReader = globalThis.JAReader.makeReader(document);
      return globalThis.jobReader.inspect(token);
    },
    args: [origin, token],
  });
  if (!result)
    throw Error("The employer page changed. Click the helper again.");
  const current = await readSession();
  if (current.session !== run.session) return;
  const next = { ...run, target: tabId, origin, token, doc: bundle.documentId };
  await chrome.storage.session.set({ run: next });
  await toApp(next, { kind: "ja-form", token, origin, scan: result });
  await focus(run.app);
}
async function write(run, msg) {
  if (!run.token || run.token !== msg.token || !Array.isArray(msg.values))
    throw Error("Scan the current form first.");
  const current = await chrome.tabs.get(run.target);
  if (!current.url || new URL(current.url).origin !== run.origin)
    throw Error("Page changed. Reconnect on the new page.");
  await chrome.storage.session.set({ run: { ...run, token: null } });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: run.target, documentIds: [run.doc] },
    func: async (origin, token, values) => {
      if (location.origin !== origin || !globalThis.jobReader) return null;
      return await globalThis.jobReader.fill(token, values);
    },
    args: [run.origin, run.token, msg.values],
  });
  if (!result) throw Error("Form changed. Scan this step again.");
  await toApp(run, { kind: "ja-filled", token: msg.token, report: result });
  await focus(run.target);
}
async function handle(msg, sender) {
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (msg.kind === "configure" && ["jobs", "mail"].includes(msg.id)) {
      if (msg.on) {
        await chrome.alarms.create(msg.id, {
          periodInMinutes: msg.id === "mail" ? 30 : 720,
        });
        await chrome.alarms.create(msg.id + "-first", {
          when: Date.now() + 1000,
        });
      } else {
        await chrome.alarms.clear(msg.id);
        if (msg.id === "jobs") {
          await chrome.storage.local.remove("seen");
          await chrome.action.setBadgeText({ text: "" });
        }
      }
      return;
    }
    if (msg.kind === "connect") {
      const run = await readSession();
      if (
        msg.session !== run.session ||
        (!msg.confirmed &&
          (msg.origin !== run.origin || msg.tabId !== run.target))
      )
        throw Error("Confirm the tab and address first.");
      await inspect(run, msg.tabId, msg.origin);
    }
    return;
  }
  if (
    !sender.tab ||
    !sender.url ||
    new URL(sender.url).origin !== appOrigin ||
    sender.frameId !== 0
  )
    return;
  if (msg.kind === "ja-email-check") return mail();
  if (msg.kind === "ja-forget")
    return chrome.storage.session.remove(["run", "arm"]);
  if (msg.kind === "ja-boards" && Array.isArray(msg.boards)) {
    await chrome.storage.local.set({
      boards: msg.boards.filter((n) => Object.hasOwn(supported, n)),
    });
    return chrome.action.setBadgeText({ text: "" });
  }
  if (msg.kind === "ja-start") {
    const u = new URL(msg.url);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.origin === appOrigin
    )
      throw Error("Choose an HTTPS employer posting.");
    const tab = await chrome.tabs.create({
      url: u.href,
      openerTabId: sender.tab.id,
      windowId: sender.tab.windowId,
    });
    const run = {
      app: sender.tab.id,
      appDoc: sender.documentId,
      session: msg.session,
      target: tab.id,
      origin: u.origin,
      company: String(msg.company).slice(0, 80),
      expiry: Date.now() + MAX_TIME,
    };
    await chrome.storage.session.set({ run });
    await chrome.alarms.create("forget", { when: run.expiry });
    return toApp(run, { kind: "ja-opened" });
  }
  const run = await readSession();
  if (
    run.app !== sender.tab.id ||
    run.appDoc !== sender.documentId ||
    run.session !== msg.session
  )
    throw Error("Application session changed. Start again.");
  if (msg.kind === "ja-stop") return chrome.storage.session.remove("run");
  if (msg.kind === "ja-rescan") return inspect(run, run.target, run.origin);
  if (msg.kind === "ja-write") return write(run, msg);
  if (msg.kind === "ja-focus") return focus(run.target);
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  handle(m, s).then(
    () => reply({ ok: true }),
    (err) =>
      reply({
        ok: false,
        error: (
          err?.message ||
          "Could not access the form. Reconnect from the browser toolbar."
        ).slice(0, 210),
      }),
  );
  return true;
});
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === "forget") {
    const { run } = await chrome.storage.session.get("run");
    if (!run || run.expiry <= Date.now())
      await chrome.storage.session.remove(["run", "arm"]);
    return;
  }
  if (a.name.startsWith("mail")) return mail();
  if (a.name.startsWith("jobs")) return jobs();
});
chrome.tabs.onRemoved.addListener(async (id) => {
  const { run } = await chrome.storage.session.get("run");
  if (!run) return;
  if (id === run.app) await chrome.storage.session.remove("run");
  else if (id === run.target)
    await toApp(run, {
      kind: "ja-failed",
      notice:
        "Employer tab closed. Reopen the posting or connect the new tab with the helper.",
    }).catch(() => {});
});
chrome.runtime.onInstalled.addListener(() =>
  chrome.storage.session.remove(["arm", "run"]),
);
