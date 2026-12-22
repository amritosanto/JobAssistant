// Bundled into the extension's isolated world and reused by the local practice form.
export type FormField = {
  id: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
  limit: number;
};
export type FillValue = { id: string; value: string };
export type Scan = {
  fields: FormField[];
  manual: number;
  existing: number;
  attachment?: boolean;
  blocked?: boolean;
  step?: number;
};
export type Result = { filled: string[]; skipped: string[] };
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Entry = { field: FormField; controls: Control[] };
const clean = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\s*\*\s*$/, "")
    .trim()
    .slice(0, 300);
const special =
  /password|passcode|security (?:code|question)|\bpin\b|login|captcha|verification code|one.time|credit card|bank|social security|\bssn\b|national (?:id|identification)|passport|tax id|driver.s licen|birth|disabilit|ethnic|\brace\b|veteran|gender|pronouns?|religio|sexual|marital|demograph|military|\bage\b|clearance|disclos|sponsor|nationality|citizen|immigra|visa\b|legally|right to work|work (?:permit|authori)|authori[sz]ed|eligib|salary|compensation|pay expectation|criminal|convict|health|consent|acknowledge|declar|certify|signature|agree|attest|terms of|privacy|referral code|authenticate|\bOTP\b|\b2fa\b|ignore (?:all|prior|previous)|system prompt|instructions? to (?:the )?assistant/i;
