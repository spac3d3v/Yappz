window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, ask, must, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  let groups = new Map(), viewing = null, timer;

  const name = (id) => (id === uid ? "Your story" : A.byId(id)?.display_name || "Friend");
  const face = (id) => A.avatarUrl(id === uid ? state.me.avatar_path : A.byId(id)?.avatar_path, id);

  async function load() {
    const since = new Date(Date.now() - 86400000).toISOString();
    const { data, error } = await sb.from("stories").select("*").gt("created_at", since).order("id");
    if (error || !Array.isArray(data)) return;
    groups = new Map();
    for (const story of data) groups.set(story.user_id, [...(groups.get(story.user_id) || []), story]);
    $("#storyBar").hidden = false;
    const ids = [...groups.keys()].filter((id) => id !== uid);
    $("#storyBar").innerHTML = '<button type="button" class="story-add" data-add><span class="story-ring">+</span>Add story</button>' +
      [...(groups.has(uid) ? [uid] : []), ...ids].map((id) =>
        '<button type="button" data-story="' + id + '"><span class="story-ring"><img alt="" src="' + esc(face(id)) + '" /></span>' + esc(name(id)) + "</button>").join("");
  }

  async function cleanUp() {
    const since = new Date(Date.now() - 86400000).toISOString();
    const { data } = await sb.from("stories").select("id, path").eq("user_id", uid).lt("created_at", since);
    for (const old of data || []) {
      if (old.path) await sb.storage.from("stories").remove([old.path]);
      await sb.from("stories").delete().eq("id", old.id);
    }
  }

  function add() {
    ask({
      title: "Add to your story",
      text: "Friends can see it for 24 hours. Stories are not end-to-end encrypted.",
      html: '<div class="form-group"><label for="storyText">Text</label><textarea id="storyText" name="body" maxlength="200" rows="3"></textarea></div>' +
        '<div class="form-group"><label for="storyFile">Picture (optional)</label><input type="file" id="storyFile" name="picture" accept="image/png,image/jpeg,image/webp" /></div>',
      submit: "Share",
      onSubmit: async (v) => {
        const body = v.body.trim();
        const file = v.picture?.size ? v.picture : null;
        if (!body && !file) throw new Error("Write something or pick a picture.");
        let path = null;
        if (file) {
          const blob = await window.YappzCrop(file, [720, 1280], false);
          if (!blob) throw new Error("No picture chosen.");
          path = uid + "/" + crypto.randomUUID() + "." + blob.type.split("/")[1];
          await must(sb.storage.from("stories").upload(path, blob, { contentType: blob.type }));
        }
        const { error } = await sb.from("stories").insert({ user_id: uid, body, path });
        if (error) {
          if (path) await sb.storage.from("stories").remove([path]);
          throw new Error(error.code === "42501" ? "You can share 5 stories a day." : error.message);
        }
        await load();
      }
    });
  }

  function close() {
    clearTimeout(timer);
    viewing = null;
    $("#storyViewer").hidden = true;
  }

  async function show() {
    clearTimeout(timer);
    const list = viewing && groups.get(viewing.user);
    const story = list?.[viewing.index];
    if (!story) return close();
    $("#storyViewer").hidden = false;
    $("#storyWho").textContent = name(viewing.user);
    $("#storyBars").innerHTML = list.map((_, i) => '<i class="' + (i < viewing.index ? "done" : i === viewing.index ? "now" : "") + '"></i>').join("");
    $("#storyText2").textContent = story.body;
    $("#storyDelete").hidden = viewing.user !== uid;
    const img = $("#storyImage");
    img.hidden = true;
    if (story.path) {
      const { data } = await sb.storage.from("stories").createSignedUrl(story.path, 600);
      if (viewing && groups.get(viewing.user)?.[viewing.index] === story && data) {
        img.src = data.signedUrl;
        img.hidden = false;
      }
    }
    timer = setTimeout(() => step(1), 6000);
  }

  function step(by) {
    if (!viewing) return;
    viewing.index = Math.max(0, viewing.index + by);
    show();
  }

  $("#storyBar").onclick = (e) => {
    if (e.target.closest("[data-add]")) return add();
    const button = e.target.closest("[data-story]");
    if (!button) return;
    viewing = { user: button.dataset.story, index: 0 };
    show();
  };
  $("#storyClose").onclick = close;
  $("#storyNext").onclick = () => step(1);
  $("#storyPrev").onclick = () => step(-1);
  $("#storyDelete").onclick = async () => {
    const story = groups.get(uid)?.[viewing?.index];
    if (!story) return;
    close();
    if (story.path) await sb.storage.from("stories").remove([story.path]);
    await run(sb.from("stories").delete().eq("id", story.id));
    toast("Story deleted.");
    await load();
  };
  document.addEventListener("keydown", (e) => e.key === "Escape" && close());
  window.addEventListener("yappz:social", load);
  cleanUp().then(load);
});
