(async () => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const LOGO = "assets/Logo-P.png";
  const STATUS = { online: "Online", idle: "Idle", dnd: "Do Not Disturb", invisible: "Invisible", offline: "Offline" };
  const PAGES = {
    friends: ["fa-user-group", "Friends"],
    shop: ["fa-store", "Shop"],
    quests: ["fa-trophy", "Quests"],
    dm: ["fa-at", ""],
    space: ["fa-hashtag", ""]
  };
  const DEFAULT_PREFS = {
    scan: "safe", server_dms: true, desktop_notifications: false,
    unread_badge: true, chat_avatars: true, group_messages: true
  };

  const escapeHtml = (str) =>
    String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  const toLanding = () => location.replace("landing.html");

  const { data: { session } } = await sb.auth.getSession();
  if (!session) return toLanding();
  const aal = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.data?.nextLevel === "aal2" && aal.data.currentLevel !== "aal2") return toLanding();

  const uid = session.user.id;
  const state = {
    email: session.user.email,
    me: null, roles: {}, ranks: {}, looks: {}, settings: null, standing: null, presence: "online",
    social: [], keys: {}, messages: [], editing: null, picking: null, dm: null, profileOf: null,
    reveal: { email: false, phone: false },
    muted: false, deafened: false, limit: 50, loadingOlder: false
  };

  async function run(query) {
    const { data, error } = await query;
    if (error) {
      toast(error.message);
      throw error;
    }
    return data;
  }

  function toast(text) {
    const el = $("#toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 3500);
  }

  const identicon = (seed) => {
    let h = 2166136261;
    for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const color = "hsl(" + (h % 360) + ",55%,62%)";
    let cells = "";
    for (let x = 0; x < 3; x++) for (let y = 0; y < 5; y++) if ((h >>> (x * 5 + y)) & 1) {
      for (const col of new Set([x, 4 - x])) cells += '<rect x="' + (col + 1) + '" y="' + (y + 1) + '" width="1.02" height="1.02"/>';
    }
    return "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7"><rect width="7" height="7" fill="#1d2133"/><g fill="' + color + '">' + cells + "</g></svg>");
  };
  const avatarUrl = (path, seed) => (path ? sb.storage.from("avatars").getPublicUrl(path).data.publicUrl : seed ? identicon(seed) : LOGO);
  const friends = () => state.social.filter((s) => s.relation === "friend");
  const byId = (id) => state.social.find((s) => s.id === id);
  const prefs = () => ({ ...DEFAULT_PREFS, ...state.settings.prefs });

  async function saveProfile(patch) {
    state.me = await run(sb.from("profiles").update(patch).eq("id", uid).select().single());
    renderMe();
  }

  async function saveSettings(patch) {
    state.settings = await run(sb.from("user_settings").update(patch).eq("user_id", uid).select().single());
    renderSettings();
  }

  const savePref = (key, value) => saveSettings({ prefs: { ...state.settings.prefs, [key]: value } });

  const RANKS = { owner: ["fa-crown", "Owner"], admin: ["fa-shield-halved", "Admin"], mod: ["fa-gavel", "Moderator"] };
  function rankIcon(id) {
    const r = state.roles[id], k = state.ranks[id];
    const custom = k ? '<span class="rankchip" style="color:' + escapeHtml(k.color) + '" title="' + escapeHtml(k.name) + '">' + escapeHtml(k.icon) + "</span>" : "";
    return custom + (r ? '<i class="rank ' + r + " fa-solid " + RANKS[r][0] + '" title="' + RANKS[r][1] + '" aria-label="' + RANKS[r][1] + '"></i>' : "");
  }

  let rolesAt = 0;
  async function loadRoles(force) {
    if (!force && Date.now() - rolesAt < 300000) return;
    rolesAt = Date.now();
    const myRole = state.roles[uid];
    const data = await run(sb.from("user_roles").select("*"));
    state.roles = Object.fromEntries(data.map((r) => [r.user_id, r.role]));
    if (document.body.classList.contains("ready") && myRole !== state.roles[uid]) return location.reload();
    const given = await run(sb.from("user_ranks").select("user_id, ranks(name, icon, color)"));
    state.ranks = Object.fromEntries(given.map((g) => [g.user_id, g.ranks]));
    const looks = await run(sb.from("profiles").select("id, cosmetics, public_key"));
    state.looks = Object.fromEntries((Array.isArray(looks) ? looks : []).map((p) => [p.id, p.cosmetics || {}]));
    Object.assign(state.keys, Object.fromEntries((Array.isArray(looks) ? looks : []).filter((p) => p.public_key).map((p) => [p.id, p.public_key])));
  }

  const signed = new Map();
  async function showUploads() {
    for (const img of $$("#messageList img[data-file]:not([src])")) {
      const path = img.dataset.file;
      let hit = signed.get(path);
      if (!hit || Date.now() - hit.at > 3000000) {
        const { data } = await sb.storage.from("chat").createSignedUrl(path, 3600);
        if (!data) continue;
        signed.set(path, (hit = { url: data.signedUrl, at: Date.now() }));
      }
      img.src = hit.url;
    }
  }

  const STICKERS = ["hi", "gg", "lol", "nice", "wow", "brb", "love", "bye"];
  function messageBody(m) {
    const sticker = m.content.startsWith("yappz-gif:") && m.content.slice(10);
    if (STICKERS.includes(sticker)) return '<img class="sticker" src="assets/gifs/' + sticker + '.gif" alt="' + sticker + ' GIF" />';
    const path = m.content.startsWith("yappz-file:") ? m.content.slice(11) : "";
    if (path.startsWith(m.sender_id + "/" + m.recipient_id + "/") && /^[\w./-]+$/.test(path)) {
      const hit = signed.get(path);
      return '<img class="upload" data-file="' + path + '" alt="Image"' + (hit ? ' src="' + escapeHtml(hit.url) + '"' : "") + " />";
    }
    return formatText(m.content);
  }

  async function sendMessage(content, to = state.dm) {
    const temp = { id: "tmp" + Date.now() + Math.random(), sender_id: uid, recipient_id: to, content, created_at: new Date().toISOString() };
    addMessage(temp);
    window.dispatchEvent(new Event("yappz:sent"));
    toBottom();
    try {
      const saved = await run(sb.from("messages").insert({ sender_id: uid, recipient_id: to, content: await seal(to, content) }).select().single());
      state.messages = state.messages.filter((m) => m !== temp);
      addMessage({ ...saved, content });
      await refresh();
    } catch (err) {
      state.messages = state.messages.filter((m) => m !== temp);
      renderMessages();
      throw err;
    }
  }

  function gifUrl(url) {
    if (url.protocol !== "https:") return null;
    const host = url.hostname;
    if ((/^(media\d*|i)\.giphy\.com$/.test(host) || host === "static.klipy.com") && /\.(gif|webp)$/i.test(url.pathname)) return url.href;
    const page = (host === "giphy.com" || host === "www.giphy.com") && url.pathname.match(/^\/gifs\/(?:[\w-]*-)?([A-Za-z0-9]+)\/?$/);
    return page ? "https://media.giphy.com/media/" + page[1] + "/giphy.gif" : null;
  }

  function formatText(text) {
    return text.split(/```/).map((part, i, all) => {
      if (i % 2 === 0 || i === all.length - 1) return formatLinks((i % 2 ? "```" : "") + part);
      const [, lang = "", code = part] = part.match(/^([\w+#.-]{0,20})\n([\s\S]*)$/) || [];
      return '<div class="code-block"><div class="code-head"><span>' + escapeHtml(lang || "code") + '</span><button type="button" data-do="copy">Copy</button></div><pre><code>' +
        escapeHtml(code.replace(/\n$/, "")) + "</code></pre></div>";
    }).join("");
  }

  function formatLinks(text) {
    return text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => {
      if (i % 2 === 0) return escapeHtml(part);
      let url;
      try { url = new URL(part); } catch { return escapeHtml(part); }
      const gif = gifUrl(url);
      return '<a href="' + escapeHtml(url.href) + '" target="_blank" rel="noopener noreferrer nofollow">' +
        (gif ? '<img class="gif" src="' + escapeHtml(gif) + '" alt="GIF" loading="lazy" referrerpolicy="no-referrer" />' : escapeHtml(part)) + "</a>";
    }).join("");
  }

  async function loadStanding(row) {
    const data = row !== undefined ? row : await run(sb.from("account_standing").select("*").eq("user_id", uid).maybeSingle());
    state.standing = data || { warnings: 0, pledged_level: 0, terms_version: "", last_reason: "", banned_until: null };
    renderStanding();
  }

  function renderStanding() {
    const s = state.standing;
    const n = s.warnings;
    const banned = s.banned_until && new Date(s.banned_until) > new Date();
    const level = banned || n >= 3 ? "bad" : n ? "warn" : "good";
    $("#trustMeter").className = "trust " + level;
    $("#trustMeter").innerHTML = [1, 2, 3, 4].map((i) => '<i class="' + (i <= 4 - n && !banned ? "lit" : "") + '"></i>').join("");
    $("#wantedText").textContent = banned ? "Banned from posting until " + new Date(s.banned_until).toLocaleDateString("en-GB") + "."
      : ["Good standing. No warnings.", "1 warning. Please follow the rules.", "2 warnings. Keep to the rules.",
         "3 warnings. This is your final warning."][n] || "Under review. Your account may be banned for a while.";
    $("#wantedReason").textContent = s.last_reason ? "Latest reason: " + s.last_reason : "";

    const needTerms = s.terms_version !== window.YAPPZ.termsVersion;
    const needPledge = !needTerms && n >= 2 && s.pledged_level < n;
    const gate = $("#gate");
    if (gate.hidden && (needTerms || needPledge)) $("#gateCheck").checked = false;
    gate.hidden = !needTerms && !needPledge;
    $("#gateTitle").textContent = needPledge ? "Time to stop and reset" : "Welcome to Yappz";
    $("#gateText").textContent = needPledge
      ? "You have " + n + " warnings. " + (s.last_reason ? "Latest reason: " + s.last_reason + ". " : "") + "To keep posting, choose to follow the rules."
      : "Be kind, keep it safe and don't share private information. Direct messages are encrypted once you both set up a recovery code.";
    $("#gateLabel").textContent = needPledge ? "I'll stop and follow the rules" : "I agree to the Terms of Service, Community Guidelines and Privacy Policy";
    $("#gateOk").disabled = !$("#gateCheck").checked;
    $(".app")?.toggleAttribute("inert", !gate.hidden);
  }

  function ask({ title, text = "", html = "", fields = [], submit = "Save", danger = false, onSubmit }) {
    const dlg = $("#dialog");
    $("#dialogTitle").textContent = title;
    $("#dialogText").textContent = text;
    $("#dialogError").textContent = "";
    $("#dialogFields").innerHTML = html + fields.map((f) =>
      '<div class="form-group"><label for="dlg-' + f.name + '">' + escapeHtml(f.label) + "</label>" +
      '<input id="dlg-' + f.name + '" name="' + f.name + '" type="' + (f.type || "text") + '" value="' + escapeHtml(f.value || "") +
      '" maxlength="' + (f.max || 128) + '" autocomplete="' + (f.autocomplete || "off") + '"' + (f.optional ? "" : " required") + " /></div>"
    ).join("");
    const ok = $("#dialogOk");
    ok.textContent = submit;
    ok.classList.toggle("danger", danger);
    ok.disabled = false;
    $("#dialogForm").onsubmit = async (e) => {
      e.preventDefault();
      ok.disabled = true;
      try {
        await onSubmit?.(Object.fromEntries(new FormData(e.target)));
        dlg.close();
      } catch (err) {
        $("#dialogError").textContent = err.message || "Something went wrong.";
        ok.disabled = false;
      }
    };
    dlg.showModal();
  }

  const must = async (promise) => {
    const res = await promise;
    if (res.error) throw res.error;
    return res.data;
  };

  function renderMe() {
    const p = state.me;
    const src = avatarUrl(p.avatar_path, uid);
    ["#userAvatar", "#settingsAvatar", "#editAvatarPreview", "#previewAvatar"].forEach((s) => ($(s).src = src));
    $("#userDisplayName").innerHTML = escapeHtml(p.display_name) + rankIcon(uid);
    $("#settingsName").textContent = p.display_name;
    $("#accountUsername").textContent = p.username;
    $("#userStatusText").textContent = p.custom_status || STATUS[state.presence];
    $("#userStatusDot").className = "status-indicator " + state.presence;
    $("#previewStatusDot").className = "status " + state.presence;
    renderConnections();
  }

  function maskEmail(email) {
    const [, domain = ""] = email.split("@");
    return "**********@" + domain;
  }

  function renderSettings() {
    const s = state.settings;
    const p = prefs();
    document.documentElement.dataset.theme = s.theme;
    try { localStorage.setItem("yappz-theme", s.theme); } catch {}
    $$("[data-pref]").forEach((el) => {
      const on = !!p[el.dataset.pref];
      el.classList.toggle("on", on);
      el.setAttribute("aria-checked", on);
    });
    $$("[data-scan]").forEach((el) => {
      const on = p.scan === el.dataset.scan;
      el.classList.toggle("on", on);
      el.setAttribute("aria-checked", on);
    });
    $("#accountEmail").textContent = state.reveal.email ? state.email : maskEmail(state.email);
    $("#accountPhone").textContent = !s.phone ? "Not added" : state.reveal.phone ? s.phone : "*******" + s.phone.slice(-4);
    $("#revealEmail").textContent = state.reveal.email ? "Hide" : "Reveal";
    $("#revealPhone").textContent = state.reveal.phone ? "Hide" : "Reveal";
    $("#revealPhone").hidden = !s.phone;
    renderDmList();
    renderMessages();
  }

  function renderConnections() {
    const list = state.me.connections || [];
    $("#connectionList").innerHTML = list.map((c, i) =>
      '<div class="settings-row"><div class="label"><div class="title">' + escapeHtml(c.service) +
      '</div><div class="desc">' + escapeHtml(c.handle) + '</div></div><div class="value">' +
      '<button class="edit-btn" type="button" data-remove-connection="' + i + '">Remove</button></div></div>'
    ).join("");
  }

  const look = (id, type) => {
    const v = state.looks[id]?.[type];
    return /^\w+$/.test(v || "") ? (type === "badge" ? "cb-" : type + "-") + v : "";
  };
  const styled = (id, name) => '<span class="' + look(id, "badge") + '">' + escapeHtml(name) + "</span>";

  function userRow(f, className, sub, actions = "") {
    return '<div class="' + className + '" data-user="' + f.id + '"><div class="avatar ' + look(f.id, "frame") + '"><img src="' + escapeHtml(avatarUrl(f.avatar_path, f.id)) +
      '" alt="" /><div class="status-indicator ' + f.status + '"></div></div><div class="meta"><div class="name">' +
      styled(f.id, f.display_name) + rankIcon(f.id) + '</div><div class="sub">' + escapeHtml(sub) + "</div></div>" + actions + "</div>";
  }

  const action = (act, icon, title) =>
    '<button type="button" data-act="' + act + '" title="' + title + '" aria-label="' + title + '"><i class="fa-solid ' + icon + '"></i></button>';

  function renderList(list, name, toHtml) {
    $("#" + name + "Count").textContent = list.length;
    $("#" + name + "Empty").hidden = list.length > 0;
    $("#" + name + "List").innerHTML = list.map(toHtml).join("");
  }

  function renderLists() {
    const card = (f) => userRow(f, "friend-card", f.custom_status || f.username,
      '<div class="actions">' + action("message", "fa-comment", "Message") + action("more", "fa-ellipsis-vertical", "More") + "</div>");
    const online = friends().filter((f) => f.status !== "offline");
    renderList(online, "online", card);
    renderList(friends(), "all", card);
    renderList(state.social.filter((s) => s.relation === "incoming" || s.relation === "outgoing"), "pending", (f) => {
      const incoming = f.relation === "incoming";
      const sub = (incoming ? "Incoming" : "Outgoing") + " · " + f.username + (f.request_message ? " · " + f.request_message : "");
      return userRow(f, "friend-card pending", sub, '<div class="actions">' +
        (incoming ? action("accept", "fa-check", "Accept") + action("decline", "fa-xmark", "Ignore")
                  : action("cancel", "fa-xmark", "Cancel request")) + "</div>");
    });

    $("#activeNowEmpty").hidden = online.length > 0;
    $("#activeNowList").innerHTML = online.map((f) =>
      userRow(f, "active-user", f.custom_status || (f.games?.length ? "Plays " + f.games.join(", ") : STATUS[f.status]))).join("");

    const blocked = state.social.filter((s) => s.relation === "blocked");
    $("#settingsBlockedList").innerHTML = blocked.length
      ? blocked.map((u) => '<div class="settings-row"><div class="label"><div class="title">' + escapeHtml(u.display_name) +
          '</div><div class="desc">' + escapeHtml(u.username) + '</div></div><div class="value">' +
          '<button class="edit-btn" type="button" data-unblock="' + u.id + '">Unblock</button></div></div>').join("")
      : '<div class="settings-row"><div class="label"><div class="title">No blocked users</div><div class="desc">Users you block will appear here</div></div></div>';
  }

  function renderDmList() {
    const q = $("#dmSearch").value.trim().toLowerCase();
    const badge = prefs().unread_badge;
    const list = friends()
      .filter((f) => (q ? (f.display_name + " " + f.username).toLowerCase().includes(q) : f.last_message_id || f.id === state.dm))
      .sort((a, b) => (b.last_message_id || 0) - (a.last_message_id || 0));
    $("#dmList").innerHTML = list.map((f) =>
      '<div class="dm-item' + (state.dm === f.id && $("#page-dm").classList.contains("active") ? " active" : "") + '" data-user="' + f.id + '" tabindex="0">' +
      '<div class="avatar"><img src="' + escapeHtml(avatarUrl(f.avatar_path, f.id)) + '" alt="" /><div class="status-indicator ' + f.status + '"></div></div>' +
      '<div class="name">' + styled(f.id, f.display_name) + rankIcon(f.id) + "</div>" +
      (badge && f.unread ? '<span class="badge">' + Math.min(f.unread, 99) + "</span>" : "") + "</div>"
    ).join("");
    const total = friends().reduce((n, f) => n + Number(f.unread), 0);
    document.title = badge && total ? "(" + total + ") Yappz" : "Yappz";
    $("#tabBadge").hidden = !(badge && total);
    $("#tabBadge").textContent = Math.min(total, 99);
  }

  let refreshRun = 0;
  async function refresh(force) {
    const mine = ++refreshRun;
    const data = await run(sb.rpc("get_social"));
    if (mine !== refreshRun) return;
    await loadRoles(force || data.some((s) => !(s.id in state.looks)));
    state.social = data;
    renderMe();
    renderLists();
    renderDmList();
    window.dispatchEvent(new Event("yappz:social"));
    if (state.dm && byId(state.dm)?.relation !== "friend") {
      state.dm = null;
      if ($("#page-dm").classList.contains("active")) showPage("friends");
    }
  }

  function openSidebar() {
    $("#sidebar").classList.add("open");
    $("#scrim").classList.add("show");
    markTab();
  }

  function closeSidebar() {
    $("#sidebar").classList.remove("open");
    $("#scrim").classList.remove("show");
    markTab();
  }

  function markTab() {
    const chats = $("#sidebar").classList.contains("open");
    $("#tabChats").classList.toggle("active", chats);
    $("#tabFriends").classList.toggle("active", !chats && $("#page-friends").classList.contains("active"));
  }

  function showPage(page) {
    $$(".page").forEach((p) => p.classList.toggle("active", p.id === "page-" + page));
    $$(".nav-item").forEach((n) => n.classList.toggle("active", n.dataset.page === page));
    $("#topbarIcon").className = "page-icon fa-solid " + PAGES[page][0];
    $("#lockBtn").hidden = page !== "dm";
    $("#topbarTitle").textContent = page === "dm" ? byId(state.dm)?.display_name || "" : PAGES[page][1];
    $("#friendsTabs").hidden = page !== "friends";
    $("#callButtons").hidden = page !== "dm";
    $("#picker").hidden = true;
    $("#topbarDivider").hidden = page !== "friends";
    $("#activeNow").hidden = page !== "friends";
    document.body.dataset.page = page;
    $("#menuBtn i").className = "fa-solid " + (page === "dm" || page === "space" ? "fa-chevron-left" : "fa-bars");
    closeSidebar();
    renderDmList();
    window.dispatchEvent(new Event("yappz:page"));
  }

  function showFriendsTab(tab) {
    $$("#friendsTabs .tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
    ["add", "online", "all", "pending"].forEach((id) => ($("#view-" + id).hidden = id !== tab));
  }

  async function peerKey(id) {
    if (!state.keys[id]) {
      const { data, error } = await sb.from("profiles").select("public_key").eq("id", id).maybeSingle();
      if (error) throw new Error("Couldn't check encryption. Try again.");
      if (data?.public_key) state.keys[id] = data.public_key;
    }
    return state.keys[id];
  }
  async function unseal(m) {
    if (!m?.content?.startsWith("e2:")) return m;
    const other = m.sender_id === uid ? m.recipient_id : m.sender_id;
    try {
      const theirs = await peerKey(other);
      return { ...m, content: await YappzCrypto.open(m.content, theirs, m.sender_id, m.recipient_id) };
    } catch {
      return { ...m, content: "🔒 This message can't be read on this device.", locked: true };
    }
  }
  async function seal(to, text) {
    const theirs = await peerKey(to);
    if (!theirs) return text;
    if (!YappzCrypto.ready) {
      App.unlock?.();
      throw new Error("Unlock your encryption first.");
    }
    return YappzCrypto.seal(text, theirs, uid, to);
  }
  function lockState() {
    if (!state.dm) return;
    const on = !!state.keys[state.dm] && YappzCrypto.ready;
    $("#messageInput").placeholder = matchMedia("(max-width: 700px)").matches ? (on ? "Message" : "Not encrypted")
      : "Message @" + byId(state.dm)?.username + (on ? " (encrypted)" : " (not encrypted)");
    $("#lockBtn i").className = "fa-solid " + (on ? "fa-lock" : "fa-lock-open");
  }
  window.addEventListener("yappz:unlocked", async () => {
    lockState();
    if (state.dm) await loadMessages();
  });

  async function loadMessages() {
    const other = state.dm;
    if (!other) return;
    const data = await run(sb.from("messages").select("*")
      .or("and(sender_id.eq." + uid + ",recipient_id.eq." + other + "),and(sender_id.eq." + other + ",recipient_id.eq." + uid + ")")
      .order("id", { ascending: false }).limit(state.limit));
    if (other !== state.dm) return;
    const opened = await Promise.all(data.reverse().map(unseal));
    if (other !== state.dm) return;
    state.messages = opened;
    renderMessages();
    if (!document.hidden && $("#page-dm").classList.contains("active") && data.some((m) => m.recipient_id === uid && !m.read_at)) {
      await run(sb.rpc("mark_read", { other_id: other }));
      await refresh();
    }
  }

  function addMessage(m) {
    const other = m.sender_id === uid ? m.recipient_id : m.sender_id;
    if (other !== state.dm || state.messages.some((x) => x.id === m.id)) return;
    state.messages.push(m);
    renderMessages();
  }

  const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥", "🎉", "❄️"];
  function focusEdit() {
    const box = $("#messageList .edit-box");
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
  async function replaceMessage(row) {
    if (!state.messages.some((x) => x.id === row.id)) return;
    const m = await unseal(row);
    const i = state.messages.findIndex((x) => x.id === m.id);
    if (i < 0) return;
    state.messages[i] = m;
    renderMessages();
  }
  async function saveEdit() {
    const { id, draft } = state.editing || {};
    const current = state.messages.find((m) => m.id === id);
    const body = draft?.trim();
    if (!current || !body || body === current.content) { state.editing = null; return renderMessages(); }
    const to = current.sender_id === uid ? current.recipient_id : current.sender_id;
    const saved = await run(sb.rpc("edit_message", { message: id, body: await seal(to, body) }));
    state.editing = null;
    await replaceMessage(saved);
  }

  let lastHtml = "", lastChat = null;
  const atBottom = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const toBottom = () => { const box = $("#messageList"); box.scrollTop = box.scrollHeight; $("#jumpBtn").hidden = true; };

  function renderMessages() {
    const box = $("#messageList");
    const other = byId(state.dm);
    if (!other) { box.innerHTML = lastHtml = ""; return; }
    const p = prefs();
    const sameChat = lastChat === state.dm;
    const nearBottom = !sameChat || atBottom(box);
    const keep = box.scrollTop, height = box.scrollHeight;
    lastChat = state.dm;
    let previous = null;
    const typing = document.activeElement?.classList.contains("edit-box");
    const html = state.messages.map((m) => {
      const mine = m.sender_id === uid;
      const who = mine ? state.me : other;
      const at = new Date(m.created_at);
      const grouped = p.group_messages && previous && previous.sender_id === m.sender_id && at - new Date(previous.created_at) < 300000;
      previous = m;
      const saved = !String(m.id).startsWith("tmp");
      const editing = state.editing?.id === m.id;
      const tool = (name, icon, label) => '<button type="button" data-do="' + name + '" title="' + label + '" aria-label="' + label + '">' + icon + "</button>";
      const tools = !saved || editing ? "" : '<div class="msg-actions">' + (state.picking === m.id
        ? REACTIONS.map((e) => '<button type="button" data-react="' + e + '">' + e + "</button>").join("")
        : tool("react", '<i class="fa-solid fa-face-smile"></i>', "Add reaction") +
          (mine && !m.locked && !m.content.startsWith("yappz-") ? tool("edit", '<i class="fa-solid fa-pen"></i>', "Edit message") : "") +
          (mine ? tool("delete", '<i class="fa-solid fa-trash"></i>', "Delete message") : "")) + "</div>";
      const chips = Object.entries(m.reactions || {}).filter(([e, ids]) => REACTIONS.includes(e) && Array.isArray(ids) && ids.length)
        .map(([e, ids]) => '<button type="button" data-react="' + e + '" aria-pressed="' + ids.includes(uid) + '">' + e + " " + ids.length + "</button>").join("");
      const text = editing
        ? '<textarea class="edit-box" maxlength="2000" aria-label="Edit message">' + escapeHtml(state.editing.draft) + '</textarea><div class="edit-help"><button type="button" data-do="save">Save</button> · <button type="button" data-do="cancel">Cancel</button></div>'
        : messageBody(m) + (m.edited_at ? '<span class="edited">(edited)</span>' : "");
      return '<div class="message' + (grouped ? " grouped" : "") + (p.chat_avatars ? "" : " no-avatar") + (mine ? " mine" : "") + (state.picking === m.id ? " open" : "") + '" data-id="' + m.id + '">' +
        (p.chat_avatars ? '<div class="gutter">' + (grouped ? "" : '<div class="face ' + look(m.sender_id, "frame") + '" data-who="' + m.sender_id + '" tabindex="0" role="button" aria-label="Open profile"><img src="' + escapeHtml(avatarUrl(who.avatar_path, m.sender_id)) + '" alt="" /></div>') + "</div>" : "") +
        '<div class="body">' + (grouped ? "" : '<div class="head"><span class="author" data-who="' + m.sender_id + '" tabindex="0" role="button">' + styled(m.sender_id, who.display_name) + rankIcon(m.sender_id) +
          '</span><time>' + at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "</time></div>") +
        '<div class="text">' + text + "</div>" + (chips ? '<div class="reactions">' + chips + "</div>" : "") + "</div>" + tools + "</div>";
    }).join("") || '<div class="empty-friends"><i class="fa-solid fa-comment"></i><h3>Say hello</h3><p>This is the start of your conversation.</p></div>';
    const older = state.messages.length >= state.limit ? '<button type="button" class="load-older" data-older>Load older messages</button>' : "";
    if (older + html === lastHtml) return;
    lastHtml = older + html;
    box.innerHTML = older + html;
    if (typing) focusEdit();
    if (nearBottom) toBottom();
    else {
      box.scrollTop = state.loadingOlder ? keep + box.scrollHeight - height : keep;
      if (box.scrollHeight > height && !state.loadingOlder) $("#jumpBtn").hidden = false;
    }
    showUploads().then(() => { if (nearBottom) toBottom(); });
  }

  async function openDm(id) {
    state.dm = id;
    state.messages = [];
    state.limit = 50;
    state.editing = state.picking = null;
    closeProfile();
    showPage("dm");
    $("#messageInput").value = "";
    renderMessages();
    await peerKey(id).catch(() => {});
    lockState();
    await loadMessages();
    toBottom();
    window.dispatchEvent(new Event("yappz:chat"));
    $("#messageInput").focus();
  }

  function openProfile(id = uid) {
    const own = id === uid;
    const p = own ? state.me : byId(id);
    if (!p) return;
    state.profileOf = id;
    const status = own ? state.presence : p.status;
    $("#profileAvatar").src = avatarUrl(p.avatar_path, id);
    $("#profileStatusDot").className = "status " + status;
    $("#profileDisplay").innerHTML = styled(id, p.display_name) + rankIcon(id);
    $(".profile-card-panel .banner").className = "banner " + look(id, "banner");
    $(".profile-card-panel .big-avatar").className = "big-avatar " + look(id, "frame");
    $("#profileUsername").textContent = p.username;
    $("#profilePronouns").textContent = p.pronouns ? " · " + p.pronouns : own ? " · Add pronouns" : "";
    $("#profileCustom").textContent = p.custom_status;
    $("#profileCustom").hidden = !p.custom_status;
    $("#profileBioText").textContent = p.bio || "No bio set.";
    $("#profileGames").innerHTML = p.games?.length
      ? p.games.map((g) => '<span class="game-tag">' + escapeHtml(g) + "</span>").join("")
      : '<span class="muted-text">No games added</span>';
    $("#profileSince").textContent = new Date(p.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    $("#profileConnections").innerHTML = p.connections?.length
      ? p.connections.map((c) => "<div>" + escapeHtml(c.service) + ": " + escapeHtml(c.handle) + "</div>").join("")
      : own ? '<button type="button" class="add-link" id="addConnectionLink">+ Add Connection</button>' : '<span class="muted-text">None</span>';
    $("#statusSection").hidden = !own;
    $("#noteSection").hidden = !own;
    $("#profileEditBtn").hidden = !own;
    $("#profileActions").hidden = own || p.relation !== "friend";
    $("#profileNote").value = state.settings.note;
    setHeader(own ? state.me.header_path : null);
    if (!own) sb.from("profiles").select("header_path").eq("id", id).maybeSingle()
      .then(({ data }) => { if (state.profileOf === id) setHeader(data?.header_path); });
    $$(".status-option").forEach((o) => o.classList.toggle("active", o.dataset.status === state.presence));
    $("#profileModal").classList.add("open");
  }

  function setHeader(path) {
    $(".profile-card-panel .banner").style.backgroundImage = path ? 'url("' + avatarUrl(path) + '")' : "";
  }

  function closeProfile() {
    $("#profileModal").classList.remove("open");
  }

  async function setStatus(status) {
    await run(sb.from("presence").update({ status }).eq("user_id", uid));
    state.presence = status;
    renderMe();
    openProfile();
  }

  function friendMenu(id) {
    const f = byId(id);
    ask({
      title: f.display_name,
      html: '<label class="check"><input type="checkbox" name="block" /> Also block this user</label>',
      text: "Remove " + f.username + " from your friends?",
      submit: "Remove Friend",
      danger: true,
      onSubmit: async (v) => {
        await must(v.block ? sb.rpc("block_user", { target_username: f.username }) : sb.rpc("remove_friend", { other_id: id }));
        closeProfile();
        await refresh();
      }
    });
  }

  function openSettings(panel) {
    closeSidebar();
    closeProfile();
    $("#settingsSearch").value = "";
    filterSettings("");
    $("#settingsOverlay").classList.add("open");
    $("#settingsOverlay").classList.toggle("detail", !!panel);
    showSetting(panel || "account");
  }

  function filterSettings(text) {
    const q = text.trim().toLowerCase();
    $$(".settings-nav .item").forEach((i) => i.classList.toggle("filtered", !i.textContent.toLowerCase().includes(q)));
  }

  function closeSettings() {
    $("#settingsOverlay").classList.remove("open");
  }

  function showSetting(panel) {
    $$(".settings-nav .item").forEach((i) => i.classList.toggle("active", i.dataset.setting === panel));
    $$(".settings-inner > div").forEach((el) => (el.hidden = el.id !== "panel-" + panel));
    $("#settingsTitle").textContent = $('.settings-nav .item[data-setting="' + panel + '"]')?.textContent.trim() || "Settings";
    $(".settings-content").scrollTop = 0;
    if (panel === "profiles") loadProfileForm();
    if (panel === "account") renderMfa().catch((e) => toast(e.message));
    if (panel === "voice") loadDevices();
  }

  function loadProfileForm() {
    const p = state.me;
    $("#editDisplayName").value = p.display_name;
    $("#editUsername").value = p.username;
    $("#editNickname").value = p.nickname;
    $("#editPronouns").value = p.pronouns;
    $("#editBio").value = p.bio;
    $("#editCustomStatus").value = p.custom_status;
    $$("#gamePicker .game-chip").forEach((c) => c.classList.toggle("selected", p.games.includes(c.dataset.game)));
    updateLivePreview();
  }

  function updateLivePreview() {
    $("#previewDisplay").textContent = $("#editDisplayName").value.trim() || state.me.display_name;
    $("#previewUsername").textContent = $("#editUsername").value.trim() || state.me.username;
    const pronouns = $("#editPronouns").value.trim();
    $("#previewPronouns").textContent = pronouns ? " · " + pronouns : "";
    $("#previewBio").textContent = $("#editBio").value.trim() || "No bio set.";
    const status = $("#editCustomStatus").value.trim();
    $("#previewCustom").textContent = status;
    $("#previewCustom").hidden = !status;
    const games = $$("#gamePicker .game-chip.selected").map((c) => c.dataset.game);
    $("#previewGames").innerHTML = games.map((g) => '<span class="game-tag">' + escapeHtml(g) + "</span>").join("") || '<span class="muted-text">No games added</span>';
    $("#previewBanner").style.backgroundImage = state.me.header_path ? 'url("' + avatarUrl(state.me.header_path) + '")' : "";
  }

  async function saveProfileEdit() {
    const username = $("#editUsername").value.trim().toLowerCase();
    if (!/^[a-z0-9_.]{2,32}$/.test(username)) return toast("Usernames are 2-32 letters, numbers, dots or underscores.");
    if (username !== state.me.username && !(await run(sb.rpc("username_available", { name: username })))) {
      return toast("That username is taken.");
    }
    await saveProfile({
      username,
      display_name: $("#editDisplayName").value.trim() || username,
      nickname: $("#editNickname").value.trim(),
      pronouns: $("#editPronouns").value.trim(),
      bio: $("#editBio").value.trim(),
      custom_status: $("#editCustomStatus").value.trim(),
      games: $$("#gamePicker .game-chip.selected").map((c) => c.dataset.game)
    });
    loadProfileForm();
    toast("Profile saved.");
  }

  async function uploadImage(file, column = "avatar_path") {
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[file.type];
    if (!ext) return toast("Choose a PNG, JPG, WebP or GIF image.");
    let blob = file, type = file.type, suffix = ext;
    if (file.type !== "image/gif") {
      blob = await window.YappzCrop(file, column === "avatar_path" ? [384, 384] : [960, 320], column === "avatar_path");
      if (!blob) return;
      type = blob.type;
      suffix = type.split("/")[1];
    }
    if (blob.size > 2 * 1024 * 1024) return toast("Images must be under 2 MB.");
    const path = uid + "/" + Date.now() + "." + suffix;
    const old = state.me[column];
    await run(sb.storage.from("avatars").upload(path, blob, { contentType: type, cacheControl: "31536000" }));
    await saveProfile({ [column]: path });
    if (old) await sb.storage.from("avatars").remove([old]);
    toast("Picture updated.");
  }

  function addConnection() {
    ask({
      title: "Add Connection",
      text: "Shown on your profile to your friends. It isn't verified.",
      fields: [{ name: "service", label: "Service (e.g. Steam)", max: 24 }, { name: "handle", label: "Your name there", max: 40 }],
      submit: "Add",
      onSubmit: async (v) => {
        const list = state.me.connections || [];
        if (list.length >= 8) throw new Error("You can add up to 8 connections.");
        await saveProfile({ connections: [...list, { service: v.service.trim(), handle: v.handle.trim() }] });
        closeProfile();
      }
    });
  }

  async function renderMfa() {
    const data = await must(sb.auth.mfa.listFactors());
    const on = data.totp.length > 0;
    $("#mfaStatus").textContent = on ? "Enabled" : "Off";
    $("#mfaStatus").classList.toggle("on-text", on);
    $("#mfaBtn").textContent = on ? "Disable" : "Enable";
    $("#mfaBtn").onclick = () => (on ? disableMfa(data.totp[0].id) : enableMfa(data.all)).catch((e) => toast(e.message));
  }

  async function enableMfa(all) {
    for (const f of all.filter((x) => x.status === "unverified")) await sb.auth.mfa.unenroll({ factorId: f.id });
    const data = await must(sb.auth.mfa.enroll({ factorType: "totp" }));
    ask({
      title: "Set up 2FA",
      text: "Scan this with an authenticator app, then enter the 6-digit code. Keep a copy of the secret: there are no backup codes.",
      html: '<img class="qr" alt="QR code" src="' + escapeHtml(data.totp.qr_code) + '" /><code class="secret">' + escapeHtml(data.totp.secret) + "</code>",
      fields: [{ name: "code", label: "Code", max: 6 }],
      submit: "Turn on",
      onSubmit: async (v) => {
        await must(sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: v.code.trim() }));
        await renderMfa();
        toast("Two-factor authentication is on.");
      }
    });
  }

  async function disableMfa(factorId) {
    ask({
      title: "Turn off 2FA",
      fields: [{ name: "code", label: "Current 6-digit code", max: 6 }],
      submit: "Turn off",
      danger: true,
      onSubmit: async (v) => {
        await must(sb.auth.mfa.challengeAndVerify({ factorId, code: v.code.trim() }));
        await must(sb.auth.mfa.unenroll({ factorId }));
        await sb.auth.refreshSession();
        await renderMfa();
      }
    });
  }

  function changePassword() {
    ask({
      title: "Change Password",
      fields: [
        { name: "current", label: "Current password", type: "password", autocomplete: "current-password" },
        { name: "next", label: "New password", type: "password", autocomplete: "new-password" },
        { name: "again", label: "New password again", type: "password", autocomplete: "new-password" }
      ],
      onSubmit: async (v) => {
        if (v.next !== v.again) throw new Error("The new passwords don't match.");
        const check = window.supabase.createClient(window.YAPPZ.url, window.YAPPZ.key, {
          auth: { persistSession: false, autoRefreshToken: false, storageKey: "yappz-check" }
        });
        const res = await check.auth.signInWithPassword({ email: state.email, password: v.current });
        if (res.error) throw new Error("Current password is wrong.");
        await check.auth.signOut({ scope: "local" });
        await must(sb.auth.updateUser({ password: v.next }));
        toast("Password changed.");
      }
    });
  }

  async function loadDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    [["#inputDevice", "audioinput", "Microphone"], ["#outputDevice", "audiooutput", "Speaker"]].forEach(([sel, kind, name]) => {
      const el = $(sel);
      const saved = prefs()[kind];
      el.innerHTML = "";
      el.add(new Option("Default", ""));
      devices.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "default")
        .forEach((d, i) => el.add(new Option(d.label || name + " " + (i + 1), d.deviceId)));
      el.value = [...el.options].some((o) => o.value === saved) ? saved : "";
    });
  }

  function renderVoiceButtons() {
    const mic = $("#toggleMic"), deaf = $("#toggleDeaf");
    mic.classList.toggle("off", state.muted);
    mic.title = state.muted ? "Unmute" : "Mute";
    mic.innerHTML = '<i class="fa-solid fa-microphone"></i>';
    deaf.classList.toggle("off", state.deafened);
    deaf.title = state.deafened ? "Undeafen" : "Deafen";
    window.dispatchEvent(new Event("yappz:voice"));
  }

  function bind() {
    const on = (sel, event, fn) => $(sel).addEventListener(event, fn);
    window.addEventListener("unhandledrejection", (e) => toast(e.reason?.message || "Something went wrong."));

    $$("[data-page]").forEach((el) => el.addEventListener("click", () => showPage(el.dataset.page)));
    $$("#friendsTabs .tab").forEach((t) => t.addEventListener("click", () => showFriendsTab(t.dataset.tab)));
    on("#menuBtn", "click", openSidebar);
    on("#tabChats", "click", openSidebar);
    on("#tabFriends", "click", () => showPage("friends"));
    on("#tabYou", "click", () => openSettings());
    on("#settingsSearch", "input", (e) => filterSettings(e.target.value));
    on("#settingsBack", "click", () => $("#settingsOverlay").classList.remove("detail"));
    on("#scrim", "click", closeSidebar);
        on("#newDm", "click", () => { showPage("friends"); showFriendsTab("all"); });
    on("#dmSearch", "input", renderDmList);

    document.addEventListener("click", async (e) => {
      const row = e.target.closest("[data-user]");
      if (!row) return;
      const id = row.dataset.user;
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "accept" || act === "decline") {
        await run(sb.rpc("respond_friend_request", { other_id: id, accept: act === "accept" }));
        await refresh();
      } else if (act === "cancel") {
        await run(sb.rpc("remove_friend", { other_id: id }));
        await refresh();
      } else if (act === "more") {
        friendMenu(id);
      } else if (act === "message" || row.classList.contains("dm-item")) {
        await openDm(id);
      } else if (byId(id)?.relation === "friend") {
        openProfile(id);
      }
    });
    on("#dmList", "keydown", (e) => { if (e.key === "Enter") e.target.click(); });

    const input = $("#friendUsername"), note = $("#friendMessage"), send = $("#sendFriendRequest");
    input.addEventListener("input", () => (send.disabled = input.value.trim().length < 2));
    note.addEventListener("input", () => ($("#msgCount").textContent = note.value.length));
    const sendRequest = async () => {
      if (input.value.trim().length < 2 || send.disabled) return;
      send.disabled = true;
      try {
        const result = await run(sb.rpc("send_friend_request", { target_username: input.value.trim(), note: note.value }));
        toast(result === "accepted" ? "You're now friends." : "Friend request sent.");
        input.value = note.value = "";
        $("#msgCount").textContent = 0;
        await refresh();
        showFriendsTab(result === "accepted" ? "all" : "pending");
      } finally {
        send.disabled = input.value.trim().length < 2;
      }
    };
    send.addEventListener("click", sendRequest);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") sendRequest(); });

    on("#composer", "submit", async (e) => {
      e.preventDefault();
      const box = $("#messageInput");
      const content = box.value.trim();
      if (!state.dm) return;
      const to = state.dm;
      box.value = "";
      box.dispatchEvent(new Event("input"));
      try {
        if (content) await sendMessage(content, to);
      } catch (err) {
        if (!box.value) box.value = content;
        throw err;
      }
      await window.App.sendAttachments?.(to);
    });
    on("#messageInput", "keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#composer").requestSubmit(); }
    });
    on("#messageList", "scroll", () => { if (atBottom($("#messageList"))) $("#jumpBtn").hidden = true; });
    on("#jumpBtn", "click", toBottom);
    const openWho = (id) => (id === uid || byId(id)?.relation === "friend" ? openProfile(id) : window.App.lookup?.(byId(id)?.username));
    on("#messageList", "keydown", (e) => { if (e.key === "Enter" && e.target.dataset.who) openWho(e.target.dataset.who); });
    on("#messageList", "click", async (e) => {
      const who = e.target.closest("[data-who]");
      if (who) return openWho(who.dataset.who);
      const copy = e.target.closest('[data-do="copy"]');
      if (copy) return navigator.clipboard?.writeText(copy.closest(".code-block").querySelector("code").textContent).then(() => toast("Copied."), () => {});
      if (e.target.closest("[data-older]")) {
        state.limit += 50;
        state.loadingOlder = true;
        await loadMessages().finally(() => (state.loadingOlder = false));
        return;
      }
      const row = e.target.closest(".message[data-id]");
      if (!row) return;
      const m = state.messages.find((x) => String(x.id) === row.dataset.id);
      if (!m) return;
      const react = e.target.closest("[data-react]")?.dataset.react;
      const action = e.target.closest("[data-do]")?.dataset.do;
      if (react) {
        state.picking = null;
        replaceMessage(await run(sb.rpc("toggle_reaction", { message: m.id, emoji: react })));
      } else if (action === "react") {
        state.picking = m.id;
        renderMessages();
      } else if (action === "edit") {
        state.editing = { id: m.id, draft: m.content };
        renderMessages();
        focusEdit();
      } else if (action === "cancel") {
        state.editing = null;
        renderMessages();
      } else if (action === "save") {
        await saveEdit();
      } else if (action === "delete") {
        ask({ title: "Delete this message?", submit: "Delete", onSubmit: async () => {
          await must(sb.from("messages").delete().eq("id", m.id));
          if (m.content.startsWith("yappz-file:" + uid + "/")) await sb.storage.from("chat").remove([m.content.slice(11)]);
          await loadMessages();
          await refresh();
        } });
      } else if (!e.target.closest("a, textarea, img, pre")) {
        const wasOpen = row.classList.contains("open");
        $$("#messageList .message.open").forEach((el) => el.classList.remove("open"));
        row.classList.toggle("open", !wasOpen);
        if (state.picking) { state.picking = null; renderMessages(); }
      }
    });
    on("#messageList", "input", (e) => { if (e.target.classList.contains("edit-box")) state.editing.draft = e.target.value; });
    on("#messageList", "keydown", async (e) => {
      if (!e.target.classList.contains("edit-box")) return;
      if (e.key === "Escape") { e.stopPropagation(); state.editing = null; renderMessages(); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); await saveEdit(); }
    });

    on("#openProfile", "click", () => openProfile());
    on("#openProfileInfo", "click", () => openProfile());
    on("#profileModal", "click", (e) => {
      if (e.target === $("#profileModal")) closeProfile();
      if (e.target.id === "addConnectionLink") addConnection();
    });
    on("#profileEditBtn", "click", () => openSettings("profiles"));
    on("#profileMessage", "click", () => openDm(state.profileOf));
    on("#profileMore", "click", () => friendMenu(state.profileOf));
    on("#profileNote", "change", (e) => saveSettings({ note: e.target.value }));
    $$(".status-option").forEach((o) => o.addEventListener("click", () => setStatus(o.dataset.status)));

    on("#openSettings", "click", () => openSettings());
    on("#closeSettings", "click", closeSettings);
    $$(".settings-nav .item").forEach((item) => item.addEventListener("click", async () => {
      if (item.dataset.setting !== "logout") {
        $("#settingsOverlay").classList.add("detail");
        return showSetting(item.dataset.setting);
      }
      await sb.auth.signOut({ scope: "local" });
      toLanding();
    }));
    $$(".settings-nav .profile-card").forEach((c) => c.addEventListener("click", () => { $("#settingsOverlay").classList.add("detail"); showSetting("profiles"); }));

    on("#editUsernameBtn", "click", () => showSetting("profiles"));
    on("#revealEmail", "click", () => { state.reveal.email = !state.reveal.email; renderSettings(); });
    on("#revealPhone", "click", () => { state.reveal.phone = !state.reveal.phone; renderSettings(); });
    on("#editEmail", "click", () => ask({
      title: "Change Email",
      text: "We'll send a confirmation link. The change applies once you've clicked it.",
      fields: [{ name: "email", label: "New email", type: "email" }],
      onSubmit: async (v) => {
        await must(sb.auth.updateUser({ email: v.email.trim() }));
        toast("Check your email to confirm.");
      }
    }));
    on("#editPhone", "click", () => ask({
      title: "Phone Number",
      text: "Only you can see this. Leave blank to remove it.",
      fields: [{ name: "phone", label: "Phone number", type: "tel", value: state.settings.phone, max: 24, optional: true }],
      onSubmit: (v) => saveSettings({ phone: v.phone.trim() })
    }));
    on("#editPassword", "click", changePassword);
    on("#signOutOthers", "click", async () => {
      const { error } = await sb.auth.signOut({ scope: "others" });
      toast(error ? error.message : "Signed out everywhere else.");
    });

    on("#saveProfileEdit", "click", saveProfileEdit);
    $$("#gamePicker .game-chip").forEach((c) => c.addEventListener("click", () => { c.classList.toggle("selected"); updateLivePreview(); }));
    ["#editDisplayName", "#editUsername", "#editPronouns", "#editBio", "#editCustomStatus"].forEach((s) => on(s, "input", updateLivePreview));
    on("#changeAvatarBtn", "click", () => $("#avatarFile").click());
    on("#changeAvatarBtn", "keydown", (e) => { if (e.key === "Enter") $("#avatarFile").click(); });
    on("#avatarFile", "change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) await uploadImage(file);
    });
    on("#changeHeaderBtn", "click", () => $("#headerFile").click());
    on("#headerFile", "change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) await uploadImage(file, "header_path");
    });

    on("#gateCheck", "change", (e) => ($("#gateOk").disabled = !e.target.checked));
    on("#gateOk", "click", async () => {
      await run(state.standing.terms_version !== window.YAPPZ.termsVersion
        ? sb.rpc("accept_terms", { version: window.YAPPZ.termsVersion }) : sb.rpc("take_pledge"));
      $("#gateCheck").checked = false;
      await loadStanding();
    });
    on("#gateOut", "click", async () => { await sb.auth.signOut({ scope: "local" }); toLanding(); });
    on("#profileReport", "click", () => {
      const other = state.profileOf;
      closeProfile();
      ask({
        title: "Report user",
        fields: [{ name: "why", label: "What happened?", max: 500 }],
        submit: "Send report",
        onSubmit: async (v) => {
          await must(sb.rpc("report_user", { other_id: other, why: v.why }));
          toast("Report sent.");
        }
      });
    });

    on("#addConnectionBtn", "click", addConnection);
    on("#connectionList", "click", (e) => {
      const btn = e.target.closest("[data-remove-connection]");
      if (btn) saveProfile({ connections: state.me.connections.filter((_, i) => i !== +btn.dataset.removeConnection) });
    });

    on("#blockUserBtn", "click", async () => {
      const name = $("#blockUsername").value.trim();
      if (name.length < 2) return;
      await run(sb.rpc("block_user", { target_username: name }));
      $("#blockUsername").value = "";
      await refresh();
    });
    on("#settingsBlockedList", "click", async (e) => {
      const btn = e.target.closest("[data-unblock]");
      if (!btn) return;
      await run(sb.rpc("unblock_user", { other_id: btn.dataset.unblock }));
      await refresh();
    });

    $$("[data-pref]").forEach((t) => t.addEventListener("click", async () => {
      const key = t.dataset.pref;
      let value = !prefs()[key];
      if (key === "desktop_notifications" && value) {
        value = "Notification" in window && (await Notification.requestPermission()) === "granted";
        if (!value) return toast("Your browser is blocking notifications.");
      }
      await savePref(key, value);
    }));
    $$("[data-scan]").forEach((t) => t.addEventListener("click", () => savePref("scan", t.dataset.scan)));
    on("#inputDevice", "change", (e) => savePref("audioinput", e.target.value));
    on("#outputDevice", "change", (e) => savePref("audiooutput", e.target.value));

    on("#toggleMic", "click", () => {
      state.muted = !state.muted;
      if (!state.muted) state.deafened = false;
      renderVoiceButtons();
    });
    on("#toggleDeaf", "click", () => {
      state.deafened = !state.deafened;
      state.muted = state.deafened;
      renderVoiceButtons();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || $("#dialog").open) return;
      closeSettings();
      closeProfile();
      closeSidebar();
    });
    $("#dialogCancel").addEventListener("click", () => $("#dialog").close());
  }

  async function checkStanding() {
    const { data, error } = await sb.from("account_standing").select("*").eq("user_id", uid).maybeSingle();
    if (error) return;
    const issued = JSON.parse(atob((await sb.auth.getSession()).data.session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).iat;
    if (data?.kicked_at && new Date(data.kicked_at) / 1000 > issued) {
      try { localStorage.setItem("yappz-kicked", data.last_reason || " "); } catch {}
      await sb.auth.signOut({ scope: "local" });
      return toLanding();
    }
    await loadStanding(data);
  }

  async function onNewMessage({ new: row }) {
    const m = await unseal(row);
    window.dispatchEvent(new CustomEvent("yappz:message", { detail: m }));
    addMessage(m);
    refresh().then(async () => {
      const viewing = !document.hidden && m.sender_id === state.dm && $("#page-dm").classList.contains("active");
      if (viewing && m.recipient_id === uid) {
        await run(sb.rpc("mark_read", { other_id: m.sender_id }));
        await refresh();
      }
      if (m.recipient_id === uid && !viewing && state.presence !== "dnd" && prefs().desktop_notifications &&
          "Notification" in window && Notification.permission === "granted") {
        const from = byId(m.sender_id);
        try {
          const note = new Notification(from?.display_name || "New message", { body: prefs().hide_preview ? "New message" : m.content.startsWith("yappz-file:") ? "Sent an image" : m.content.startsWith("yappz-gif:") ? "Sent a GIF" : m.content.slice(0, 120), icon: avatarUrl(from?.avatar_path, m.sender_id), tag: "yappz-" + m.sender_id });
          note.onclick = () => { window.focus(); note.close(); openDm(m.sender_id); };
        } catch {}
      }
    });
  }

  function subscribe() {
    let live = false;
    sb.channel("yappz-" + uid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, onNewMessage)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, ({ new: m }) => replaceMessage(m))
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, ({ old }) => {
        if (!state.messages.some((m) => m.id === old.id)) return;
        state.messages = state.messages.filter((m) => m.id !== old.id);
        renderMessages();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "friendships" }, () => refresh())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "friendships" }, () => refresh())
      .subscribe((status) => (live = status === "SUBSCRIBED"));

    const beat = async () => {
      await checkStanding();
      await run(sb.from("presence").update({ status: state.presence }).eq("user_id", uid));
      if (document.hidden) return;
      await refresh();
      if (!live && $("#page-dm").classList.contains("active")) await loadMessages();
    };
    setInterval(beat, 30000);
    document.addEventListener("visibilitychange", () => { if (document.hidden) return; beat(); if (state.dm) loadMessages(); });
    sb.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") return toLanding();
      if (event === "USER_UPDATED") setTimeout(() => { state.email = s.user.email; renderSettings(); });
    });
  }

  try {
    const [me, settings, presence] = await Promise.all([
      run(sb.from("profiles").select("*").eq("id", uid).single()),
      run(sb.from("user_settings").select("*").eq("user_id", uid).single()),
      run(sb.from("presence").select("status").eq("user_id", uid).single())
    ]);
    Object.assign(state, { me, settings, presence: presence.status });
  } catch {
    toast("Couldn't load your account. Refresh to try again.");
    return;
  }
  bind();
  renderMe();
  renderSettings();
  showPage("friends");
  showFriendsTab("all");
  await run(sb.from("presence").update({ status: state.presence }).eq("user_id", uid));
  await refresh();
  if (!state.social.some((f) => f.relation === "friend")) showFriendsTab("add");
  await loadStanding();
  subscribe();
  document.body.classList.add("ready");
  window.App = { state, run, toast, ask, must, byId, escapeHtml, gifUrl, send: sendMessage, STICKERS, checkStanding, savePref, saveProfile, refresh, openDm, avatarUrl, formatText, showPage, setTitle: (text) => ($("#topbarTitle").textContent = text) };
  window.dispatchEvent(new Event("yappz:ready"));
})();
