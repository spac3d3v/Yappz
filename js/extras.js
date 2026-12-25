// Ranks, emoji / GIF / image tools and the staff panel. Uses window.App from app.js.
window.addEventListener("yappz:ready", () => {
  const { state, run, toast, ask, must, escapeHtml: esc, send } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;

  // ---------- emoji and GIF picker ----------
  const EMOJI = {
    Smileys: "😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤢 🤮 🥵 🥶 🥴 🤯 🤠 🥳 😎 🤓 😕 🙁 😮 😲 😳 🥺 😨 😰 😢 😭 😱 😖 😞 😤 😡 🤬 💀 💩 🤡 👻 👽 🤖",
    Hands: "👋 🤚 ✋ 🖖 👌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 👍 👎 ✊ 👊 👏 🙌 👐 🤝 🙏 💪 👀 🧠",
    Things: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💯 💢 💥 💫 💦 💤 🔥 ✨ ⭐ 🌈 ☀️ 🌙 ⚡ ❄️ 🎉 🎊 🎁 🎂 🍕 🍔 🍟 🌭 🍿 🍩 🍪 ☕ 🥤 ⚽ 🏀 🎮 🕹️ 🎲 🎧 🎤 🎸 🚗 🏎️ ✈️ 🚀 🏆 👑 🛡️ ✅ ❌ ❓ ❗",
    Animals: "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦅 🦉 🐺 🐴 🦄 🐝 🦋 🐢 🐍 🐙 🐠 🐬 🐳 🦈"
  };
  const picker = $("#picker");
  const recent = () => { try { return JSON.parse(localStorage.getItem("yappz-gifs")) || []; } catch { return []; } };

  function openPicker(tab) {
    if (!picker.hidden && picker.dataset.tab === tab) return (picker.hidden = true);
    picker.hidden = false;
    picker.dataset.tab = tab;
    $("#pickerBody").innerHTML = tab === "emoji"
      ? Object.entries(EMOJI).map(([name, list]) => "<h4>" + name + '</h4><div class="emoji-grid">' +
          list.split(" ").map((e) => '<button type="button" data-emoji="' + e + '">' + e + "</button>").join("") + "</div>").join("")
      : '<h4>Yappz GIFs</h4><div class="gif-grid gif-builtin">' + window.App.STICKERS.map((n) => '<button type="button" data-sticker="' + n + '"><img src="assets/gifs/' + n + '.gif" alt="' + n + '" /></button>').join("") + '</div><h4>From a link</h4><div class="gif-add"><input id="gifLink" placeholder="Paste a GIPHY or KLIPY GIF link" aria-label="GIF link" /><button type="button" class="btn" id="gifSend">Send</button></div>' +
        '<p class="section-note">You can also drop a GIF file onto the chat. Recently sent links:</p><div class="gif-grid">' +
        recent().map((u) => '<button type="button" data-gif="' + esc(u) + '"><img src="' + esc(u) + '" alt="GIF" /></button>').join("") + "</div>";
  }

  async function sendGif(link) {
    let url;
    try { url = new URL(link.trim()); } catch { return toast("That isn't a link."); }
    const gif = window.App.gifUrl(url);
    if (!gif) return toast("Use a GIPHY or KLIPY GIF link.");
    picker.hidden = true;
    await send(gif);
    try { localStorage.setItem("yappz-gifs", JSON.stringify([gif, ...recent().filter((u) => u !== gif)].slice(0, 12))); } catch {}
  }

  $("#emojiBtn").onclick = () => openPicker("emoji");
  $("#gifBtn").onclick = () => openPicker("gif");
  picker.addEventListener("click", (e) => {
    const emoji = e.target.closest("[data-emoji]"), gif = e.target.closest("[data-gif]"), sticker = e.target.closest("[data-sticker]");
    if (sticker) { picker.hidden = true; return send("yappz-gif:" + sticker.dataset.sticker); }
    if (emoji) {
      const box = $("#messageInput");
      box.setRangeText(emoji.dataset.emoji, box.selectionStart, box.selectionEnd, "end");
      box.focus();
    } else if (gif) sendGif(gif.dataset.gif);
    else if (e.target.id === "gifSend") sendGif($("#gifLink").value);
  });
  picker.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "gifLink") sendGif(e.target.value); });
  document.addEventListener("click", (e) => { if (!e.target.closest("#picker, #emojiBtn, #gifBtn")) picker.hidden = true; });

  // ---------- images: button, paste, drag and drop ----------
  // Still pictures are shrunk before upload to save storage. GIFs are kept as they are.
  async function shrink(file) {
    if (file.type === "image/gif") return file;
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.8));
    return blob && blob.size < file.size ? blob : file;
  }

  async function sendImage(file) {
    const to = state.dm;
    if (!to) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return toast("Only PNG, JPG, GIF and WebP images.");
    toast("Uploading…");
    const blob = await shrink(file);
    if (blob.size > 2 * 1024 * 1024) return toast("That file is too big (2 MB limit).");
    const path = uid + "/" + to + "/" + crypto.randomUUID() + "." + blob.type.split("/")[1];
    const res = await sb.storage.from("chat").upload(path, blob, { contentType: blob.type });
    if (res.error) return toast("Upload failed. You can keep 25 images: delete an old image message to make room.");
    try { await send("yappz-file:" + path, to); }
    catch { await sb.storage.from("chat").remove([path]); }
  }

  const sendAll = async (files) => { for (const f of [...files].slice(0, 4)) await sendImage(f); };
  const file = $("#chatFile"), zone = $("#page-dm");
  $("#attachBtn").onclick = () => file.click();
  file.onchange = () => { const list = [...file.files]; file.value = ""; sendAll(list); };
  $("#messageInput").addEventListener("paste", (e) => {
    if (e.clipboardData.files.length) { e.preventDefault(); sendAll(e.clipboardData.files); }
  });
  let depth = 0;
  const drag = (on) => zone.classList.toggle("dragging", on);
  zone.addEventListener("dragenter", (e) => { e.preventDefault(); depth++; drag(true); });
  zone.addEventListener("dragover", (e) => e.preventDefault());
  zone.addEventListener("dragleave", () => { if (--depth <= 0) drag(false); });
  zone.addEventListener("drop", (e) => {
    e.preventDefault(); depth = 0; drag(false);
    if (e.dataTransfer.files.length) return sendAll(e.dataTransfer.files);
    const link = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (link) sendGif(link.split("\n")[0]);
  });
  // a file dropped elsewhere shouldn't replace the app
  ["dragover", "drop"].forEach((t) => window.addEventListener(t, (e) => e.preventDefault()));

  // ---------- staff panel ----------
  const rank = { owner: 3, admin: 2, mod: 1 }[state.roles[uid]] || 0;
  $("#adminNav").hidden = !rank;
  if (!rank) return;
  let users = [];
  const date = (d) => (d ? new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never");

  async function loadUsers() {
    users = await run(sb.rpc("admin_users", { q: $("#adminSearch").value.trim() }));
    $("#adminUsers").innerHTML = users.map((u) =>
      '<div class="settings-row"><div class="label"><div class="title">' + esc(u.display_name) + " @" + esc(u.username) + (u.role ? " · " + u.role : "") +
      '</div><div class="desc">' + (u.email ? esc(u.email) + " · " : "") + "Joined " + date(u.created_at) + " · Seen " + date(u.last_seen) +
      " · " + u.warnings + " warnings" + (u.banned_until && new Date(u.banned_until) > new Date() ? " · BANNED until " + date(u.banned_until) : "") +
      '</div></div><div class="value"><button type="button" class="edit-btn" data-manage="' + u.id + '">Manage</button></div></div>').join("") || "<p>No one found.</p>";
  }

  async function loadReports() {
    const list = await run(sb.rpc("admin_reports"));
    $("#adminReports").innerHTML = list.map((r) =>
      '<div class="settings-row"><div class="label"><div class="title">@' + esc(r.target) + " reported by @" + esc(r.reporter || "deleted") +
      '</div><div class="desc">' + esc(r.reason) + " · " + date(r.created_at) + "</div></div></div>").join("") || "<p>No reports.</p>";
  }

  function manage(u) {
    const actions = [["warn", "Warn (needs a reason)"], ["ban", "Ban for a number of days"], ["unban", "Unban"]];
    if (rank >= 2) actions.push(["kick", "Kick (sign out everywhere)"], ["clear", "Clear warnings and ban"]);
    if (rank === 3) actions.push(["role:admin", "Make Admin"], ["role:mod", "Make Moderator"], ["role:none", "Remove rank"]);
    ask({
      title: "Manage @" + u.username,
      html: '<div class="form-group"><label for="adminDo">Action</label><select id="adminDo" name="do">' +
        actions.map(([v, t]) => '<option value="' + v + '">' + t + "</option>").join("") + "</select></div>",
      fields: [{ name: "why", label: "Reason", max: 200, optional: true }, { name: "days", label: "Days (for a ban)", type: "number", value: "1", optional: true }],
      submit: "Apply",
      onSubmit: async (v) => {
        const [action, role] = v.do.split(":");
        await must(sb.rpc("admin_action", { target: u.id, action, detail: role || v.why, days: action === "ban" ? Math.floor(+v.days) || 0 : 0 }));
        toast("Done.");
        await loadUsers();
      }
    });
  }

  $("#adminNav").addEventListener("click", () => { loadUsers(); loadReports(); });
  let timer;
  $("#adminSearch").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(loadUsers, 300); });
  $("#adminUsers").addEventListener("click", (e) => {
    const b = e.target.closest("[data-manage]");
    if (b) manage(users.find((u) => u.id === b.dataset.manage));
  });
});
