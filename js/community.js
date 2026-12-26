// Cosmetics added by the owner and admins.
window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, must, escapeHtml: esc } = A;
  const $ = (s) => document.querySelector(s);
  const uid = state.me.id;
  const admin = ["owner", "admin"].includes(state.roles[uid]);
  const url = (path) => sb.storage.from("cosmetics").getPublicUrl(path).data.publicUrl;
  A.cosmeticUrl = url;
  // the database enforces this too
  $("#makeBox").hidden = !admin;

  // shrink to the right shape; small GIFs are kept as they are so they still move
  async function prepare(file, kind) {
    if (!/^image\/(png|webp|jpeg|gif)$/.test(file.type)) throw new Error("Use a PNG, WebP, JPG or GIF.");
    if (file.type === "image/gif") {
      if (file.size > 307200) throw new Error("GIFs need to be under 300 KB.");
      return file;
    }
    const img = await createImageBitmap(file);
    const [w, h] = kind === "banner" ? [600, 200] : kind === "badge" ? [64, 64] : [288, 288];
    const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const k = (kind === "banner" ? Math.max : Math.min)(w / img.width, h / img.height);
    canvas.getContext("2d").drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k);
    return new Promise((ok) => canvas.toBlob(ok, "image/webp", 0.85));
  }

  $("#makeForm").onsubmit = async (e) => {
    e.preventDefault();
    const button = $("#makeForm button"), file = $("#makeFile").files[0];
    if (!file) return toast("Choose a picture first.");
    button.disabled = true;
    try {
      const kind = $("#makeKind").value, blob = await prepare(file, kind);
      const path = uid + "/" + crypto.randomUUID() + "." + blob.type.split("/")[1];
      await must(sb.storage.from("cosmetics").upload(path, blob, { contentType: blob.type, cacheControl: "31536000" }));
      const { data: added, error } = await sb.from("custom_cosmetics").insert({ owner: uid, kind, name: $("#makeName").value.trim(), path }).select("id").single();
      if (error) {
        await sb.storage.from("cosmetics").remove([path]);
        throw new Error(error.code === "42501" ? "Only the owner and admins can add cosmetics." : error.message);
      }
      await must(sb.from("custom_cosmetics").update({ status: "approved" }).eq("id", added.id));
      window.dispatchEvent(new Event("yappz:cosmetics"));
      $("#makeForm").reset();
      toast("Added. Everyone can use it now.");
      await mine();
    } catch (err) {
      toast(err.message);
    } finally {
      button.disabled = false;
    }
  };

  async function remove(row) {
    await must(sb.from("custom_cosmetics").delete().eq("id", row.id));
    await sb.storage.from("cosmetics").remove([row.path]);
    window.dispatchEvent(new Event("yappz:cosmetics"));
  }
  const card = (row, actions) => '<div class="settings-row"><div class="label"><div class="title"><img class="made" alt="" src="' + esc(url(row.path)) + '" />' + esc(row.name) +
    '</div><div class="desc">' + row.kind + " · " + (row.status === "approved" ? "approved" : "waiting for approval") + '</div></div><div class="value">' + actions + "</div></div>";
  const button = (act, id, text) => '<button type="button" class="edit-btn" data-' + act + '="' + id + '">' + text + "</button>";

  let own = [], queue = [];
  async function mine() {
    own = await run(sb.from("custom_cosmetics").select("*").eq("owner", uid).order("id"));
    $("#myMade").innerHTML = own.map((r) => card(r, button("remove", r.id, "Delete"))).join("");
  }
  async function review() {
    if (!admin) return;
    queue = await run(sb.from("custom_cosmetics").select("*").order("status", { ascending: false }).order("id", { ascending: false }).limit(100));
    $("#adminCosmetics").innerHTML = queue.map((r) => card(r, (r.status === "pending" ? button("approve", r.id, "Approve") : "") + button("remove", r.id, r.status === "pending" ? "Reject" : "Remove"))).join("") || "<p>Nothing to review.</p>";
  }
  for (const id of ["#myMade", "#adminCosmetics"]) {
    $(id).onclick = async (e) => {
      const approve = e.target.dataset.approve, gone = e.target.dataset.remove;
      if (!approve && !gone) return;
      const row = [...own, ...queue].find((r) => String(r.id) === (approve || gone));
      if (approve) {
        await run(sb.from("custom_cosmetics").update({ status: "approved" }).eq("id", row.id));
        window.dispatchEvent(new Event("yappz:cosmetics"));
      } else await remove(row);
      await mine();
      await review();
    };
  }
  document.querySelector('[data-admin="cosmetics"]')?.addEventListener("click", review);
  mine();
});
