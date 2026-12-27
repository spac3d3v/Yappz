(() => {
  const THEMES = [
    ["auto", "Auto"],
    ["winter", "Winter", "#2f7fc9"],
    ["spring", "Spring", "#c2557a"],
    ["summer", "Summer", "#c96a1f"],
    ["autumn", "Autumn", "#b5522a"],
    ["space", "Space", "#7a5cc9"],
  ];
  const TONES = [
    ["Light", "#ffffff", "#f1eff5", "#e6e3ed", "#d8d4e1", "#1c1924", "#5d5869", "#e9e6ef"],
    ["Dusk", "#3a3644", "#322e3b", "#484354", "#575165", "#f6f4fa", "#bdb7ca", "#26232d"],
    ["Dark", "#222028", "#1b1a21", "#302d39", "#3d3948", "#f4f2f8", "#a9a4b6", "#121116"],
    ["Black", "#0a090c", "#111014", "#1d1b22", "#2b2833", "#f4f2f8", "#a19cad", "#000000"],
  ];
  const LAYOUT = [["theme", 3], ["tone", 2], ["msg", 1], ["art", 1], ["anim", 1]];
  const DEFAULT = { theme: 0, tone: 2, msg: 1, art: 0, anim: 0 };
  const KEY = "yappz-look";

  const encode = (l) => {
    let n = 0, shift = 0;
    for (const [k, bits] of LAYOUT) { n |= l[k] << shift; shift += bits; }
    return "Y3-" + n.toString(36).toUpperCase();
  };
  const decode = (code) => {
    const m = /^\s*Y3-([0-9a-z]{1,2})\s*$/i.exec(code || "");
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
    const [id, , accent] = themeFor(THEMES[look.theme][0]);
    const [tone, bg, side, raised, border, text, muted, desk] = TONES[look.tone];
    const root = document.documentElement;
    const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",");
    const light = tone === "Light";
    const shade = light ? "rgba(28,25,36," : "rgba(255,255,255,";
    const vars = {
      "--primary": accent, "--primary-hover": "color-mix(in srgb," + accent + " 88%,white)", "--primary-active": "color-mix(in srgb," + accent + " 80%,black)",
      "--primary-soft": "color-mix(in srgb," + accent + " 18%,transparent)", "--primary-soft-hover": "color-mix(in srgb," + accent + " 28%,transparent)",
      "--text-link": "color-mix(in srgb," + accent + " 55%," + text + ")",
      "--bg-primary": bg, "--channels": bg, "--chat": bg, "--bg-secondary": side, "--sidebar": side, "--sidebar-hover": raised,
      "--bg-tertiary": raised, "--bg-elevated": raised, "--bg-modifier-selected": raised, "--border-subtle": border, "--border-strong": border,
      "--bg-modifier-hover": shade + "0.05)", "--bg-modifier-active": shade + "0.1)", "--divider": shade + "0.08)",
      "--text-normal": text, "--text-muted": muted, "--text-faint": muted,
      "--interactive-normal": muted, "--interactive-hover": text, "--interactive-active": text,
      "--desk": desk, "--veil": "rgba(" + rgb + ",0.82)",
      "--scene": look.art ? 'url("' + art(id + ".webp") + '")' : "none",
      "--particles": look.anim ? 'url("' + art(id + "-fx.svg") + '")' : "none",
    };
    for (const k in vars) root.style.setProperty(k, vars[k]);
    root.style.colorScheme = light ? "light" : "dark";
    Object.assign(root.dataset, { season: id, msg: String(look.msg), tone: tone.toLowerCase() });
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
      '<div class="settings-section"><h2>How dark</h2><div class="chips tones">' + TONES.map((t, i) => choice("tone", i, '<i style="background:' + t[1] + '"></i>' + t[0])).join("") + "</div></div>" +
      '<div class="settings-section"><h2>Season</h2><p>Auto follows the date.</p><div class="scenes">' +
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
