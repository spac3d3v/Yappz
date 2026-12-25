// Announcements, plus the pop-ups for bans.
window.addEventListener("yappz:ready", () => {
  const { state, run, toast, must, escapeHtml: esc, ask } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const rank = { owner: 3, admin: 2, mod: 1 }[state.roles[uid]] || 0;
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
  };
  let queue = [];

  function popup({ kind, icon, title, text, onClose }) {
    queue.push({ kind, icon, title, text, onClose });
    if (queue.length === 1) next();
  }
  function next() {
    const n = queue[0], dlg = $("#notice");
    if (!n) return;
    dlg.className = "dialog notice " + n.kind;
    $("#noticeIcon").textContent = n.icon;
    $("#noticeTitle").textContent = n.title;
    $("#noticeText").textContent = n.text;
    dlg.showModal();
  }
  $("#notice").addEventListener("close", () => {
    queue.shift()?.onClose?.();
    next();
  });

  async function announcements() {
    const list = await run(sb.from("announcements").select("*").order("id", { ascending: false }).limit(20));
    const newest = list[0];
    if (newest && +store.get("yappz-seen-" + uid) < newest.id) {
      store.set("yappz-seen-" + uid, newest.id);
      popup({ kind: "info", icon: "📢", title: newest.title, text: newest.body });
    }
    $("#adminAnnouncements").innerHTML = list.map((a) =>
      '<div class="settings-row"><div class="label"><div class="title">' + esc(a.title) + '</div><div class="desc">' + esc(a.body) +
      "</div></div>" + (rank >= 2 ? '<div class="value"><button type="button" class="edit-btn" data-unannounce="' + a.id + '">Delete</button></div>' : "") + "</div>").join("");
  }

  let shownBan = "";
  function ban() {
    const s = state.standing;
    if (!s?.banned_until || new Date(s.banned_until) <= new Date() || shownBan === s.banned_until) return;
    shownBan = s.banned_until;
    popup({
      kind: "danger", icon: "⛔", title: "You've been banned",
      text: "You can't post until " + new Date(s.banned_until).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) +
        "." + (s.last_reason ? " Reason: " + s.last_reason : "")
    });
  }

  $("#adminNav").addEventListener("click", announcements);
  $("#announceForm").hidden = rank < 2;
  $("#announceForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await must(sb.rpc("admin_announce", { title: $("#announceTitle").value, body: $("#announceBody").value })).catch((err) => { toast(err.message); throw err; });
    e.target.reset();
    toast("Announcement sent.");
    await announcements();
  });
  $("#adminAnnouncements").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-unannounce]");
    if (!b) return;
    await run(sb.rpc("admin_unannounce", { announcement: +b.dataset.unannounce }));
    await announcements();
  });

  // a visible shortcut for staff, next to the settings cog
  $("#adminShortcut").hidden = !rank;
  $("#adminShortcut").addEventListener("click", () => { $("#openSettings").click(); $("#adminNav").click(); });

  sb.channel("notices-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "announcements" }, () => announcements())
    .on("postgres_changes", { event: "*", schema: "public", table: "account_standing", filter: "user_id=eq." + uid },
      () => window.App.checkStanding().then(ban))
    .subscribe();

  announcements();
  ban();
});
