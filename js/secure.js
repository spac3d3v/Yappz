// Encryption setup, feedback, and the staff tools for beta testing (invites, feedback, backup).
window.addEventListener("yappz:ready", async () => {
  const A = window.App;
  const { state, run, toast, must, ask, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const C = window.YappzCrypto;
  const level = { owner: 3, admin: 2, mod: 1 }[state.roles[uid]] || 0;

  // ---------- keys ----------
  async function myPublicKey() {
    return (await must(sb.from("profiles").select("public_key").eq("id", uid).maybeSingle()))?.public_key || null;
  }
  async function makeKeys() {
    const code = C.newCode();
    const made = await C.create(uid, code);
    ask({
      title: "Save your recovery code",
      text: "It opens your encrypted messages on a new device and resets your password. Nobody can get it back for you.",
      html: '<p class="recovery">' + code + '</p><button type="button" class="btn secondary" id="copyCode">Copy</button><label class="check"><input type="checkbox" id="codeSaved" /> I saved it somewhere safe</label>',
      submit: "Turn on encryption",
      onSubmit: async () => {
        if (!$("#codeSaved").checked) throw new Error("Save the code first, then tick the box.");
        await must(sb.rpc("set_keys", made.server));
        await made.keep();
        toast("Your messages are now encrypted.");
        window.dispatchEvent(new Event("yappz:unlocked"));
      }
    });
    $("#copyCode").onclick = () => navigator.clipboard?.writeText(code).then(() => toast("Copied."), () => {});
  }
  function restore(publicKey) {
    ask({
      title: "Enter your recovery code",
      text: "This device needs it to read your encrypted messages.",
      html: '<div class="form-group"><input id="codeIn" autocomplete="off" spellcheck="false" maxlength="30" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Recovery code" /></div><label class="check"><input type="checkbox" id="codeLost" /> I lost it. Make new keys (old encrypted messages can never be read again)</label>',
      submit: "Unlock",
      onSubmit: async () => {
        if ($("#codeLost").checked) return void setTimeout(makeKeys, 0);
        const row = await must(sb.rpc("my_keys"));
        try { await C.restore(uid, $("#codeIn").value, row, publicKey); } catch { throw new Error("That code isn't right."); }
        window.dispatchEvent(new Event("yappz:unlocked"));
      }
    });
  }
  async function setup() {
    const publicKey = await myPublicKey();
    if (await C.load(uid, publicKey)) return window.dispatchEvent(new Event("yappz:unlocked"));
    publicKey ? restore(publicKey) : await makeKeys();
  }
  A.unlock = () => setup().catch((e) => toast(e.message));
  // wait until the terms screen and any pop-up are out of the way
  const whenFree = () => ($("#gate").hidden && !$("dialog[open]") ? A.unlock() : setTimeout(whenFree, 700));
  setTimeout(whenFree, 600);

  $("#lockBtn").onclick = async () => {
    const theirs = state.keys[state.dm];
    if (!C.ready) return A.unlock();
    if (!theirs) return toast("They haven't turned on encryption yet, so this chat isn't encrypted.");
    ask({ title: "Encrypted chat", text: "If you both see the same safety number, nobody is sitting in the middle. Compare it in person or on a call.",
      html: '<p class="recovery">' + (await C.safetyNumber(theirs)) + "</p>", submit: "Done", onSubmit: () => {} });
  };
  $("#newKeys").onclick = () => ask({ title: "Make new keys?", text: "You get a new recovery code. Encrypted messages sent before now can never be read again.",
    submit: "Make new keys", danger: true, onSubmit: () => void setTimeout(makeKeys, 0) });

  // ---------- feedback ----------
  $("#feedbackForm").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.from("feedback").insert({ user_id: uid, kind: $("#feedbackKind").value, body: $("#feedbackBody").value.trim() });
    if (error) return toast(error.code === "42501" ? "That's a lot for one day. Try again tomorrow." : error.message);
    $("#feedbackForm").reset();
    toast("Thanks, sent.");
  };

  // ---------- staff: invites, feedback, backup ----------
  if (level < 2) return;
  $('[data-admin="beta"]').hidden = false;
  $("#backupBox").hidden = level < 3;
  const small = (attr, text) => '<button type="button" class="edit-btn" ' + attr + ">" + text + "</button>";
  const line = (title, desc, buttons) => '<div class="settings-row"><div class="label"><div class="title">' + title + '</div><div class="desc">' + desc + '</div></div><div class="value">' + buttons + "</div></div>";
  const link = (code) => new URL("landing.html?invite=" + code, location.href).href;
  async function invites(action = "list", code = "") {
    const data = await run(sb.rpc("admin_invite", { action, code }));
    $("#inviteOnly").classList.toggle("on", !!data.required);
    $("#inviteList").innerHTML = (data.codes || []).map((i) => line(esc(i.code), "Used " + i.uses + (i.uses === 1 ? " time" : " times"),
      small('data-copy="' + esc(i.code) + '"', "Copy link") + small('data-drop="' + esc(i.code) + '"', "Delete"))).join("") || "<p>No codes yet.</p>";
  }
  async function feedback() {
    const list = await run(sb.from("feedback").select("id, user_id, kind, body, created_at").order("id", { ascending: false }).limit(100));
    $("#feedbackList").innerHTML = list.map((f) => line(esc(f.kind) + " · " + esc(f.user_id === uid ? state.me.username : A.byId(f.user_id)?.username || f.user_id.slice(0, 8)),
      esc(f.body), small('data-done="' + f.id + '"', "Done"))).join("") || "<p>No feedback yet.</p>";
  }
  $('[data-admin="beta"]').addEventListener("click", () => Promise.all([invites(), feedback()]).catch(() => {}));
  $("#inviteOnly").onclick = () => invites($("#inviteOnly").classList.contains("on") ? "off" : "on");
  $("#newInvite").onclick = () => invites("create");
  $("#inviteList").onclick = (e) => {
    const { copy, drop } = e.target.dataset;
    if (copy) navigator.clipboard?.writeText(link(copy)).then(() => toast("Link copied."), () => toast(link(copy)));
    if (drop) invites("delete", drop);
  };
  $("#feedbackList").onclick = async (e) => {
    if (!e.target.dataset.done) return;
    await run(sb.from("feedback").delete().eq("id", e.target.dataset.done));
    await feedback();
  };
  $("#backupBtn").onclick = async () => {
    const data = await run(sb.rpc("owner_backup"));
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "yappz-backup-" + new Date().toISOString().slice(0, 10) + ".json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
});
