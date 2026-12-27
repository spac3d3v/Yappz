(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const KEY = "yappz-a11y";
  const FLAGS = { big: 1, bold: 2, contrast: 4, calm: 8, suggest: 16, pad: 32 };
  const DEFAULT = FLAGS.suggest | FLAGS.pad;

  const read = () => {
    try {
      const saved = localStorage.getItem(KEY);
      return saved === null ? DEFAULT : Number(saved) & 63;
    } catch {
      return DEFAULT;
    }
  };
  let bits = read();
  const has = (name) => (bits & FLAGS[name]) !== 0;

  function apply() {
    for (const name of Object.keys(FLAGS)) document.documentElement.toggleAttribute("data-" + name, has(name));
    for (const el of $$("[data-a11y]")) {
      el.classList.toggle("on", has(el.dataset.a11y));
      el.setAttribute("aria-checked", has(el.dataset.a11y));
    }
  }

  window.YappzCrop = async (file, [width, height], round) => {
    const image = await createImageBitmap(file);
    const dialog = document.createElement("dialog");
    dialog.className = "dialog cropper";
    dialog.innerHTML =
      '<h2>Position your picture</h2><p>Drag to move it. Use the slider to zoom.</p><canvas tabindex="0" aria-label="Crop preview. Arrow keys move the picture."></canvas>' +
      '<label>Zoom <input type="range" min="1" max="4" step="0.01" value="1" /></label><div class="dialog-actions"><button type="button" class="btn secondary" data-centre>Centre</button>' +
      '<button type="button" class="btn secondary" data-cancel>Cancel</button><button type="button" class="btn" data-ok>Use picture</button></div>';
    document.body.append(dialog);
    const canvas = dialog.querySelector("canvas");
    const zoom = dialog.querySelector("input");
    canvas.width = width;
    canvas.height = height;
    canvas.classList.toggle("round", round);
    let x = 0, y = 0, last = null;

    const draw = () => {
      const scale = Math.max(width / image.width, height / image.height) * Number(zoom.value);
      const w = image.width * scale, h = image.height * scale;
      const limitX = (w - width) / 2, limitY = (h - height) / 2;
      x = Math.min(limitX, Math.max(-limitX, x));
      y = Math.min(limitY, Math.max(-limitY, y));
      const context = canvas.getContext("2d");
      context.clearRect(0, 0, width, height);
      context.drawImage(image, (width - w) / 2 + x, (height - h) / 2 + y, w, h);
    };
    zoom.oninput = draw;
    canvas.onpointerdown = (e) => { last = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointerup = () => (last = null);
    canvas.onpointermove = (e) => {
      if (!last) return;
      const ratio = width / canvas.clientWidth;
      x += (e.clientX - last[0]) * ratio;
      y += (e.clientY - last[1]) * ratio;
      last = [e.clientX, e.clientY];
      draw();
    };
    canvas.onkeydown = (e) => {
      const move = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
      if (!move) return;
      e.preventDefault();
      x += move[0];
      y += move[1];
      draw();
    };
    draw();
    dialog.showModal();

    return new Promise((resolve) => {
      let result = null;
      dialog.onclose = () => { dialog.remove(); resolve(result); };
      dialog.querySelector("[data-centre]").onclick = () => { x = y = 0; draw(); };
      dialog.querySelector("[data-cancel]").onclick = () => dialog.close();
      dialog.querySelector("[data-ok]").onclick = () =>
        canvas.toBlob((blob) => { result = blob; dialog.close(); }, "image/webp", 0.85);
    });
  };

  const COMMON = ("about after again also always another anyone awesome back because been before being better birthday brilliant call " +
    "come could definitely different doing done everyone everything favourite finally friend from game games going good great " +
    "happy have hello here homework hope just know later laugh little look love maybe message minute more morning need never " +
    "next night nothing one only other people phone picture play playing please pretty probably really right school send " +
    "should some someone something soon sorry sounds still sure take talk tell thank thanks that their then there these they " +
    "thing think this thought time today tomorrow tonight tried turn video wait want watch week weekend well were what when " +
    "where which while will with work would yeah yesterday your").split(" ");

  function suggestions() {
    const input = $("#messageInput"), bar = $("#suggestBar");
    const part = input.value.slice(0, input.selectionStart).match(/[\p{L}']{2,}$/u)?.[0].toLowerCase();
    let words = [];
    if (part && has("suggest")) {
      const chat = window.App?.state.messages.flatMap((m) => m.content.startsWith("yappz-") ? [] : m.content.toLowerCase().match(/[\p{L}']{4,}/gu) || []) || [];
      words = [...new Set([...chat.reverse(), ...COMMON])].filter((w) => w !== part && w.startsWith(part)).slice(0, 3);
    }
    bar.hidden = !words.length;
    bar.replaceChildren(...words.map((word) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = word;
      button.onclick = () => {
        input.setRangeText(word + " ", input.selectionStart - part.length, input.selectionStart, "end");
        input.focus();
        input.dispatchEvent(new Event("input"));
      };
      return button;
    }));
  }

  function grow() {
    const input = $("#messageInput");
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight + 2, 160) + "px";
  }

  let held = {}, polling = false;
  const focusable = () => $$("button, a[href], input, textarea, select, [tabindex='0'], .dm-item, .nav-item").filter((el) => {
    const scope = $("dialog[open]") || $(".profile-modal.open") || $("#settingsOverlay.open") || document.body;
    return scope.contains(el) && !el.disabled && el.offsetParent !== null && el.getClientRects().length;
  });
  function move(dx, dy) {
    const items = focusable(), current = document.activeElement;
    if (!items.includes(current)) return items[0]?.focus();
    const from = current.getBoundingClientRect();
    let best, score = Infinity;
    for (const el of items) {
      if (el === current) continue;
      const to = el.getBoundingClientRect();
      const x = to.x + to.width / 2 - from.x - from.width / 2;
      const y = to.y + to.height / 2 - from.y - from.height / 2;
      const along = x * dx + y * dy;
      if (along <= 1) continue;
      const value = along + Math.abs(x * dy - y * dx) * 2.5;
      if (value < score) { score = value; best = el; }
    }
    best?.focus();
    best?.scrollIntoView({ block: "nearest" });
  }
  function poll() {
    const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (!pad || !has("pad")) { polling = false; return; }
    const now = {
      up: pad.buttons[12]?.pressed || pad.axes[1] < -0.6,
      down: pad.buttons[13]?.pressed || pad.axes[1] > 0.6,
      left: pad.buttons[14]?.pressed || pad.axes[0] < -0.6,
      right: pad.buttons[15]?.pressed || pad.axes[0] > 0.6,
      select: pad.buttons[0]?.pressed,
      back: pad.buttons[1]?.pressed
    };
    const pressed = (name) => now[name] && !held[name];
    if (pressed("up")) move(0, -1);
    if (pressed("down")) move(0, 1);
    if (pressed("left")) move(-1, 0);
    if (pressed("right")) move(1, 0);
    if (pressed("select")) document.activeElement?.click();
    if (pressed("back")) {
      const dialog = $("dialog[open]");
      if (dialog) dialog.close();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
    held = now;
    requestAnimationFrame(poll);
  }
  const startPad = () => { if (!polling) { polling = true; poll(); } };
  addEventListener("gamepadconnected", startPad);

  const localKeys = () => {
    try { return Object.keys(localStorage).filter((k) => k.startsWith("yappz-")); } catch { return []; }
  };
  function listLocal() {
    const names = { "yappz-a11y": "Accessibility choices", "yappz-look": "Season and darkness", "yappz-theme": "Colour theme", "yappz-gifs": "Recently sent GIF links" };
    $("#localList").replaceChildren(...localKeys().map((key) => {
      const row = document.createElement("div");
      row.className = "settings-row";
      row.textContent = names[key] || (key.startsWith("yappz-seen-") ? "Last announcement seen" : key);
      return row;
    }));
  }

  apply();
  addEventListener("yappz:ready", () => {
    const { state, run, toast } = window.App;
    apply();
    for (const el of $$("[data-a11y]")) el.onclick = () => {
      bits ^= FLAGS[el.dataset.a11y];
      try { localStorage.setItem(KEY, String(bits)); } catch {}
      apply();
      startPad();
    };

    const input = $("#messageInput");
    input.addEventListener("input", () => { grow(); suggestions(); });
    addEventListener("yappz:chat", () => { grow(); suggestions(); });

    $('[data-setting="data"]').addEventListener("click", listLocal);
    $("#clearLocal").onclick = () => {
      for (const key of localKeys()) localStorage.removeItem(key);
      location.reload();
    };
    $("#exportData").onclick = () => {
      const data = { email: state.email, profile: state.me, settings: state.settings, standing: state.standing };
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      Object.assign(document.createElement("a"), { href: url, download: "my-yappz-data.json" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    };

    let timer;
    async function earn() {
      if (document.hidden) return;
      const { data, error } = await sb.rpc("earn");
      if (error) {
        if (error.code === "PGRST202") clearInterval(timer);
        return;
      }
      $("#wallet").hidden = false;
      $("#gamCount").textContent = data.yapygams;
      $("#gemCount").textContent = data.gems;
    }
    timer = setInterval(earn, 60000);
    earn();
    startPad();
  });
})();
