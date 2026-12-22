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
const waitForForm = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const portalHosts = new Set([
  "job-boards.greenhouse.io",
  "boards.greenhouse.io",
  "jobs.ashbyhq.com",
  "jobs.lever.co",
  "apply.careers.microsoft.com",
  "www.amazon.jobs",
]);
function tenant(url) {
  const u = new URL(url);
  const path = u.pathname.split("/").filter(Boolean);
  if (["jobs.lever.co", "jobs.ashbyhq.com"].includes(u.hostname))
    return path.slice(0, 2).join("/");
  if (["job-boards.greenhouse.io", "boards.greenhouse.io"].includes(u.hostname))
    return [
      path[0],
      path[2] || u.searchParams.get("token"),
      u.searchParams.get("for"),
    ].join("/");
  return "";
}
function applicationURL(u) {
  if (/^\/[^/]+\/[a-f0-9-]{36}\/?$/i.test(u.pathname)) {
    if (u.hostname === "jobs.lever.co")
      u.pathname = u.pathname.replace(/\/?$/, "/apply");
    if (u.hostname === "jobs.ashbyhq.com")
      u.pathname = u.pathname.replace(/\/?$/, "/application");
  }
  return u.href;
}
async function indicator(run, note) {
  if (!run.auto || !run.doc) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: run.target, documentIds: [run.doc] },
      func: (note) => {
        const id = "ja-helper-progress";
        let el = globalThis.jaStatus;
        if (!note) {
          el?.remove();
          return;
        }
        if (!el?.isConnected) {
          el = document.createElement("aside");
          el.id = id;
          el.setAttribute("role", "status");
          el.style.cssText =
            "position:fixed;inset:auto auto 14px 14px;z-index:2147483646;pointer-events:none;max-width:min(355px,85vw);padding:12px 15px;border-radius:12px;background:#242039;color:white;font:500 14px/1.45 system-ui;box-shadow:0 4px 16px #0002;text-align:left";
          globalThis.jaStatus = el;
          document.body.append(el);
        }
        el.textContent = "JobAssistant · " + note;
        clearTimeout(globalThis.jaStatusTimer);
        globalThis.jaStatusTimer = setTimeout(() => el.remove(), 14000);
      },
      args: [note],
    });
  } catch {}
}
async function resumeOnTab(run, first = false) {
  const check = await readSession();
  if (
    check.session !== run.session ||
    check.appDoc !== run.appDoc ||
    check.target !== run.target
  )
    return;
  let tab;
  for (let i = 0; i < 30; i++) {
    tab = await chrome.tabs.get(run.target);
    if (tab.status === "complete" && tab.url && tab.url !== "about:blank")
      break;
    await waitForForm(350);
  }
  if (
    !tab?.url ||
    new URL(tab.url).origin !== run.origin ||
    tenant(tab.url) !== run.tenant
  ) {
    return toApp(run, {
      kind: "ja-progress",
      pause: true,
      notice:
        "A different site or sign-in opened. Verify the destination and click the helper on the employer form to resume.",
    });
  }
  await waitForForm(first ? 950 : 520);
  try {
    await inspect(run, run.target, run.origin);
  } catch {
    const current = await readSession();
    if (current.session === run.session)
      await toApp(run, {
        kind: "ja-progress",
        pause: true,
        notice:
          "The site changed or needs access. Open the employer form and use the helper to resume.",
      });
  }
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
    func: async (origin, token, auto, url) => {
      if (location.origin !== origin || location.href !== url) return null;
      globalThis.jobReader = globalThis.JAReader.makeReader(document);
      if (auto && document.readyState !== "complete")
        await new Promise((resolve) => setTimeout(resolve, 400));
      if (
        auto &&
        !document.querySelector("input:not([type=hidden]),textarea,select")
      ) {
        for (
          let i = 0;
          i < 6 &&
          !document.querySelector(
            'input:not([type=hidden]),textarea,select,main a[href*="/apply"]',
          );
          i++
        )
          await new Promise((resolve) => setTimeout(resolve, 300));
      }
      const info = globalThis.jobReader.inspect(token);
      if (!auto) return info;
      return { ...info, ...globalThis.JAReader.describePage(document) };
    },
    args: [origin, token, !!run.auto, tab.url],
  });
  if (!result)
    throw Error("The employer page changed. Click the helper again.");
  const current = await readSession();
  if (
    current.session !== run.session ||
    current.appDoc !== run.appDoc ||
    current.target !== run.target ||
    current.token !== run.token
  )
    return;
  const next = {
    ...run,
    target: tabId,
    origin,
    token,
    doc: bundle.documentId,
    tenant: tenant(tab.url),
    url: tab.url.split(/[?#]/)[0],
  };
  if (run.auto) {
    if (result.blocked) {
      next.token = null;
      await chrome.storage.session.set({ run: next });
      const notice =
        "Complete the sign-in or verification, then use the helper to resume.";
      await indicator(next, notice);
      return toApp(next, { kind: "ja-progress", pause: true, notice });
    }
    const shape = JSON.stringify([
      next.url,
      result.fields.map((f) => [f.type, f.label]),
      result.manual,
      result.existing,
      result.attachment,
    ]);
    if (run.prior === shape || run.step >= 12) {
      await indicator(next, "Please check this page and resume when ready.");
      await toApp(run, {
        kind: "ja-progress",
        pause: true,
        notice:
          "The page stopped changing or reached the step limit. Check the employer tab and resume if needed.",
      });
      return;
    }
    next.prior = shape;
    next.step = (run.step || 0) + 1;
    if (run.attached) result.attachment = false;
    next.offeredCV = !!result.attachment;
    result.step = next.step;
  }
  await chrome.storage.session.set({ run: next });
  await indicator(next, "Reading application step " + next.step + "…");
  await toApp(next, { kind: "ja-form", token, origin, scan: result });
  if (!run.auto) await focus(run.app);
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
async function autoWrite(run, msg) {
  if (
    !run.auto ||
    !run.token ||
    msg.token !== run.token ||
    !Array.isArray(msg.values)
  )
    throw Error("Scan the current step first.");
  const tab = await chrome.tabs.get(run.target);
  if (
    !tab.url ||
    tab.url.split(/[?#]/)[0] !== run.url ||
    new URL(tab.url).origin !== run.origin ||
    tenant(tab.url) !== run.tenant
  )
    throw Error("The application changed. Verify the tab and resume.");
  const live = await readSession();
  if (
    live.session !== run.session ||
    live.token !== run.token ||
    live.doc !== run.doc
  )
    return;
  const next = { ...run, token: null };
  await chrome.storage.session.set({ run: next });
  const target = { tabId: run.target, documentIds: [run.doc] };
  const [{ result }] = await chrome.scripting.executeScript({
    target,
    func: async (origin, token, values, pdf) => {
      if (
        location.origin !== origin ||
        !globalThis.jobReader ||
        globalThis.JAReader.describePage(document).blocked
      )
        return null;
      const href = location.href;
      const report = await globalThis.jobReader.fill(token, values);
      let attached = false;
      if (pdf && location.href === href)
        try {
          attached = globalThis.JAReader.attachResume(document, pdf);
        } catch {}
      await new Promise((resolve) => setTimeout(resolve, 450));
      const after = globalThis.jobReader.inspect("postfill");
      return {
        ...report,
        attached,
        remaining: after.fields.map((f) => f.label).slice(0, 30),
        manual: after.manual,
        again:
          after.fields.length > 0 && (report.filled.length > 0 || attached),
        newUpload:
          !attached &&
          !pdf &&
          globalThis.JAReader.describePage(document).attachment,
      };
    },
    args: [run.origin, run.token, msg.values, msg.pdf || ""],
  });
  if (!result) throw Error("Application changed. Review the page.");
  let current = await readSession();
  if (
    current.session !== run.session ||
    current.token ||
    current.doc !== run.doc
  )
    return;
  next.attached = run.attached || result.attached;
  await chrome.storage.session.set({ run: next });
  const hold = async (notice) => {
    await indicator(run, notice);
    await toApp(run, {
      kind: "ja-progress",
      pause: true,
      notice,
      report: result,
    });
    await focus(run.target);
  };
  if ((msg.pdf || msg.expectCV) && !result.attached)
    return hold(
      "Could not confirm the CV attachment. Check the upload on the form.",
    );
  if (result.skipped.length)
    return hold(
      "Some fields changed during filling. Review the highlighted or empty answers.",
    );
  if (
    ((result.again &&
      result.remaining.some((label) => !msg.labels?.includes(label))) ||
      (result.newUpload && !run.attached && !run.offeredCV)) &&
    run.step < 12
  ) {
    await toApp(run, {
      kind: "ja-progress",
      notice: "New fields appeared. Checking them now.",
      report: result,
    });
    return resumeOnTab(next);
  }
  current = await readSession();
  if (
    current.session !== run.session ||
    current.doc !== run.doc ||
    current.token
  )
    return;
  const [{ result: move }] = await chrome.scripting.executeScript({
    target,
    func: (origin, url) => {
      if (location.origin !== origin || location.href.split(/[?#]/)[0] !== url)
        return null;
      return globalThis.JAReader.advance(document);
    },
    args: [run.origin, run.url],
  });
  if (!move?.moved)
    return hold(move?.reason || "Check the current step in the employer tab.");
  await toApp(run, {
    kind: "ja-progress",
    notice: move.reason,
    report: result,
  });
  await waitForForm(850);
  await resumeOnTab(next);
}
async function handle(msg, sender) {
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (msg.kind === "configure" && ["jobs", "mail"].includes(msg.id)) {
      if (msg.on) {
        await chrome.alarms.create(msg.id, {
          periodInMinutes: msg.id === "mail" ? 30 : 360,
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
      const target = await chrome.tabs.get(msg.tabId);
      if (
        run.auto &&
        (!target.url || (!msg.confirmed && tenant(target.url) !== run.tenant))
      )
        throw Error("Verify the current employer and job first.");
      await inspect({ ...run, prior: "", step: 0 }, msg.tabId, msg.origin);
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
      url: msg.auto === true ? applicationURL(u) : u.href,
      openerTabId: sender.tab.id,
      windowId: sender.tab.windowId,
    });
    const run = {
      app: sender.tab.id,
      auto: msg.auto === true,
      tenant: tenant(u.href),
      step: 0,
      appDoc: sender.documentId,
      session: msg.session,
      target: tab.id,
      origin: u.origin,
      company: String(msg.company).slice(0, 80),
      expiry: Date.now() + MAX_TIME,
    };
    await chrome.storage.session.set({ run });
    await chrome.alarms.create("forget", { when: run.expiry });
    await toApp(run, { kind: "ja-opened" });
    if (run.auto && portalHosts.has(u.hostname)) await resumeOnTab(run, true);
    return;
  }
  const run = await readSession();
  if (
    run.app !== sender.tab.id ||
    run.appDoc !== sender.documentId ||
    run.session !== msg.session
  )
    throw Error("Application session changed. Start again.");
  if (msg.kind === "ja-stop") {
    await chrome.storage.session.remove("run");
    return indicator(run, "");
  }
  if (msg.kind === "ja-auto") return autoWrite(run, msg);
  if (msg.kind === "ja-rescan") {
    if (
      run.auto &&
      tenant((await chrome.tabs.get(run.target)).url) !== run.tenant
    )
      throw Error("Click the helper and confirm the new job first.");
    return inspect({ ...run, prior: "", step: 0 }, run.target, run.origin);
  }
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
