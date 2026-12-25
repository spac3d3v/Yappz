// Announcements, plus the pop-ups for bans.
window.addEventListener("yappz:ready", () => {
  const { state, run } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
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
      window.App.play?.("announce");
    }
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

  sb.channel("notices-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "announcements" }, () => announcements())
    .on("postgres_changes", { event: "*", schema: "public", table: "account_standing", filter: "user_id=eq." + uid },
      () => window.App.checkStanding().then(ban))
    .subscribe();

  announcements();
  ban();
});
