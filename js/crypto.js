// End-to-end encryption for direct messages, done with the browser's own WebCrypto.
// Private keys never leave this device unencrypted. The server only holds a copy locked with the recovery code.
(() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ0123456789";

  const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map((n) => ALPHABET[n % 32]).join("").match(/.{4}/g).join("-");
  const clean = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");

  async function derive(code, salt) {
    const base = await crypto.subtle.importKey("raw", enc.encode(clean(code)), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 310000 }, base, 256);
  }
  // proves you hold the code (for password reset) without revealing what unlocks your messages
  const verifier = async (code) => [...new Uint8Array(await derive(code, "yappz-reset"))]
    .map((n) => n.toString(16).padStart(2, "0")).join("");
  const lock = async (code, salt) => crypto.subtle.importKey("raw", await derive(code, "yappz-wrap:" + salt), "AES-GCM", false, ["encrypt", "decrypt"]);
  const usable = (jwk) => crypto.subtle.importKey("jwk", jwk, curve, false, ["deriveKey"]);

  // ----- this device's copy, stored as a non-extractable key -----
  const db = () => new Promise((ok, no) => {
    const r = indexedDB.open("yappz-keys", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("keys");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  async function store(mode, fn) {
    const d = await db();
    return new Promise((ok, no) => {
      const req = fn(d.transaction("keys", mode).objectStore("keys"));
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
    });
  }

  let mine = null, myPublic = null;
  const shared = new Map();
  async function pairKey(theirs) {
    const id = theirs.x + theirs.y;
    if (!shared.has(id)) {
      const pub = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: theirs.x, y: theirs.y }, curve, false, []);
      shared.set(id, await crypto.subtle.deriveKey({ name: "ECDH", public: pub }, mine, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    }
    return shared.get(id);
  }

  window.YappzCrypto = {
    newCode,
    verifier,
    get ready() { return !!mine; },
    get publicKey() { return myPublic; },

    async load(uid, publicKey) {
      const saved = await store("readonly", (s) => s.get(uid)).catch(() => null);
      if (saved && publicKey && saved.x === publicKey.x && saved.y === publicKey.y) { mine = saved.key; myPublic = publicKey; }
      return !!mine;
    },
    // Make a new key pair. Returns what the server should keep.
    async create(uid, code) {
      const pair = await crypto.subtle.generateKey(curve, true, ["deriveKey"]);
      const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lock(code, salt), enc.encode(JSON.stringify(jwk)));
      const pub = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
      const server = { public_key: pub, wrapped: b64(wrapped), salt, iv: b64(iv), verifier: await verifier(code) };
      return { server, async keep() { mine = await usable(jwk); myPublic = pub; shared.clear(); await store("readwrite", (s) => s.put({ key: mine, x: pub.x, y: pub.y }, uid)); } };
    },
    // Unlock the server copy with the recovery code. Throws if the code is wrong.
    async restore(uid, code, row, publicKey) {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(row.iv) }, await lock(code, row.salt), bytes(row.wrapped));
      mine = await usable(JSON.parse(dec.decode(plain)));
      myPublic = publicKey;
      shared.clear();
      await store("readwrite", (s) => s.put({ key: mine, x: publicKey.x, y: publicKey.y }, uid));
    },

    // "e2:" + iv + ":" + data. Sender and recipient ids are bound in, so a message can't be moved to another chat.
    async seal(text, theirs, from, to) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(from + ">" + to) }, await pairKey(theirs), enc.encode(text));
      return "e2:" + b64(iv) + ":" + b64(data);
    },
    async open(content, theirs, from, to) {
      const [, iv, data] = content.split(":");
      return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv), additionalData: enc.encode(from + ">" + to) }, await pairKey(theirs), bytes(data)));
    },
    async safetyNumber(theirs) {
      const both = [myPublic.x + myPublic.y, theirs.x + theirs.y].sort().join("|");
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(both)));
      return [0, 1, 2, 3, 4, 5].map((i) => String(((hash[i * 3] << 16) | (hash[i * 3 + 1] << 8) | hash[i * 3 + 2]) % 100000).padStart(5, "0")).join(" ");
    },
  };
})();
