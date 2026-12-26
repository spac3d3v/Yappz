// Sounds, notification cards, cosmetics and looking people up by username.
window.addEventListener("yappz:ready", async () => {
  const A = window.App;
  const { state, run, toast, must, ask, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;

  // ---------- sounds (made in the browser, no files) ----------
  let audio;
  const TONES = { message: [660, 880], send: [520], friend: [523, 659, 784], announce: [784, 988], danger: [220, 165], ring: [740, 587, 740, 587] };
  function play(name) {
    if (state.settings.prefs.sounds === false || !window.AudioContext) return;
    audio ||= new AudioContext();
    if (audio.state !== "running") return audio.resume().catch(() => {});
    TONES[name].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.11;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(name === "send" ? 0.05 : 0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 0.18);
    });
  }
  // browsers only allow sound after the first tap or key press
  ["pointerdown", "keydown"].forEach((e) => document.addEventListener(e, () => { audio ||= window.AudioContext && new AudioContext(); audio?.resume(); }, { once: true }));
  A.play = play;

  // ---------- notification cards ----------
  function card(title, text, onClick) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "notif";
    el.innerHTML = "<strong>" + esc(title) + "</strong><span>" + esc(text) + "</span>";
    el.onclick = () => { el.remove(); onClick?.(); };
    $("#notifs").append(el);
    while ($("#notifs").children.length > 3) $("#notifs").firstChild.remove();
    setTimeout(() => el.remove(), 6000);
  }
  const desktop = (title, body) => {
    if (document.hidden && state.settings.prefs.desktop_notifications && state.presence !== "dnd" && window.Notification?.permission === "granted") new Notification(title, { body });
  };

  window.addEventListener("yappz:message", ({ detail: m }) => {
    if (m.recipient_id !== uid || state.presence === "dnd") return;
    play("message");
    const viewing = state.dm === m.sender_id && $("#page-dm").classList.contains("active") && !document.hidden;
    const text = /^yappz-/.test(m.content) ? "Sent a picture" : m.content.slice(0, 80);
    if (!viewing) card(A.byId(m.sender_id)?.display_name || "New message", text, () => A.openDm(m.sender_id));
  });
  window.addEventListener("yappz:sent", () => play("send"));

  let requests = null;
  window.addEventListener("yappz:social", () => {
    const now = state.social.filter((s) => s.relation === "incoming");
    if (requests) for (const r of now) if (!requests.has(r.id)) {
      play("friend");
      card("Friend request", r.display_name + " wants to be friends", () => document.querySelector('[data-tab="pending"]').click());
      desktop("Friend request", r.display_name);
    }
    requests = new Set(now.map((r) => r.id));
  });

  let ringing;
  window.addEventListener("yappz:ring", ({ detail }) => {
    clearInterval(ringing);
    if (!detail) return;
    play("ring");
    ringing = setInterval(() => play("ring"), 2000);
    desktop("Incoming call", detail);
  });

  const soundToggle = $("#soundToggle");
  const paint = () => soundToggle.classList.toggle("on", state.settings.prefs.sounds !== false);
  soundToggle.onclick = async () => {
    await A.savePref("sounds", state.settings.prefs.sounds === false);
    paint();
    play("announce");
  };
  paint();

  // ---------- cosmetics: assets/cosmetics/cosmetics.json plus approved community ones ----------
  const sheet = document.createElement("style");
  document.head.append(sheet);
  let builtin, all, set = "";
  const src = (item) => item.url || (/^[\w-]+\/[\w-]+\.(svg|webp|png|gif)$/.test(item.img) ? "assets/cosmetics/" + item.img : "");
  const rule = {
    frame: (id, u) => ".frame-" + id + "{position:relative}.frame-" + id + '::after{content:"";position:absolute;left:0;top:0;width:100%;aspect-ratio:1;transform:scale(1.46);pointer-events:none;background:url("' + u + '") center/contain no-repeat}',
    badge: (id, u) => ".cb-" + id + '::after{content:"";display:inline-block;width:1.1em;height:1.1em;margin-left:4px;vertical-align:-0.18em;background:url("' + u + '") center/contain no-repeat}',
    banner: (id, u) => ".banner.banner-" + id + '{background:url("' + u + '") center/cover}'
  };
  const preview = {
    frame: (item) => '<span class="pic"><img alt="" src="' + esc(A.avatarUrl(state.me.avatar_path)) + '" />' + (item ? '<img class="over" loading="lazy" alt="" src="' + esc(src(item)) + '" />' : "") + "</span>",
    badge: (item) => item ? '<img class="icon" loading="lazy" alt="" src="' + esc(src(item)) + '" />' : '<span class="icon"></span>',
    banner: (item) => item ? '<img class="banner" loading="lazy" alt="" src="' + esc(src(item)) + '" />' : '<span class="banner"></span>'
  };
  function draw() {
    const mine = state.me.cosmetics || {};
    const face = $("#previewAvatar").parentElement;
    face.className = "big-avatar frame-" + (mine.frame || "");
    face.closest(".avatar-area").previousElementSibling.className = "banner banner-" + (mine.banner || "");
    $("#previewDisplay").className = "display-name cb-" + (mine.badge || "");
    const sets = [...new Set(Object.values(all.frame).map((i) => i.set))];
    set ||= all.frame[mine.frame]?.set || sets[0];
    $("#cosmeticPickers").innerHTML = [["frame", "Avatar frame"], ["badge", "Name badge"], ["banner", "Banner"]].map(([type, label]) =>
      '<div class="pick-label">' + label + "</div>" +
      (type === "frame" ? '<select id="frameSet" aria-label="Frame set">' + sets.map((n) => "<option" + (n === set ? " selected" : "") + ">" + esc(n) + "</option>").join("") + "</select>" : "") +
      '<div class="tiles">' +
      [["", { name: "None" }], ...Object.entries(all[type] || {}).filter(([id, item]) => /^\w+$/.test(id) && (type !== "frame" || item.set === set))].map(([id, item]) =>
        '<button type="button" data-cos="' + type + '" data-id="' + id + '" aria-pressed="' + ((mine[type] || "") === id) + '">' + preview[type](id ? item : null) + esc(item.name) + "</button>").join("") +
      "</div>").join("");
  }
  async function loadCosmetics() {
    builtin ||= await (await fetch("assets/cosmetics/cosmetics.json", { cache: "no-cache" })).json();
    all = structuredClone(builtin);
    const { data } = await sb.from("custom_cosmetics").select("id, kind, name, path").eq("status", "approved").order("id").limit(200);
    for (const c of Array.isArray(data) ? data : []) all[c.kind]["u" + c.id] = { name: c.name, set: "Community", url: sb.storage.from("cosmetics").getPublicUrl(c.path).data.publicUrl };
    sheet.textContent = Object.entries(all).flatMap(([type, items]) =>
      Object.entries(items).filter(([id, item]) => /^\w+$/.test(id) && src(item)).map(([id, item]) => rule[type]?.(id, src(item).replace(/["\\\n]/g, "")))).join("\n");
    draw();
  }
  $("#cosmeticPickers").onchange = (e) => { if (e.target.id === "frameSet") { set = e.target.value; draw(); } };
  $("#cosmeticPickers").onclick = async (e) => {
    const btn = e.target.closest("[data-cos]");
    if (!btn) return;
    await A.saveProfile({ cosmetics: { ...state.me.cosmetics, [btn.dataset.cos]: btn.dataset.id } });
    await A.refresh();
    draw();
    toast("Saved.");
    window.dispatchEvent(new Event("yappz:quest"));
  };
  window.addEventListener("yappz:cosmetics", loadCosmetics);
  loadCosmetics().catch(() => { $("#cosmeticPickers").textContent = "Cosmetics could not be loaded."; });

  // ---------- look up a username ----------
  async function lookup(name) {
    const p = await run(sb.rpc("view_profile", { name }));
    if (!p) return toast("No one found with that username.");
    const { data: won } = await sb.from("user_badges").select("badge").eq("user_id", p.id);
    const friend = A.byId(p.id)?.relation === "friend";
    ask({
      title: "@" + p.username,
      html: '<div class="card-view"><div class="banner banner-' + esc(p.cosmetics?.banner || "") + '"></div><div class="frame-' + esc(p.cosmetics?.frame || "") + ' pic"><img alt="" src="' + esc(A.avatarUrl(p.avatar_path)) + '" /></div>' +
        '<h3><span class="cb-' + esc(p.cosmetics?.badge || "") + '">' + esc(p.display_name) + "</span>" + (p.rank ? ' <span class="chip" style="color:' + esc(p.rank.color) + '">' + esc(p.rank.icon + " " + p.rank.name) + "</span>" : "") +
        (p.role ? ' <span class="chip">' + esc(p.role) + "</span>" : "") + "</h3><p>" + esc(p.pronouns) + "</p><p>" + esc(p.bio || "No bio set.") +
        "</p><div class=\"medals\">" + (A.badges?.((Array.isArray(won) ? won : []).map((b) => b.badge)) || "") + "</div><p>Member since " + new Date(p.created_at).toLocaleDateString("en-GB") + "</p></div>",
      submit: p.id === uid || friend ? "Close" : "Add friend",
      onSubmit: async () => {
        if (p.id === uid || friend) return;
        await must(sb.rpc("send_friend_request", { target_username: p.username, note: "" }));
        toast("Friend request sent.");
        await A.refresh();
      }
    });
  }
  A.lookup = lookup;
  $("#lookupForm").onsubmit = (e) => { e.preventDefault(); const v = $("#lookupName").value.trim(); if (v) lookup(v); };
});