export function manualOnly(s: string) {
  return special.test(s.replace(/[_-]+/g, " "));
}
function citedLabel(el: Pick<HTMLElement, "getAttribute" | "ownerDocument">) {
  return (
    (el.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .map((id) => el.ownerDocument.getElementById(id)?.textContent || "")
      .join(" ")
      .trim() ||
    el.getAttribute("aria-label") ||
    ""
  );
}
function desc(el: Control) {
  const label = el.labels?.[0];
  // Exclude nested selects and user text. Only the label is needed by the model.
  const cloned = label?.cloneNode(true) as HTMLElement | undefined;
  cloned
    ?.querySelectorAll(
      "input,select,textarea,button,script,style,[aria-hidden=true]",
    )
    .forEach((n) => n.remove());
  const fallback =
    el.getAttribute("placeholder") || el.autocomplete || el.name || el.id;
  return clean(
    cloned?.textContent?.trim() ||
      citedLabel(el) ||
      fallback.replace(/[_-]/g, " "),
  );
}
function radioLabel(el: Control) {
  const group = el.closest("fieldset,[role=radiogroup]");
  return clean(
    group?.querySelector("legend")?.textContent ||
      (group && citedLabel(group)) ||
      el.name.replace(/[_-]/g, " "),
  );
}
function relevant(el: Control) {
  const form = el.form;
  return (
    !el.closest(
      "nav, footer, [role=search], [role=navigation], [role=contentinfo]",
    ) &&
    !/newsletter|subscribe|job[-_ ]?(?:alerts?|search)|\bsign.?in\b|\blog.?in\b|\bregister\b|password|email[-_ ]?alerts?|\/search\b|feedback|payment|checkout/i.test(
      [
        form?.id,
        form?.name,
        form?.getAttribute("action"),
        form?.getAttribute("aria-label"),
      ].join(" "),
    )
  );
}
function visible(el: Control) {
  if (
    el.disabled ||
    el.matches(
      ":disabled,[readonly],[aria-disabled=true],[aria-readonly=true]",
    ) ||
    el.closest("[hidden],[aria-hidden=true],[inert],template") ||
    !el.getClientRects().length
  )
    return false;
  if (
    el.checkVisibility &&
    !el.checkVisibility({
      checkOpacity: true,
      checkVisibilityCSS: true,
      opacityProperty: true,
      visibilityProperty: true,
    })
  )
    return false;
  const rect = el.getBoundingClientRect();
  return rect.width >= 4 && rect.height >= 4 && rect.right > 0;
}
function empty(el: Control) {
  if (el.type === "radio") return !(el as HTMLInputElement).checked;
  if (el.tagName === "SELECT") {
    const s = el as HTMLSelectElement;
    return (
      !s.value ||
      s.selectedIndex < 0 ||
      !!s.selectedOptions[0]?.disabled ||
      /^(?:please )?(?:choose|select)(?: an? (?:option|answer))?[\s.…-]*$/i.test(
        s.selectedOptions[0]?.text || "",
      )
    );
  }
  return !el.value.trim();
}
function describe(controls: Control[]): Omit<FormField, "id"> {
  const el = controls[0];
  const type =
    el.tagName === "SELECT"
      ? "select"
      : el.matches("input[role=combobox]")
        ? "combobox"
        : el.type;
  return {
    type,
    label: type === "radio" ? radioLabel(el) : desc(el),
    options:
      type === "radio"
        ? controls.map(desc)
        : type === "select"
          ? [...(el as HTMLSelectElement).options]
              .filter((o) => o.value && !o.matches(":disabled"))
              .map((o) => clean(o.text))
              .slice(0, 300)
          : [],
    required: controls.some(
      (c) => c.required || c.getAttribute("aria-required") === "true",
    ),
    limit:
      "maxLength" in el && el.maxLength > 0
        ? Math.min(4000, el.maxLength)
        : type === "textarea"
          ? 2500
          : 500,
  };
}
function safe(controls: Control[], spec: Omit<FormField, "id">) {
  return (
    !!spec.label &&
    controls.every(relevant) &&
    !manualOnly(spec.label) &&
    controls.every((el) => {
      const meta = [
        el.name,
        el.id,
        el.autocomplete,
        citedLabel(el),
        el.getAttribute("placeholder"),
        el.closest("fieldset")?.querySelector("legend")?.textContent,
      ]
        .filter(Boolean)
        .join(" ");
      return (
        /^(text|tel|email|url|textarea|date|number|select-one|radio)$/.test(
          el.type,
        ) &&
        !manualOnly(meta) &&
        (!el.matches("[role=combobox], [aria-autocomplete], [list]") ||
          spec.type === "combobox") &&
        !el.form?.querySelector("input[type=password]") &&
        visible(el)
      );
    }) &&
    (!["select", "radio"].includes(spec.type) ||
      (spec.options.length > 0 &&
        new Set(spec.options).size === spec.options.length))
  );
}
export function makeReader(root: Document | HTMLElement) {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument!;
  const win = doc.defaultView!;
  let nonce = "",
    href = "";
  const slots = new Map<string, Entry>();
  function inspect(token: string): Scan {
    nonce = token;
    href = doc.URL;
    slots.clear();
    const result: Scan = { fields: [], manual: 0, existing: 0 };
    const controls = [
      ...root.querySelectorAll("input:not([type=hidden]),textarea,select"),
    ].slice(0, 500) as unknown as Control[];
    const radios = new Set<Control>();
    for (const el of controls) {
      if (
        radios.has(el) ||
        !visible(el) ||
        /^(submit|reset|button|image|search|hidden|password)$/.test(el.type)
      )
        continue;
      const group =
        el.type === "radio" && el.name
          ? controls.filter(
              (n) =>
                n.type === "radio" && n.name === el.name && n.form === el.form,
            )
          : [el];
      if (el.type === "radio") group.forEach((n) => radios.add(n));
      const descriptor = describe(group);
      if (slots.size >= 80 || !safe(group, descriptor)) {
        result.manual++;
        continue;
      }
      if (!group.every(empty)) {
        result.existing++;
        continue;
      }
      const field = { ...descriptor, id: "q" + (slots.size + 1) };
      slots.set(field.id, { controls: group, field });
      result.fields.push(field);
    }
    return result;
  }
  async function fill(token: string, values: FillValue[]): Promise<Result> {
    const report: Result = { filled: [], skipped: [] };
    if (!nonce || nonce !== token || doc.URL !== href)
      throw Error("Form changed. Scan this page again.");
    nonce = "";
    const pending = new Map(slots);
    slots.clear();
    for (const { id, value } of values.slice(0, 80)) {
      const item = pending.get(id);
      pending.delete(id);
      if (
        !item ||
        typeof value !== "string" ||
        !value.trim() ||
        doc.URL !== href
      ) {
        report.skipped.push(id);
        continue;
      }
      try {
        const { field, controls } = item;
        const current = describe(controls);
        if (
          !controls.every(
            (el) => el.isConnected && root.contains(el) && empty(el),
          ) ||
          !safe(controls, current) ||
          JSON.stringify({ ...current, id }) !== JSON.stringify(field) ||
          value.length > field.limit
        )
          throw Error();
        let el = controls[0],
          prop = "value",
          desired: string | boolean = value;
        if (field.type === "combobox") {
          const input = el as HTMLInputElement;
          const set = Object.getOwnPropertyDescriptor(
            win.HTMLInputElement.prototype,
            "value",
          )!.set!;
          input.focus();
          set.call(input, value);
          input.dispatchEvent(new win.Event("input", { bubbles: true }));
          let match: HTMLElement | undefined;
          for (let n = 0; n < 12 && !match; n++) {
            await new Promise((r) => setTimeout(r, 110));
            const list = doc.getElementById(
              input.getAttribute("aria-controls") ||
                input.getAttribute("aria-owns") ||
                "",
            );
            if (!list || doc.URL !== href || !input.isConnected) continue;
            const options = [
              ...list.querySelectorAll<HTMLElement>("[role=option]"),
            ].filter(
              (o) =>
                visible(o as Control) &&
                clean(o.textContent || "").toLowerCase() ===
                  value.toLowerCase() &&
                !o.matches("a,button,input,[aria-disabled=true]") &&
                !o.closest("a,button") &&
                !o.querySelector("a,button,input"),
            );
            if (options.length === 1) match = options[0];
          }
          if (!match) {
            if (input.isConnected && input.value === value) {
              set.call(input, "");
              input.dispatchEvent(new win.Event("input", { bubbles: true }));
            }
            throw Error();
          }
          match.click();
          await new Promise((r) => setTimeout(r, 110));
          if (
            !input.isConnected ||
            !input.validity.valid ||
            input.getAttribute("aria-invalid") === "true" ||
            input.getAttribute("aria-expanded") === "true"
          )
            throw Error();
          report.filled.push(id);
          continue;
        }
        if (field.type === "radio") {
          const idx = field.options.indexOf(value);
          if (idx < 0) throw Error();
          el = controls[idx];
          prop = "checked";
          desired = true;
        } else if (field.type === "select") {
          const option = [...(el as HTMLSelectElement).options].find(
            (o) =>
              !o.matches(":disabled") && o.value && clean(o.text) === value,
          );
          if (!option || !field.options.includes(value)) throw Error();
          desired = option.value;
        } else {
          const probe = el.cloneNode(false) as HTMLInputElement;
          probe.value = value;
          if (!probe.value || !probe.validity.valid) throw Error();
        }
        const proto =
          el.tagName === "SELECT"
            ? win.HTMLSelectElement.prototype
            : el.tagName === "TEXTAREA"
              ? win.HTMLTextAreaElement.prototype
              : win.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, prop)!.set!.call(el, desired);
        for (const type of ["input", "change"])
          el.dispatchEvent(
            new win.Event(type, { bubbles: true, composed: true }),
          );
        await new Promise((r) => setTimeout(r, 12));
        if (
          !el.isConnected ||
          !el.validity.valid ||
          (prop === "checked"
            ? !(el as HTMLInputElement).checked
            : el.value !== desired)
        )
          throw Error();
        report.filled.push(id);
      } catch {
        report.skipped.push(id);
      }
    }
    return report;
  }
  return { inspect, fill };
}
// Only follow a uniquely identified forward control. Model output is never
// interpreted as markup, JavaScript, selectors, URLs or navigation commands.
const shortcut =
  /^(?:next|next step|continue|save (?:and|&) continue|continue to (?:experience|education|questions|review|next step)|review(?: application)?|go to review)$/i;
