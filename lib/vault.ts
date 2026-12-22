import { blank, parseVault, type Vault } from "./core";
const enc = new TextEncoder();
function db() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("jobassistant-private", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("vault");
    r.onerror = () => reject(r.error);
    r.onsuccess = () => resolve(r.result);
  });
}
async function read<T>(key: string) {
  const conn = await db();
  return new Promise<T>((resolve, reject) => {
    const r = conn.transaction("vault").objectStore("vault").get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    conn.close();
  });
}
type Envelope = {
  iv: Uint8Array<ArrayBuffer>;
  body: ArrayBuffer;
  rev: number;
  salt?: Uint8Array<ArrayBuffer>;
  key?: CryptoKey;
};
let active: CryptoKey | undefined,
  salt: Uint8Array<ArrayBuffer> | undefined,
  rev = 0;
const rng = (n: number) => crypto.getRandomValues(new Uint8Array(n));
async function derive(pass: string, s: Uint8Array<ArrayBuffer>) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: s, iterations: 600000, hash: "SHA-256" },
    k,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function seal(v: Vault, key: CryptoKey) {
  const iv = rng(12);
  const body = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(JSON.stringify(parseVault(v))),
  );
  return { body, iv };
}
async function unseal(
  key: CryptoKey,
  iv: Uint8Array<ArrayBuffer>,
  body: ArrayBuffer,
) {
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, body);
  return parseVault(JSON.parse(new TextDecoder().decode(data)));
}
export async function load(pass?: string) {
  const env = await read<Envelope>("master");
  if (!env) {
    active = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    rev = 0;
    salt = undefined;
    return blank();
  }
  if (env.salt && !pass) return null;
  const key = env.salt ? await derive(pass!, env.salt) : env.key!;
  const vault = await unseal(key, env.iv, env.body);
  active = key;
  salt = env.salt;
  rev = env.rev;
  return vault;
}
let pending = Promise.resolve();
export function save(v: Vault, newPass?: string) {
  const task = pending.then(async () => {
    let key = active,
      s = salt;
    if (newPass) {
      s = rng(16);
      key = await derive(newPass, s);
    }
    if (!key) throw Error("Locked");
    const env = {
      ...(await seal(v, key)),
      key: s ? undefined : key,
      salt: s,
      rev: rev + 1,
    };
    const conn = await db();
    await new Promise<void>((ok, no) => {
      const tx = conn.transaction("vault", "readwrite");
      const store = tx.objectStore("vault");
      const check = store.get("master");
      check.onsuccess = () => {
        if ((check.result?.rev || 0) !== rev) {
          tx.abort();
          return;
        }
        store.put(env, "master");
      };
      tx.oncomplete = () => ok();
      tx.onabort = () =>
        no(
          Error(
            "Storage changed in another tab or is full. Export a backup before reloading.",
          ),
        );
      conn.close();
    });
    rev++;
    active = key;
    salt = s;
  });
  pending = task.catch(() => {});
  return task;
}
export function protectedByPassword() {
  return !!salt;
}
export async function waitForSave() {
  await pending;
}
export async function backup(v: Vault, pass: string) {
  const s = rng(16),
    key = await derive(pass, s);
  const { iv, body } = await seal(v, key);
  return JSON.stringify({
    format: "jobassistant-1",
    salt: [...s],
    iv: [...iv],
    body: Array.from(new Uint8Array(body)),
  });
}
export async function restore(text: string, pass: string) {
  const env = JSON.parse(text);
  if (
    env.format !== "jobassistant-1" ||
    env.salt?.length !== 16 ||
    env.iv?.length !== 12 ||
    !Array.isArray(env.body)
  )
    throw Error();
  return unseal(
    await derive(pass, new Uint8Array(env.salt)),
    new Uint8Array(env.iv),
    new Uint8Array(env.body).buffer,
  );
}
export function download(body: string, name: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
