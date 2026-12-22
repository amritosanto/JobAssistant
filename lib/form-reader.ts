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
export type Scan = { fields: FormField[]; manual: number; existing: number };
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
  const type = el.tagName === "SELECT" ? "select" : el.type;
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
        !el.matches("[role=combobox], [aria-autocomplete], [list]") &&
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
