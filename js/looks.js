// Season themes. The choice is packed into bits and kept in this browser as a short code.
(() => {
  // id, name, accent, background, sidebar, raised, border
  const THEMES = [
    ["auto", "Auto"],
    ["space", "Space", "#6e7bf2", "#0c0f1c", "#090b15", "#171b2e", "#262b45"],
    ["winter", "Winter", "#4a9fe0", "#111b2e", "#0d1524", "#1b2942", "#2c3e5e"],
    ["spring", "Spring", "#d9668f", "#161f26", "#10171d", "#222f37", "#33454f"],
    ["summer", "Summer", "#e0823d", "#131c2d", "#0e1523", "#1f2a40", "#31405c"],
    ["autumn", "Autumn", "#cf6a32", "#1d1518", "#161012", "#2b2023", "#423034"],
  ];
  // [field, number of bits]
  const LAYOUT = [["theme", 3], ["msg", 1], ["art", 1], ["anim", 1]];
  const DEFAULT = { theme: 0, msg: 0, art: 1, anim: 1 };
  const KEY = "yappz-season";

  const encode = (l) => {
    let n = 0, shift = 0;
    for (const [k, bits] of LAYOUT) { n |= l[k] << shift; shift += bits; }
    return "Y2-" + n.toString(36).toUpperCase();
  };
  const decode = (code) => {
    const m = /^\s*Y2-([0-9a-z]{1,2})\s*$/i.exec(code || "");
    if (!m) return null;
    let n = parseInt(m[1], 36);
    const l = {};
    for (const [k, bits] of LAYOUT) { l[k] = n & ((1 << bits) - 1); n >>= bits; }
    if (l.theme >= THEMES.length) l.theme = 0;
    return l;
  };

  let look;
  try { look = decode(localStorage.getItem(KEY)); } catch {}
  look ||= { ...DEFAULT };

  const seasonNow = () => ["winter", "spring", "summer", "autumn"][Math.floor(((new Date().getMonth() + 1) % 12) / 3)];
  const themeFor = (id) => THEMES.find((t) => t[0] === (id === "auto" ? seasonNow() : id));
  const art = (id) => new URL("assets/seasons/" + id, document.baseURI).href;
  function apply() {
    const [id, , accent, bg, side, raised, border] = themeFor(THEMES[look.theme][0]);
    const root = document.documentElement;
    const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",");
    const soft = "color-mix(in srgb," + accent + " 18%,transparent)";
    const vars = {
      "--primary": accent, "--primary-hover": "color-mix(in srgb," + accent + " 85%,white)", "--primary-active": "color-mix(in srgb," + accent + " 85%,black)",
      "--primary-soft": soft, "--primary-soft-hover": "color-mix(in srgb," + accent + " 28%,transparent)", "--bg-modifier-selected": raised,
      "--text-link": "color-mix(in srgb," + accent + " 50%,white)",
      "--bg-primary": bg, "--channels": bg, "--chat": bg, "--bg-secondary": side, "--sidebar": side, "--sidebar-hover": raised,
      "--bg-tertiary": raised, "--bg-elevated": raised, "--border-subtle": border, "--border-strong": border,
      "--veil": "rgba(" + rgb + ",0.7)",
      "--scene": look.art ? 'url("' + art(id + ".webp") + '")' : "none",
      "--particles": look.anim ? 'url("' + art(id + "-fx.svg") + '")' : "none",
    };
    for (const k in vars) root.style.setProperty(k, vars[k]);
    Object.assign(root.dataset, { season: id, msg: String(look.msg) });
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
    const choice = (k, v, label) => '<button type="button" data-k="' + k + '" data-v="' + v + '" aria-pressed="' + (look[k] === v) + '">' + label + "</button>";
    box.innerHTML =
      '<div class="settings-section"><h2>Season</h2><div class="scenes">' +
      THEMES.map(([id, name], i) => choice("theme", i, '<img alt="" loading="lazy" src="assets/cosmetics/banners/' + themeFor(id)[0] + '.webp" /><span>' + name + "</span>")).join("") + "</div></div>" +
      '<div class="settings-section"><h2>Messages</h2><div class="chips">' + choice("msg", 0, "Flat") + choice("msg", 1, "Bubbles") + "</div></div>" +
      '<div class="settings-section"><h2>Scenery</h2><div class="chips">' + choice("art", 1, "Picture on") + choice("art", 0, "Picture off") +
      choice("anim", 1, "Snow and leaves on") + choice("anim", 0, "Off") + "</div></div>" +
      '<div class="settings-section"><h2>Look code</h2><p>Saved in this browser. Copy it to use the same look on another device.</p>' +
      '<div class="chips"><input id="lookCode" spellcheck="false" aria-label="Look code" maxlength="8" value="' + encode(look) + '" />' +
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
      if (k) set({ [k]: Number(v) });
      else if (action === "copy") navigator.clipboard?.writeText(encode(look)).then(() => say("Copied."), () => say("Select the code and copy it."));
      else if (action === "load") {
        const next = decode(document.getElementById("lookCode").value);
        if (next) set(next); else say("That code isn't valid.");
      }
    });
  });
})();
