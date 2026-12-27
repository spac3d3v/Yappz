window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, ask, must, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const C = window.YappzCrypto;
  const COLOURS = [["#7a5cc9", "Grape"], ["#2f7fc9", "Ice"], ["#1f8a70", "Pine"], ["#c2557a", "Berry"], ["#c96a1f", "Amber"], ["#4a5568", "Slate"]];
  let spaces = [], current = null, channel = null, board = false, posts = [], lastHtml = "";

  const spaceById = (id) => spaces.find((s) => s.id === id);
  A.spaceById = spaceById;
  A.spaceMember = (id) => spaces.flatMap((s) => s.members).find((m) => m.id === id);
  const open = () => $("#page-space").classList.contains("active");
  const owner = () => current?.owner_id === uid;
  const upgraded = () => !!current && "colour" in current;
  const room = () => current?.channels.find((c) => c.id === channel);
  const initials = (name) => name.split(/\s+/).map((w) => [...w][0]).join("").slice(0, 2).toUpperCase();
  const encrypted = (space) => space.kind === "group" && C.ready && space.members.every((m) => m.public_key);
  const iconUrl = (path) => sb.storage.from("icons").getPublicUrl(path).data.publicUrl;
  const badge = (s) => '<span class="space-icon" style="--space:' + esc(s.colour || "#7a5cc9") + '">' +
    (s.icon_path ? '<img alt="" src="' + esc(iconUrl(s.icon_path)) + '" />' : esc(initials(s.name))) + "</span>";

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
    const item = (s) => '<div class="dm-item' + (current?.id === s.id && open() ? " active" : "") + '" data-space="' + s.id + '" tabindex="0">' +
      badge(s) + '<div class="name">' + esc(s.name) + "</div></div>";
    for (const kind of ["group", "server"]) {
      const list = spaces.filter((s) => s.kind === kind);
      $("#" + kind + "List").innerHTML = list.map(item).join("") ||
        '<p class="none">' + (kind === "group" ? "No groups yet." : "No servers yet.") + "</p>";
    }
  }

  async function load() {
    const { data, error } = await sb.rpc("my_spaces");
    if (error || !Array.isArray(data)) return;
    spaces = data;
    if (current) {
      current = spaceById(current.id) || null;
      if (current) {
        if (!room()) await openSpace(current.id);
        else renderHead();
      } else if (open()) A.showPage("friends");
    }
    renderNav();
  }

  function renderHead() {
    const s = current, server = s.kind === "server";
    A.setTitle(s.name);
    $("#page-space").style.setProperty("--space", s.colour || "#7a5cc9");
    $("#spaceBadge").innerHTML = badge(s);
    $("#spaceName").textContent = s.name;
    $("#spaceAbout").textContent = s.about || "";
    $("#spaceInfo").textContent = s.members.length + (s.members.length === 1 ? " member. " : " members. ") +
      (encrypted(s) ? "End-to-end encrypted." : server ? "Messages here are not encrypted." : "Not encrypted until everyone sets up a recovery code.");
    $("#spaceCall").hidden = $("#spaceVideo").hidden = server;
    $("#spaceInvite").hidden = !server;
    $("#spaceSettings").hidden = !owner() || !upgraded();
    const rooms = server ? s.channels.map((c) => c.kind === "voice"
      ? '<button type="button" class="voice" data-voice="' + c.id + '" title="Drop in to talk"><i class="fa-solid fa-volume-high"></i> ' + esc(c.name) + "</button>"
      : '<button type="button" data-channel="' + c.id + '" aria-pressed="' + (!board && c.id === channel) + '">' +
        (c.locked ? '<i class="fa-solid fa-bullhorn"></i>' : "#") + " " + esc(c.name) + "</button>").join("") : "";
    $("#spaceChannels").innerHTML = rooms +
      (upgraded() ? '<button type="button" data-do="board" aria-pressed="' + board + '"><i class="fa-solid fa-thumbtack"></i> Board</button>' : "") +
      (server && owner() ? '<span class="spacer"></span><button type="button" class="quiet" data-do="add">New room</button>' +
        (upgraded() ? '<button type="button" class="quiet" data-do="edit">Edit this room</button>' : "") : "");
    const shut = room()?.locked && !owner();
    const input = $("#spaceInput");
    input.disabled = shut;
    input.placeholder = shut ? "Only the owner can post in this room" : "Say something in " + (server ? room()?.name : s.name);
    $("#spaceComposer").hidden = board;
  }

  function renderPosts(stick) {
    const box = $("#spaceMessages");
    const bottom = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    let previous = null;
    const tool = (name, icon, label) => '<button type="button" data-do="' + name + '" title="' + label + '" aria-label="' + label + '"><i class="fa-solid ' + icon + '"></i></button>';
    const html = posts.map((p) => {
      const who = current.members.find((m) => m.id === p.sender_id) || { display_name: "Former member", avatar_path: null, username: "" };
      const at = new Date(p.created_at);
      const mine = p.sender_id === uid;
      const grouped = !board && previous && previous.sender_id === p.sender_id && at - new Date(previous.created_at) < 300000;
      previous = p;
      const tools = (upgraded() && (mine || owner()) ? tool("pin", "fa-thumbtack", p.pinned ? "Take off the board" : "Pin to the board") : "") +
        (mine ? tool("delete", "fa-trash", "Delete message") : "");
      return '<div class="message' + (grouped ? " grouped" : "") + (mine ? " mine" : "") + '" data-post="' + p.id + '" data-pinned="' + !!p.pinned + '"><div class="gutter">' +
        (grouped ? "" : '<div class="face" data-name="' + esc(who.username) + '"><img alt="" src="' + esc(A.avatarUrl(who.avatar_path, p.sender_id)) + '" /></div>') +
        '</div><div class="body">' + (grouped ? "" : '<div class="head"><span class="author" data-name="' + esc(who.username) + '">' + esc(who.display_name) + "</span><time>" +
        at.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + "</time></div>") +
        '<div class="text">' + A.formatText(p.plain) + "</div></div>" + (tools ? '<div class="msg-actions">' + tools + "</div>" : "") + "</div>";
    }).join("") || '<div class="empty-friends"><h3>' + (board ? "Nothing pinned yet" : "Start the yapping") + "</h3><p>" +
      (board ? "Pin a message to keep it here for everyone." : "Your message will be the first one here.") + "</p></div>";
    if (html === lastHtml) return;
    lastHtml = html;
    box.innerHTML = html;
    if (bottom) box.scrollTop = box.scrollHeight;
  }

  async function loadPosts(stick) {
    const space = current, id = channel, pinned = board;
    let query = sb.from("posts").select("*");
    query = pinned ? query.in("channel_id", space.channels.map((c) => c.id)).eq("pinned", true) : query.eq("channel_id", id);
    const data = await run(query.order("id", { ascending: false }).limit(60));
    const opened = await Promise.all(data.reverse().map(unseal));
    if (current?.id !== space.id || id !== channel || pinned !== board) return;
    posts = opened;
    renderPosts(stick);
  }

  async function openSpace(id, channelId, showBoard = false) {
    current = spaceById(id);
    if (!current) return;
    channel = channelId || current.channels.find((c) => c.kind !== "voice").id;
    board = showBoard;
    posts = [];
    lastHtml = "";
    $("#spaceMessages").innerHTML = "";
    A.showPage("space");
    renderHead();
    renderNav();
    await loadPosts(true);
  }

  const friendChecks = () => '<div class="friend-checks">' + (state.social.filter((s) => s.relation === "friend")
    .map((f) => '<label class="check"><input type="checkbox" name="f_' + f.id + '" /> ' + esc(f.display_name) + "</label>").join("") || "<p>Add some friends first.</p>") + "</div>";
  const field = (id, label, html) => '<div class="form-group"><label for="' + id + '">' + label + "</label>" + html + "</div>";
  const swatches = (picked) => '<div class="form-group"><label>Colour</label><div class="swatches">' + COLOURS.map(([hex, name]) =>
    '<label title="' + name + '"><input type="radio" name="colour" value="' + hex + '" aria-label="' + name + '"' + (hex === picked ? " checked" : "") + ' /><span style="background:' + hex + '"></span></label>').join("") + "</div></div>";
  const picture = field("spaceFile", "Picture (optional)", '<input type="file" id="spaceFile" name="picture" accept="image/png,image/jpeg,image/webp" />');

  async function upload(file) {
    const blob = await window.YappzCrop(file, [192, 192], false);
    if (!blob) return null;
    const path = uid + "/" + crypto.randomUUID() + "." + blob.type.split("/")[1];
    await must(sb.storage.from("icons").upload(path, blob, { contentType: blob.type }));
    return path;
  }

  async function save(id, values) {
    await must(sb.rpc("update_space", { space: id, ...values }));
    await load();
  }

  function create(kind) {
    const group = kind === "group";
    ask({
      title: group ? "New group chat" : "Build a server",
      text: group ? "Pick up to 9 friends." : "Name it, give it a colour, then invite people with a code.",
      html: field("spaceName", "Name", '<input id="spaceName" name="name" maxlength="40" required />') +
        (group ? friendChecks() : field("spaceAboutIn", "What is it for?", '<input id="spaceAboutIn" name="about" maxlength="160" />') + swatches(COLOURS[0][0]) + picture),
      submit: group ? "Create group" : "Create server",
      onSubmit: async (v) => {
        const members = Object.keys(v).filter((k) => k.startsWith("f_")).map((k) => k.slice(2));
        const id = await must(sb.rpc("create_space", { kind, name: v.name, members }));
        const path = v.picture?.size ? await upload(v.picture).catch(() => null) : null;
        if (!group) await save(id, { name: v.name, about: v.about || "", colour: v.colour, icon_path: path })
          .catch(() => toast("Server made. Colour and picture aren't switched on yet."));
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

  function invite() {
    const code = current.invite;
    ask({
      title: "Invite people",
      text: "Anyone with this code can join " + current.name + ".",
      html: '<p class="recovery">' + esc(code) + "</p>" + (owner() && upgraded() ? '<label class="check"><input type="checkbox" name="fresh" /> Stop this code working and make a new one</label>' : ""),
      submit: "Copy code",
      onSubmit: async (v) => {
        if (v.fresh) {
          await must(sb.rpc("reset_invite", { space: current.id }));
          await load();
          toast("New code made. Open Invite to see it.");
        } else {
          await navigator.clipboard?.writeText(code).catch(() => {});
          toast("Code copied.");
        }
      }
    });
  }

  function settings() {
    const s = current;
    ask({
      title: "Settings for " + s.name,
      html: field("setName", "Name", '<input id="setName" name="name" maxlength="40" required value="' + esc(s.name) + '" />') +
        field("setAbout", "What is it for?", '<input id="setAbout" name="about" maxlength="160" value="' + esc(s.about || "") + '" />') +
        swatches(s.colour) + picture +
        (s.icon_path ? '<label class="check"><input type="checkbox" name="clear" /> Remove the picture</label>' : "") +
        field("setDelete", "To delete it for everyone, type its name", '<input id="setDelete" name="remove" autocomplete="off" />'),
      submit: "Save changes",
      onSubmit: async (v) => {
        if (v.remove) {
          if (v.remove !== s.name) throw new Error("The name doesn't match, so nothing was deleted.");
          await must(sb.rpc("delete_space", { space: s.id }));
          if (s.icon_path) await sb.storage.from("icons").remove([s.icon_path]);
          await load();
          return;
        }
        let path = v.clear ? null : s.icon_path;
        if (v.picture?.size) path = (await upload(v.picture)) || path;
        await save(s.id, { name: v.name, about: v.about, colour: v.colour || s.colour, icon_path: path });
        if (s.icon_path && s.icon_path !== path) await sb.storage.from("icons").remove([s.icon_path]);
      }
    });
  }

  function members() {
    const s = current;
    const others = state.social.filter((f) => f.relation === "friend" && !s.members.some((m) => m.id === f.id));
    ask({
      title: "Members",
      html: '<div class="friend-checks">' + s.members.map((m) => '<label class="check">' + (owner() && upgraded() && m.id !== uid ? '<input type="checkbox" name="k_' + m.id + '" /> Remove ' : "") +
          esc(m.display_name) + (m.id === s.owner_id ? " (owner)" : "") + "</label>").join("") + "</div>" +
        (others.length ? field("addFriend", "Add a friend", '<select id="addFriend" name="friend"><option value="">Nobody</option>' +
          others.map((f) => '<option value="' + f.id + '">' + esc(f.display_name) + "</option>").join("") + "</select>") : "") +
        '<label class="check"><input type="checkbox" name="leave" /> Leave this ' + s.kind + "</label>",
      submit: "Apply",
      onSubmit: async (v) => {
        if (v.leave) await must(sb.rpc("leave_space", { space: s.id }));
        else {
          for (const key of Object.keys(v).filter((k) => k.startsWith("k_"))) await must(sb.rpc("kick_member", { space: s.id, member: key.slice(2) }));
          if (v.friend) await must(sb.rpc("add_member", { space: s.id, friend: v.friend }));
        }
        await load();
      }
    });
  }

  const slug = (name) => name.trim().toLowerCase().replace(/\s+/g, "-");

  function addRoom() {
    ask({
      title: "New room",
      html: field("roomName", "Name (letters, numbers and dashes)", '<input id="roomName" name="name" maxlength="24" required />') +
        (upgraded() ? '<label class="check"><input type="radio" name="kind" value="text" checked /> Text room for messages</label>' +
        '<label class="check"><input type="radio" name="kind" value="voice" /> Voice room to drop in and talk</label>' : ""),
      submit: "Add room",
      onSubmit: async (v) => {
        await must(upgraded() ? sb.rpc("add_room", { space: current.id, name: slug(v.name), kind: v.kind })
          : sb.rpc("create_channel", { space: current.id, name: slug(v.name) }));
        await load();
      }
    });
  }

  function editRoom() {
    const c = room();
    const voices = current.channels.filter((x) => x.kind === "voice");
    ask({
      title: "Edit #" + c.name,
      html: field("roomName", "Name", '<input id="roomName" name="name" maxlength="24" required value="' + esc(c.name) + '" />') +
        '<label class="check"><input type="checkbox" name="locked"' + (c.locked ? " checked" : "") + " /> Announcements: only you can post</label>" +
        '<label class="check"><input type="checkbox" name="remove" /> Delete this room and its messages</label>' +
        (voices.length ? field("dropVoice", "Delete a voice room", '<select id="dropVoice" name="voice"><option value="">None</option>' +
          voices.map((x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>").join("") + "</select>") : ""),
      submit: "Save changes",
      onSubmit: async (v) => {
        if (v.voice) await must(sb.rpc("delete_room", { room: +v.voice }));
        if (v.remove) await must(sb.rpc("delete_room", { room: c.id }));
        else await must(sb.rpc("edit_room", { room: c.id, name: slug(v.name), locked: !!v.locked }));
        await load();
      }
    });
  }

  $("#newGroup").onclick = () => create("group");
  $("#newServer").onclick = () => create("server");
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
    const { channel: text, voice, do: action } = button.dataset;
    if (text) openSpace(current.id, +text);
    else if (voice) A.hangout(current, current.channels.find((c) => c.id === +voice));
    else if (action === "board") openSpace(current.id, channel, !board);
    else if (action === "add") addRoom();
    else if (action === "edit") editRoom();
  };
  $("#spaceMembers").onclick = members;
  $("#spaceInvite").onclick = invite;
  $("#spaceSettings").onclick = settings;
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
    const action = e.target.closest("[data-do]")?.dataset.do;
    if (!action) return;
    const el = e.target.closest("[data-post]");
    const id = +el.dataset.post;
    if (action === "delete") await run(sb.from("posts").delete().eq("id", id));
    if (action === "pin") {
      const pin = el.dataset.pinned !== "true";
      await run(sb.rpc("pin_post", { post: id, pin }));
      toast(pin ? "Pinned to the board." : "Taken off the board.");
    }
    await loadPosts();
  };

  sb.channel("spaces-" + uid)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, ({ new: row }) => {
      if (open() && !board && row.channel_id === channel) loadPosts();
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
