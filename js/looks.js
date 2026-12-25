// Site appearance. The whole choice is packed into bits and kept in this browser as a short code.
(() => {
  // name, accent, second accent, background, sidebar, raised, border
  const THEMES = [
    ["Yappz", "#8b5cf6", "#6366f1", "#1e1a24", "#16131b", "#2b2636", "#3d364d"],
    ["Blurple", "#5865f2", "#8b5cf6", "#1e1f2b", "#171823", "#2a2c3d", "#3a3d55"],
    ["Emerald", "#22a565", "#0ea5a4", "#17211d", "#101915", "#22302a", "#32473d"],
    ["Rose", "#eb459e", "#f43f5e", "#241a21", "#1b1319", "#352531", "#4c3546"],
    ["Aurora", "#14b8a6", "#8b5cf6", "#141f28", "#0e171f", "#1f303c", "#2d4555"],
    ["Sunset", "#f97316", "#ec4899", "#251a1c", "#1c1214", "#37262a", "#503639"],
    ["Ocean", "#0ea5e9", "#2563eb", "#111c2b", "#0b1420", "#1b2b41", "#29405f"],
    ["Lava", "#ef4444", "#f59e0b", "#221616", "#190f0f", "#342121", "#4d2f2f"],
    ["Candy", "#d946ef", "#38bdf8", "#211a2b", "#181221", "#31263f", "#473759"],
    ["Black", "#a78bfa", "#38bdf8", "#000000", "#050507", "#141418", "#26262e"],
    ["Christmas", "#dc2626", "#16a34a", "#17201b", "#101713", "#243029", "#34463b"],
    ["Slate", "#64748b", "#475569", "#1b1e24", "#14161b", "#292e37", "#3b424f"],
  ];
  const OPTIONS = {
    fx: ["None", "Glow", "Stars", "Snow", "Grid"],
    msg: ["Flat", "Bubbles"],
    corner: ["Round", "Square", "Extra round"],
    font: ["Default", "Friendly", "Serif", "Mono"],
  };
  const LABELS = { fx: "Background", msg: "Messages", corner: "Corners", font: "Font" };
  // [field, number of bits]
  const LAYOUT = [["theme", 4], ["fx", 3], ["msg", 1], ["corner", 2], ["font", 2], ["anim", 1], ["custom", 1], ["a", 24], ["b", 24]];
  const DEFAULT = { theme: 0, fx: 1, msg: 0, corner: 0, font: 0, anim: 1, custom: 0, a: 0x8b5cf6, b: 0x6366f1 };
  const KEY = "yappz-look";

  const encode = (look) => {
    let n = 0n, shift = 0n;
    for (const [k, bits] of LAYOUT) { n |= BigInt(look[k]) << shift; shift += BigInt(bits); }
    let out = "";
    do { out = (n % 36n).toString(36) + out; n /= 36n; } while (n);
    return "YZ-" + out.toUpperCase();
  };
  const decode = (code) => {
    const m = /^\s*YZ-([0-9a-z]{1,13})\s*$/i.exec(code || "");
    if (!m) return null;
    let n = 0n;
    for (const c of m[1].toLowerCase()) n = n * 36n + BigInt(parseInt(c, 36));
    const look = {};
    for (const [k, bits] of LAYOUT) { look[k] = Number(n & ((1n << BigInt(bits)) - 1n)); n >>= BigInt(bits); }
    const limit = { theme: THEMES.length, ...Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v.length])) };
    for (const k in limit) if (look[k] >= limit[k]) look[k] = 0;
    return look;
  };

  let look;
  try {
    look = decode(localStorage.getItem(KEY));
    // keep the colour people picked before this existed
    if (!look) look = { ...DEFAULT, theme: { blue: 1, green: 2, rose: 3 }[localStorage.getItem("yappz-theme")] || 0 };
  } catch { look = { ...DEFAULT }; }

  const hex = (n) => "#" + n.toString(16).padStart(6, "0");
  const rgba = (h, a) => "rgba(" + [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",") + "," + a + ")";
  function apply() {
    const [, c1, c2, bg, side, raised, border] = THEMES[look.theme];
    const a = look.custom ? hex(look.a) : c1, b = look.custom ? hex(look.b) : c2;
    const root = document.documentElement;
    const vars = {
      "--primary": a, "--primary-2": b, "--primary-hover": "color-mix(in srgb," + a + " 78%,white)", "--primary-active": "color-mix(in srgb," + a + " 82%,black)",
      "--primary-soft": rgba(a, 0.18), "--primary-soft-hover": rgba(a, 0.28), "--bg-modifier-selected": rgba(a, 0.16), "--text-link": "color-mix(in srgb," + a + " 45%,white)",
      "--grad": "linear-gradient(135deg," + a + "," + b + ")", "--glow-a": rgba(a, 0.22), "--glow-b": rgba(b, 0.2),
      "--bg-primary": bg, "--channels": bg, "--chat": bg, "--bg-secondary": side, "--sidebar": side, "--sidebar-hover": raised,
      "--bg-tertiary": raised, "--bg-elevated": raised, "--border-subtle": border, "--border-strong": border,
    };
    for (const k in vars) root.style.setProperty(k, vars[k]);
    Object.assign(root.dataset, { fx: OPTIONS.fx[look.fx].toLowerCase(), msg: String(look.msg), corner: String(look.corner), font: String(look.font), anim: String(look.anim) });
  }
  function set(change) {
    Object.assign(look, change);
    apply();
    try { localStorage.setItem(KEY, encode(look)); } catch {}
    paint();
  }

  function paint() {
    const box = document.getElementById("studio");
    if (!box) return;
    const chips = (k) => '<div class="settings-section"><h2>' + LABELS[k] + '</h2><div class="chips">' +
      OPTIONS[k].map((name, i) => '<button type="button" data-k="' + k + '" data-v="' + i + '" aria-pressed="' + (look[k] === i) + '">' + name + "</button>").join("") + "</div></div>";
    box.innerHTML =
      '<div class="settings-section"><h2>Theme</h2><div class="tiles">' +
      THEMES.map(([name, a, b, bg], i) => '<button type="button" data-k="theme" data-v="' + i + '" aria-pressed="' + (!look.custom && look.theme === i) + '">' +
        '<i style="background:linear-gradient(135deg,' + a + "," + b + " 55%," + bg + ' 56%)"></i>' + name + "</button>").join("") + "</div></div>" +
      '<div class="settings-section"><h2>Your own gradient</h2><div class="chips">' +
      '<input type="color" data-color="a" aria-label="First colour" value="' + (look.custom ? hex(look.a) : THEMES[look.theme][1]) + '" />' +
      '<input type="color" data-color="b" aria-label="Second colour" value="' + (look.custom ? hex(look.b) : THEMES[look.theme][2]) + '" />' +
      '<span class="swatch"></span></div></div>' +
      chips("fx") + chips("msg") + chips("corner") + chips("font") +
      '<div class="settings-section"><h2>Extras</h2><div class="chips">' +
      '<button type="button" data-k="anim" data-v="' + (look.anim ? 0 : 1) + '" aria-pressed="' + !!look.anim + '">Moving background</button>' +
      '<button type="button" data-do="random">Surprise me</button><button type="button" data-do="reset">Reset</button></div></div>' +
      '<div class="settings-section"><h2>Your look code</h2><p>Saved in this browser. Copy it to use the same look somewhere else.</p>' +
      '<div class="chips"><input id="lookCode" spellcheck="false" aria-label="Look code" maxlength="20" value="' + encode(look) + '" />' +
      '<button type="button" data-do="copy">Copy</button><button type="button" data-do="load">Use code</button></div><p id="lookMsg" role="status"></p></div>';
  }

  apply();
  addEventListener("storage", (e) => { if (e.key === KEY && decode(e.newValue)) { look = decode(e.newValue); apply(); paint(); } });
  addEventListener("DOMContentLoaded", () => {
    const box = document.getElementById("studio");
    if (!box) return;
    paint();
    box.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const { k, v, do: action } = btn.dataset;
      const say = (t) => { document.getElementById("lookMsg").textContent = t; };
      const pick = (n) => Math.floor(Math.random() * n);
      if (k) set({ [k]: Number(v), ...(k === "theme" ? { custom: 0 } : {}) });
      else if (action === "random") set({ theme: pick(THEMES.length), fx: pick(OPTIONS.fx.length), msg: pick(2), corner: pick(3), font: pick(2), custom: 0 });
      else if (action === "reset") set({ ...DEFAULT });
      else if (action === "copy") navigator.clipboard?.writeText(encode(look)).then(() => say("Copied."), () => say("Select the code and copy it."));
      else if (action === "load") {
        const next = decode(document.getElementById("lookCode").value);
        if (next) set(next); else say("That code isn't valid.");
      }
    });
    box.addEventListener("change", (e) => {
      const key = e.target.dataset.color;
      if (!key) return;
      const other = key === "a" ? "b" : "a";
      const current = parseInt(box.querySelector('[data-color="' + other + '"]').value.slice(1), 16);
      set({ custom: 1, [key]: parseInt(e.target.value.slice(1), 16), [other]: current });
    });
  });
})();
