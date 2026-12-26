// Quests and the badges they give. Progress is worked out and awarded by the database.
window.addEventListener("yappz:ready", () => {
  const A = window.App;
  const { state, run, toast, escapeHtml: esc } = A;
  const QUESTS = {
    first_message: ["First words", "Send your first message"],
    chatter: ["Chatterbox", "Send 100 messages"],
    first_friend: ["First friend", "Make a friend"],
    squad: ["Squad", "Have 5 friends"],
    reactor: ["Reactor", "React to a message"],
    show_and_tell: ["Show and tell", "Send a picture or GIF"],
    all_about_me: ["All about me", "Set a picture and a bio"],
    dressed_up: ["Dressed up", "Wear an avatar frame"],
    regular: ["Regular", "Be a member for 7 days"],
    creator: ["Creator", "Get a cosmetic you made approved"],
  };
  const icon = (id) => '<img alt="" src="assets/quests/' + id + '.svg" />';
  A.badges = (ids) => ids.filter((id) => QUESTS[id]).map((id) =>
    '<span class="medal" title="' + esc(QUESTS[id][0] + ": " + QUESTS[id][1]) + '">' + icon(id) + "</span>").join("");

  let busy, timer;
  async function update() {
    if (busy) return;
    busy = true;
    try {
      const list = (await run(sb.rpc("quests"))) || [];
      const earned = list.filter((q) => q.earned && QUESTS[q.id]);
      for (const q of list) if (q.new && QUESTS[q.id]) { toast("Badge earned: " + QUESTS[q.id][0]); A.play?.("friend"); }
      document.getElementById("questList").innerHTML =
        "<h2>Quests</h2><p>" + earned.length + " of " + list.length + ' badges earned</p><div class="quests">' +
        list.filter((q) => QUESTS[q.id]).map((q) => '<div class="quest' + (q.earned ? " done" : "") + '">' + icon(q.id) +
          "<div><b>" + QUESTS[q.id][0] + "</b><span>" + QUESTS[q.id][1] + '</span><progress max="' + q.goal + '" value="' + (q.earned ? q.goal : q.have) + '"></progress></div>' +
          "<small>" + (q.earned ? "Earned" : q.have + " / " + q.goal) + "</small></div>").join("") + "</div>";
      document.getElementById("myBadges").innerHTML = A.badges(earned.map((q) => q.id));
    } finally {
      busy = false;
    }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(update, 1500); };
  ["yappz:sent", "yappz:social", "yappz:quest"].forEach((e) => window.addEventListener(e, soon));
  document.querySelectorAll('[data-page="quests"]').forEach((el) => el.addEventListener("click", update));
  update();
});
