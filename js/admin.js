window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, must, ask, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const uid = state.me.id;
  const level = { owner: 3, admin: 2, mod: 1 }[state.roles[uid]] || 0;
  $("#adminNav").hidden = $("#adminShortcut").hidden = !level;
  if (!level) return;
  $('[data-admin="cosmetics"]').hidden = level < 2;
  let users = [], page = 0, ranks = [], timer;
  const date = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "never");
  const mb = (b) => (b / 1048576).toFixed(1) + " MB";
  const row = (title, desc, buttons = "") => '<div class="settings-row"><div class="label"><div class="title">' + title + '</div><div class="desc">' + desc + '</div></div><div class="value">' + buttons + "</div></div>";
  const button = (attr, text) => '<button type="button" class="edit-btn" ' + attr + ">" + text + "</button>";

  async function overview() {
    const s = await run(sb.rpc("admin_stats"));
    const tiles = [["Users", s.users], ["Online now", s.online], ["Active in 24h", s.active_day], ["New this week", s.new_week],
      ["Messages", s.messages], ["Friendships", s.friendships], ["Reports this week", s.reports_week], ["Banned now", s.banned]];
    $("#statTiles").innerHTML = tiles.map(([k, v]) => '<div class="stat"><b>' + v + "</b><span>" + k + "</span></div>").join("");
    $("#statCharts").innerHTML = [["messages", "Messages, last 7 days"], ["signups", "Sign-ups, last 7 days"]].map(([key, title]) => {
      const max = Math.max(1, ...s.days.map((d) => d[key]));
      return "<h2>" + title + '</h2><div class="chart">' + s.days.map((d) => '<div><em>' + d[key] + '</em><i style="height:' + Math.round((d[key] / max) * 80) + 'px"></i><span>' + d.day + "</span></div>").join("") + "</div>";
    }).join("");
    $("#statUsage").innerHTML = [["File storage", s.storage_bytes, 1073741824], ["Database", s.db_bytes, 524288000]].map(([k, used, max]) =>
      "<p>" + k + ": " + mb(used) + " of " + mb(max) + ' (free plan)</p><progress max="' + max + '" value="' + used + '"></progress>').join("");
  }

  async function loadUsers() {
    users = await run(sb.rpc("admin_users", { q: $("#adminSearch").value.trim(), page }));
    const total = users[0]?.total || 0;
    $("#adminUsers").innerHTML = users.map((u) =>
      row('<img class="mini" alt="" src="' + esc(A.avatarUrl(u.avatar_path, u.id)) + '" />' + button('data-view="' + esc(u.username) + '"', "@" + esc(u.username)) + " " + esc(u.display_name) + (u.role ? ' <span class="chip">' + u.role + "</span>" : ""),
        "Joined " + date(u.created_at) + " · Seen " + date(u.last_seen) + " · Warnings: " + u.warnings +
        (u.banned_until && new Date(u.banned_until) > new Date() ? " · BANNED until " + date(u.banned_until) : ""),
        button('data-manage="' + u.id + '"', "Manage"))).join("") || "<p>No one found.</p>";
    $("#userPage").textContent = total + " users · page " + (page + 1) + " of " + Math.max(1, Math.ceil(total / 25));
    $("#prevUsers").disabled = page === 0;
    $("#nextUsers").disabled = (page + 1) * 25 >= total;
  }

  async function loadRanks() {
    ranks = await run(sb.from("ranks").select("*").order("id"));
    $("#rankForm").hidden = level < 3;
    $("#rankList").innerHTML = ranks.map((r) => row('<span class="chip" style="color:' + esc(r.color) + '">' + esc(r.icon + " " + r.name) + "</span>", "Give it from Users, then Manage",
      level === 3 ? button('data-droprank="' + r.id + '"', "Delete") : "")).join("") || "<p>No custom ranks yet.</p>";
  }

  async function loadOther() {
    const reports = await run(sb.rpc("admin_reports"));
    $("#adminReports").innerHTML = reports.map((r) => row("@" + esc(r.target) + " reported by @" + esc(r.reporter || "deleted"), esc(r.reason) + " · " + date(r.created_at),
      button('data-view="' + esc(r.target) + '"', "Profile"))).join("") || "<p>No reports.</p>";
    const list = await run(sb.from("announcements").select("*").order("id", { ascending: false }).limit(20));
    $("#adminAnnouncements").innerHTML = list.map((a) => row(esc(a.title), esc(a.body), level >= 2 ? button('data-unannounce="' + a.id + '"', "Delete") : "")).join("");
    $("#announceForm").hidden = level < 2;
  }

  const open = {
    overview, users: loadUsers, ranks: loadRanks, news: loadOther, reports: loadOther, cosmetics: async () => {}, beta: async () => {}
  };
  function show(tab) {
    $$(".admin-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.admin === tab));
    $$("[data-admin-panel]").forEach((p) => (p.hidden = p.dataset.adminPanel !== tab));
    open[tab]().catch(() => {});
  }

  function manage(u) {
    const actions = [["warn", "Warn (needs a reason)"], ["ban", "Ban for a number of days"], ["unban", "Unban"]];
    if (level >= 2) actions.push(["kick", "Kick (sign out everywhere)"], ["clear", "Clear warnings and ban"], ["rank:", "Remove custom rank"], ...ranks.map((r) => ["rank:" + r.id, "Give rank " + r.icon + " " + r.name]));
    if (level === 3) actions.unshift(["role:mod", "Make Moderator"], ["role:admin", "Make Admin"], ["role:none", "Remove staff role"]);
    ask({
      title: "Manage @" + u.username,
      html: '<div class="form-group"><label for="adminDo">Action</label><select id="adminDo" name="do">' + actions.map(([v, t]) => '<option value="' + v + '">' + esc(t) + "</option>").join("") + "</select></div>",
      fields: [{ name: "why", label: "Reason", max: 200, optional: true }, { name: "days", label: "Days (for a ban)", type: "number", value: "1", optional: true }],
      submit: "Apply",
      onSubmit: async (v) => {
        const [action, extra] = v.do.split(":");
        await must(action === "rank"
          ? sb.rpc("admin_rank", { action: "give", target: u.id, rank: extra ? +extra : null })
          : sb.rpc("admin_action", { target: u.id, action, detail: extra || v.why, days: action === "ban" ? Math.floor(+v.days) || 0 : 0 }));
        toast(action === "role" ? (extra === "none" ? "Staff role removed from @" : "@") + u.username + (extra === "none" ? "." : " is now " + (extra === "mod" ? "a Moderator." : "an Admin.")) : "Done.");
        await loadUsers();
        await A.refresh(true);
      }
    });
  }

  $("#panel-admin").addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.admin) show(d.admin);
    else if (d.view) A.lookup(d.view);
    else if (d.manage) { if (!ranks.length) await loadRanks(); manage(users.find((u) => u.id === d.manage)); }
    else if (d.droprank) { await run(sb.rpc("admin_rank", { action: "delete", rank: +d.droprank })); await loadRanks(); await A.refresh(true); }
    else if (d.unannounce) { await run(sb.rpc("admin_unannounce", { announcement: +d.unannounce })); await loadOther(); }
    else if (t.id === "prevUsers") { page--; await loadUsers(); }
    else if (t.id === "nextUsers") { page++; await loadUsers(); }
  });
  $("#adminSearch").addEventListener("input", () => { clearTimeout(timer); page = 0; timer = setTimeout(loadUsers, 300); });
  $("#rankForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await run(sb.rpc("admin_rank", { action: "create", name: $("#rankName").value, icon: $("#rankIcon").value, color: $("#rankColor").value }));
    e.target.reset();
    await loadRanks();
  });
  $("#announceForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await run(sb.rpc("admin_announce", { title: $("#announceTitle").value, body: $("#announceBody").value }));
    e.target.reset();
    toast("Announcement sent.");
    await loadOther();
  });
  $("#adminNav").addEventListener("click", () => show("overview"));
  $("#adminShortcut").addEventListener("click", () => { $("#openSettings").click(); $("#adminNav").click(); });
});