const finish =
  /\b(?:submit|finish|confirm|accept|complete application|send|finalize|pay|purchase|agree|sign in|register|one.click|easy apply)\b/i;
const resumeLabel = /(?:\br[eé]sum[eé]\b|\bcv\b|curriculum vitae)/i;
function attachments(doc: Document) {
  return [...doc.querySelectorAll<HTMLInputElement>("input[type=file]")].filter(
    (el) => {
      const caption = desc(el) + " " + el.name.replace(/_/g, " ");
      return (
        relevant(el) &&
        !el.disabled &&
        !el.files?.length &&
        resumeLabel.test(caption) &&
        !manualOnly(caption) &&
        !/transcript|cover letter|certificate|photo|portfolio/i.test(caption) &&
        (!el.accept || /pdf|application\/\*|\*\/\*/i.test(el.accept)) &&
        !el.closest("[hidden],[inert],template") &&
        (visible(el) ||
          [...(el.labels || [])].some((a) => visible(a as unknown as Control)))
      );
    },
  );
}
function login(doc: Document) {
  return (
    /(?:^|\/)(?:login|signin|sign-in|log-in|auth|register|signup|sign-up|verify|checkout|payment)(?:\/|$)/i.test(
      doc.location.pathname,
    ) ||
    [
      ...doc.querySelectorAll(
        "input[type=password],input[autocomplete=one-time-code]",
      ),
    ].some((el) => visible(el as Control))
  );
}
function gate(doc: Document) {
  const block = [
    ...doc.querySelectorAll(
      "input[type=password],input[autocomplete=one-time-code],iframe[src*='recaptcha'][src*='anchor'],iframe[src*='hcaptcha'],iframe[src*='challenges.cloudflare.com']",
    ),
  ].some((el) => visible(el as Control));
  return block || login(doc);
}
export function describePage(doc: Document) {
  return { attachment: attachments(doc).length === 1, blocked: login(doc) };
}
export function attachResume(doc: Document, encoded: string) {
  const inputs = attachments(doc);
  if (
    login(doc) ||
    inputs.length !== 1 ||
    encoded.length > 6500000 ||
    !encoded.startsWith("JVBER")
  )
    return false;
  const win = doc.defaultView!;
  const bytes = Uint8Array.from(win.atob(encoded), (c) => c.charCodeAt(0));
  const file = new win.File([bytes], "Resume.pdf", { type: "application/pdf" });
  const dt = new win.DataTransfer();
  dt.items.add(file);
  const el = inputs[0];
  el.files = dt.files;
  for (const name of ["input", "change"])
    el.dispatchEvent(new win.Event(name, { bubbles: true, composed: true }));
  return el.files?.length === 1;
}
function actionText(n: HTMLElement) {
  return clean(
    n.innerText || n.textContent || n.getAttribute("aria-label") || "",
  );
}
function visibleActions(doc: Document) {
  return [
    ...doc.querySelectorAll<HTMLElement>(
      'button,a[href],[role="button"],input[type="submit"]',
    ),
  ].filter(
    (n) =>
      visible(n as Control) &&
      !n.closest('nav,header,footer,[role="navigation"]'),
  );
}
export function decide(doc: Document) {
  if (gate(doc))
    return {
      reason: "Complete the sign-in or verification in the employer tab.",
    };
  const actions = visibleActions(doc);
  const fields = (
    [...doc.querySelectorAll("input,textarea,select")] as unknown as Control[]
  ).filter(
    (el) =>
      relevant(el) &&
      visible(el) &&
      !/button|submit|search|reset|hidden/i.test(el.type),
  );
  if (fields.length === 0) {
    if (doc.querySelector("form button[type=submit],form input[type=submit]"))
      return { reason: "Review the employer form and any required steps." };
    const entries = actions.filter(
      (a) =>
        a.tagName === "A" &&
        /^(?:apply|apply now|apply for this job|start application|application)$/i.test(
          actionText(a),
        ) &&
        !a.hasAttribute("download") &&
        !a.closest("form"),
    );
    if (entries.length === 1) {
      const link = entries[0] as HTMLAnchorElement,
        u = new URL(link.href);
      if (
        u.protocol === "https:" &&
        u.origin === doc.location.origin &&
        u.href !== doc.URL &&
        !u.username &&
        !u.password &&
        !finish.test(u.pathname) &&
        !/(submit|easy.?apply|one.?click|confirm|send|finali[sz]e)/i.test(
          u.href,
        )
      )
        return { node: link, reason: "Opening the application form." };
    }
    return {
      reason:
        "Open the application form or review this page. No clear next step.",
    };
  }
  const invalid =
    fields.some(
      (el) =>
        el.matches(":invalid,[aria-invalid=true]") ||
        (el.getAttribute("aria-required") === "true" &&
          (el.type === "checkbox"
            ? !(el as HTMLInputElement).checked
            : el.type === "radio"
              ? !fields.some(
                  (n) =>
                    n.name === el.name &&
                    n.form === el.form &&
                    (n as HTMLInputElement).checked,
                )
              : empty(el))),
    ) ||
    [
      ...doc.querySelectorAll<HTMLElement>(
        '[role="alert"],[aria-invalid=true]',
      ),
    ].some((n) => visible(n as Control) && !!actionText(n));
  if (invalid)
    return {
      reason: "A required field or validation message needs your attention.",
    };
  const finals = actions.filter((n) =>
    /\b(?:submit|send application|apply(?: now)?|finish|finalize|confirm application|complete application)\b/i.test(
      actionText(n) || n.getAttribute("value") || "",
    ),
  );
  if (finals.length)
    return {
      reason:
        "Review the completed fields. The final application button is yours.",
    };
  const next = actions.filter(
    (n) =>
      n.tagName === "BUTTON" &&
      (n as HTMLButtonElement).type === "button" &&
      shortcut.test(actionText(n)) &&
      !n.closest("a,[role=link]") &&
      !n.querySelector("a,[type=submit]") &&
      !finish.test(
        [
          n.getAttribute("aria-label"),
          n.title,
          n.id,
          n.getAttribute("name"),
          n.getAttribute("value"),
          n.getAttribute("formaction"),
          n.getAttribute("data-testid"),
        ]
          .join(" ")
          .replace(/([a-z])([A-Z])/g, "$1 $2")
          .replace(/[_-]/g, " "),
      ) &&
      !n.hasAttribute("formaction") &&
      !n.hasAttribute("formmethod"),
  );
  if (next.length === 1)
    return { node: next[0], reason: "Continuing to the next step." };
  return {
    reason:
      "Review this step. No unambiguous, non-submitting Next button was found.",
  };
}
export function advance(doc: Document) {
  const decision = decide(doc);
  if (!decision.node) return { moved: false, reason: decision.reason };
  if (decision.node.tagName === "A")
    doc.defaultView!.location.assign((decision.node as HTMLAnchorElement).href);
  else {
    // Guard against accidental form submission by a Next handler.
    const prevent = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    doc.defaultView!.addEventListener("submit", prevent, true);
    try {
      decision.node.click();
    } finally {
      doc.defaultView!.setTimeout(
        () => doc.defaultView!.removeEventListener("submit", prevent, true),
        750,
      );
    }
  }
  return { moved: true, reason: decision.reason };
}
