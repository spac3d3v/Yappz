window.addEventListener("yappz:ready", () => {
  const { state, run, toast, ask, must, escapeHtml: esc, send } = window.App;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;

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

  const CODE = /\.(txt|md|js|mjs|ts|jsx|tsx|py|java|c|h|cpp|cs|go|rs|rb|php|html|css|json|sql|sh|lua|yml|yaml|toml|xml|kt|swift)$/i;
  const tray = [];
  const file = $("#chatFile"), zone = $("#page-dm"), box = $("#attachTray");

  function drawTray() {
    box.hidden = !tray.length;
    box.innerHTML = tray.map((item, i) => '<div class="attach">' + (item.url ? '<img alt="" src="' + item.url + '" />' : '<span class="file-icon">&lt;/&gt;</span>') +
      '<span class="attach-name">' + esc(item.file.name || "Pasted image") + "</span><small>" + Math.max(1, Math.round(item.file.size / 1024)) + " KB</small>" +
      '<button type="button" data-drop="' + i + '" aria-label="Remove attachment">&times;</button></div>').join("");
  }
  const forget = (item) => item.url && URL.revokeObjectURL(item.url);
  async function queue(files) {
    if (!state.dm) return;
    for (const f of [...files]) {
      if (tray.length >= 4) { toast("You can attach up to 4 files at once."); break; }
      if (/^image\/(png|jpeg|gif|webp)$/.test(f.type)) tray.push({ file: f, url: URL.createObjectURL(f) });
      else if (CODE.test(f.name)) {
        const text = f.size <= 8000 ? await f.text() : "";
        const message = "```" + f.name.split(".").pop().toLowerCase() + "\n" + text.replace(/```/g, "`\u200b``").replace(/\n+$/, "") + "\n```";
        if (!text || message.length > 2000) toast(f.name + " is too long. Code files can be up to about 1,900 characters.");
        else tray.push({ file: f, message });
      } else toast("Attach images or text and code files.");
    }
    drawTray();
  }

  async function sendImage(item, to) {
    const blob = await shrink(item.file);
    if (blob.size > 2 * 1024 * 1024) throw new Error("That file is too big (2 MB limit).");
    const path = uid + "/" + to + "/" + crypto.randomUUID() + "." + blob.type.split("/")[1];
    const res = await sb.storage.from("chat").upload(path, blob, { contentType: blob.type });
    if (res.error) throw new Error("Upload failed. You can keep 25 images: delete an old image message to make room.");
    try { await send("yappz-file:" + path, to); }
    catch (err) { await sb.storage.from("chat").remove([path]); throw err; }
  }

  let sending = false;
  window.App.sendAttachments = async (to) => {
    if (sending || !tray.length) return;
    sending = true;
    box.classList.add("sending");
    try {
      while (tray.length) {
        const item = tray[0];
        if (item.message) await send(item.message, to);
        else await sendImage(item, to);
        forget(tray.shift());
        drawTray();
      }
    } catch (err) {
      toast(err.message);
    } finally {
      sending = false;
      box.classList.remove("sending");
    }
  };

  box.onclick = (e) => {
    const i = e.target.dataset.drop;
    if (i === undefined || sending) return;
    forget(tray.splice(+i, 1)[0]);
    drawTray();
  };
  window.addEventListener("yappz:chat", () => { if (sending) return; tray.splice(0).forEach(forget); drawTray(); });
  $("#attachBtn").onclick = () => file.click();
  file.onchange = () => { const list = [...file.files]; file.value = ""; queue(list); };
  $("#messageInput").addEventListener("paste", (e) => {
    if (e.clipboardData.files.length) { e.preventDefault(); queue(e.clipboardData.files); }
  });
  let depth = 0;
  const drag = (on) => zone.classList.toggle("dragging", on);
  zone.addEventListener("dragenter", (e) => { e.preventDefault(); depth++; drag(true); });
  zone.addEventListener("dragover", (e) => e.preventDefault());
  zone.addEventListener("dragleave", () => { if (--depth <= 0) drag(false); });
  zone.addEventListener("drop", (e) => {
    e.preventDefault(); depth = 0; drag(false);
    if (e.dataTransfer.files.length) return queue(e.dataTransfer.files);
    const link = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    if (link) sendGif(link.split("\n")[0]);
  });
  ["dragover", "drop"].forEach((t) => window.addEventListener(t, (e) => e.preventDefault()));
});
