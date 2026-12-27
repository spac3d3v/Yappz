window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, ask, must, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const C = window.YappzCrypto;
  let spaces = [], current = null, channel = null, posts = [], lastHtml = "";

  const spaceById = (id) => spaces.find((s) => s.id === id);
  A.spaceById = spaceById;
  A.spaceMember = (id) => spaces.flatMap((s) => s.members).find((m) => m.id === id);
  const open = () => $("#page-space").classList.contains("active");
  const initials = (name) => name.split(/\s+/).map((w) => [...w][0]).join("").slice(0, 2).toUpperCase();
  const encrypted = (space) => space.kind === "group" && C.ready && space.members.every((m) => m.public_key);

  const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  async function seal(space, channelId, text) {
    if (space.kind !== "group" || !space.members.every((m) => m.public_key)) return text;
    if (!C.ready) {
      A.unlock?.();
      throw new Error("Unlock your encryption first.");
    }
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode(channelId + ">" + uid);
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, new TextEncoder().encode(text));
    const raw = b64(await crypto.subtle.exportKey("raw", key));
    const keys = {};
    for (const m of space.members) keys[m.id] = await C.seal(raw, m.public_key, uid, m.id);
    return "g1:" + JSON.stringify({ i: b64(iv), d: b64(data), k: keys });
  }

  async function unseal(post) {
    if (!post.content.startsWith("g1:")) return { ...post, plain: post.content };
    try {
      const box = JSON.parse(post.content.slice(3));
      const sender = current.members.find((m) => m.id === post.sender_id);
      const raw = await C.open(box.k[uid], sender.public_key, post.sender_id, uid);
      const key = await crypto.subtle.importKey("raw", unb64(raw), "AES-GCM", false, ["decrypt"]);
      const additionalData = new TextEncoder().encode(post.channel_id + ">" + post.sender_id);
      const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.i), additionalData }, key, unb64(box.d));
      return { ...post, plain: new TextDecoder().decode(data) };
    } catch {
      return { ...post, plain: "🔒 This message can't be read on this device." };
    }
  }

  function renderNav() {
    const item = (s) => '<div class="dm-item' + (current?.id === s.id && open() ? " active" : "") + '" data-space="' + s.id + '" tabindex="0"><span class="space-icon">' +
      esc(initials(s.name)) + '</span><div class="name">' + esc(s.name) + "</div></div>";
    for (const kind of ["group", "server"]) {
      const list = spaces.filter((s) => s.kind === kind);
      $("#" + kind + "List").innerHTML = list.map(item).join("");
    }
    $("#railServers").innerHTML = spaces.filter((s) => s.kind === "server").map((s) =>
      '<button type="button" class="rail-server' + (current?.id === s.id && open() ? " active" : "") + '" data-space="' + s.id + '" title="' + esc(s.name) + '">' + esc(initials(s.name)) + "</button>").join("");
  }

  async function load() {
    const { data, error } = await sb.rpc("my_spaces");
    if (error || !Array.isArray(data)) return;
    spaces = data;
    if (current) {
      current = spaceById(current.id) || null;
      if (current) renderHead();
      else if (open()) A.showPage("friends");
    }
    renderNav();
  }

  function renderHead() {
    A.setTitle(current.name);
    $("#spaceChannels").hidden = current.kind !== "server";
    $("#spaceChannels").innerHTML = current.channels.map((c) =>
      '<button type="button" data-channel="' + c.id + '" aria-pressed="' + (c.id === channel) + '"># ' + esc(c.name) + "</button>").join("") +
      (current.owner_id === uid ? '<button type="button" data-do="channel">+ Channel</button>' : "");
    $("#spaceCall").hidden = $("#spaceVideo").hidden = current.kind !== "group";
    $("#spaceInfo").textContent = current.members.length + (current.members.length === 1 ? " member · " : " members · ") +
      (encrypted(current) ? "End-to-end encrypted" : current.kind === "group" ? "Not encrypted until every member sets up a recovery code" : "Server chat is not encrypted");
    $("#spaceInput").placeholder = current.kind === "group" ? "Message " + current.name : "Message #" + current.channels.find((c) => c.id === channel)?.name;
  }

  function renderPosts(stick) {
    const box = $("#spaceMessages");
    const bottom = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    let previous = null;
    const html = posts.map((p) => {
      const who = current.members.find((m) => m.id === p.sender_id) || { display_name: "Former member", avatar_path: null, username: "" };
      const at = new Date(p.created_at);
      const grouped = previous && previous.sender_id === p.sender_id && at - new Date(previous.created_at) < 300000;
      previous = p;
      return '<div class="message' + (grouped ? " grouped" : "") + '" data-post="' + p.id + '"><div class="gutter">' +
        (grouped ? "" : '<div class="face" data-name="' + esc(who.username) + '"><img alt="" src="' + esc(A.avatarUrl(who.avatar_path, p.sender_id)) + '" /></div>') +
        '</div><div class="body">' + (grouped ? "" : '<div class="head"><span class="author" data-name="' + esc(who.username) + '">' + esc(who.display_name) + "</span><time>" +
        at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "</time></div>") +
        '<div class="text">' + A.formatText(p.plain) + "</div></div>" +
        (p.sender_id === uid ? '<div class="msg-actions"><button type="button" data-do="delete" aria-label="Delete message"><i class="fa-solid fa-trash"></i></button></div>' : "") + "</div>";
    }).join("") || '<div class="empty-friends"><h3>Say hello</h3><p>Nothing here yet.</p></div>';
    if (html === lastHtml) return;
    lastHtml = html;
    box.innerHTML = html;
    if (bottom) box.scrollTop = box.scrollHeight;
  }

  async function loadPosts(stick) {
    const id = channel;
    const data = await run(sb.from("posts").select("*").eq("channel_id", id).order("id", { ascending: false }).limit(60));
    const opened = await Promise.all(data.reverse().map(unseal));
    if (id !== channel) return;
    posts = opened;
    renderPosts(stick);
  }

  async function openSpace(id, channelId) {
    current = spaceById(id);
    if (!current) return;
    channel = channelId || current.channels[0].id;
    posts = [];
    lastHtml = "";
    $("#spaceMessages").innerHTML = "";
    A.showPage("space");
    renderHead();
    renderNav();
    await loadPosts(true);
  }

  function friendChecks() {
    const list = state.social.filter((s) => s.relation === "friend");
    return '<div class="friend-checks">' + (list.map((f) => '<label class="check"><input type="checkbox" name="f_' + f.id + '" /> ' + esc(f.display_name) + "</label>").join("") || "<p>Add some friends first.</p>") + "</div>";
  }

  function create(kind) {
    ask({
      title: kind === "group" ? "New group chat" : "New server",
      text: kind === "group" ? "Pick up to 9 friends." : "You can invite people with a code once it exists.",
      html: '<div class="form-group"><label for="spaceName">Name</label><input id="spaceName" name="name" maxlength="40" required /></div>' + (kind === "group" ? friendChecks() : ""),
      submit: "Create",
      onSubmit: async (v) => {
        const members = Object.keys(v).filter((k) => k.startsWith("f_")).map((k) => k.slice(2));
        const id = await must(sb.rpc("create_space", { kind, name: v.name, members }));
        await load();
        await openSpace(id);
      }
    });
  }

  function join() {
    ask({
      title: "Join a server",
      fields: [{ name: "code", label: "Invite code", max: 10 }],
      submit: "Join",
      onSubmit: async (v) => {
        const id = await must(sb.rpc("join_space", { code: v.code }));
        await load();
        await openSpace(id);
      }
    });
  }

  function details() {
    const s = current;
    const others = state.social.filter((f) => f.relation === "friend" && !s.members.some((m) => m.id === f.id));
    ask({
      title: s.name,
      html: (s.invite ? '<p>Invite code</p><p class="recovery">' + esc(s.invite) + "</p>" : "") +
        "<p>Members: " + s.members.map((m) => esc(m.display_name)).join(", ") + "</p>" +
        (others.length ? '<div class="form-group"><label for="addFriend">Add a friend</label><select id="addFriend" name="friend"><option value="">Nobody</option>' +
          others.map((f) => '<option value="' + f.id + '">' + esc(f.display_name) + "</option>").join("") + "</select></div>" : "") +
        '<label class="check"><input type="checkbox" name="leave" /> Leave this ' + s.kind + "</label>",
      submit: "Apply",
      onSubmit: async (v) => {
        if (v.leave) await must(sb.rpc("leave_space", { space: s.id }));
        else if (v.friend) await must(sb.rpc("add_member", { space: s.id, friend: v.friend }));
        await load();
      }
    });
  }

  $("#newGroup").onclick = () => create("group");
  $("#newServer").onclick = () => create("server");
  $("#addServerBtn").onclick = () => create("server");
  $("#joinServer").onclick = join;
  document.querySelector(".explore-btn").onclick = join;
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-space]");
    if (el) openSpace(+el.dataset.space);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches(".dm-item[data-space]")) openSpace(+e.target.dataset.space);
  });
  $("#spaceChannels").onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.dataset.channel) return openSpace(current.id, +button.dataset.channel);
    ask({
      title: "New channel",
      fields: [{ name: "name", label: "Name (letters, numbers and dashes)", max: 24 }],
      submit: "Create",
      onSubmit: async (v) => {
        await must(sb.rpc("create_channel", { space: current.id, name: v.name.trim().replace(/\s+/g, "-") }));
        await load();
      }
    });
  };
  $("#spaceDetails").onclick = details;
  $("#spaceCall").onclick = () => A.groupCall(current, false);
  $("#spaceVideo").onclick = () => A.groupCall(current, true);

  $("#spaceComposer").onsubmit = async (e) => {
    e.preventDefault();
    const input = $("#spaceInput");
    const text = input.value.trim();
    if (!text || !current) return;
    input.value = "";
    try {
      await must(sb.from("posts").insert({ channel_id: channel, sender_id: uid, content: await seal(current, channel, text) }));
      await loadPosts(true);
    } catch (err) {
      input.value = text;
      toast(err.code === "42501" ? "You're sending too fast or can't post here." : err.message);
    }
  };
  $("#spaceInput").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("#spaceComposer").requestSubmit();
    }
  };
  $("#spaceMessages").onclick = async (e) => {
    const name = e.target.closest("[data-name]")?.dataset.name;
    if (name) return A.lookup?.(name);
    const copy = e.target.closest('[data-do="copy"]');
    if (copy) return navigator.clipboard?.writeText(copy.closest(".code-block").querySelector("code").textContent).then(() => toast("Copied."), () => {});
    if (e.target.closest('[data-do="delete"]')) {
      const id = +e.target.closest("[data-post]").dataset.post;
      await run(sb.from("posts").delete().eq("id", id));
      await loadPosts();
    }
  };

  sb.channel("spaces-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, ({ new: row }) => {
      if (open() && row.channel_id === channel) loadPosts();
      else if (row.sender_id !== uid) {
        const space = spaces.find((s) => s.channels.some((c) => c.id === row.channel_id));
        if (space && state.presence !== "dnd") {
          toast("New message in " + space.name);
          A.play?.("message");
        }
      }
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "space_members" }, () => load())
    .subscribe();
  window.addEventListener("yappz:unlocked", () => {
    if (current && open()) {
      renderHead();
      loadPosts();
    }
  });
  window.addEventListener("yappz:page", renderNav);
  setInterval(() => !document.hidden && load(), 60000);
  load();
});
