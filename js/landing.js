(() => {
  const $ = (id) => document.getElementById(id);
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const addOption = (select, value, text) => select.add(new Option(text, value));
  months.forEach((name, i) => addOption($("regMonth"), i + 1, name));
  for (let d = 1; d <= 31; d++) addOption($("regDay"), d, d);
  const thisYear = new Date().getFullYear();
  for (let y = thisYear; y >= thisYear - 100; y--) addOption($("regYear"), y, y);

  function showCard(id) {
    ["loginCard", "registerCard", "mfaCard", "resetCard"].forEach((c) => ($(c).hidden = c !== id));
  }

  function say(id, text, ok) {
    const el = $(id);
    el.textContent = text || "";
    el.classList.toggle("ok", !!ok);
  }

  async function busy(form, fn) {
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      say(form.dataset.msg, err.message || "Something went wrong. Try again.");
    } finally {
      btn.disabled = false;
    }
  }

  async function callFunction(name, body) {
    const { data, error } = await sb.functions.invoke(name, { body });
    if (error) {
      const reason = await error.context?.json?.().catch(() => null);
      throw new Error(reason?.error || "Couldn't reach the server. Try again.");
    }
    return data;
  }

  // Go to the app, asking for the 2FA code first if the account needs one.
  async function enter() {
    const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    if (data.nextLevel === "aal2" && data.currentLevel !== "aal2") {
      showCard("mfaCard");
      $("mfaCode").focus();
      return;
    }
    location.replace("index.html");
  }

  $("showRegister").addEventListener("click", () => showCard("registerCard"));
  $("showLogin").addEventListener("click", () => showCard("loginCard"));
  $("mfaCancel").addEventListener("click", async () => {
    await sb.auth.signOut({ scope: "local" });
    showCard("loginCard");
  });

  $("loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    say("loginMsg", "");
    busy(e.target, async () => {
      const identity = $("loginIdentity").value.trim();
      const password = $("loginPassword").value;
      if (identity.includes("@")) {
        const { error } = await sb.auth.signInWithPassword({ email: identity, password });
        if (error) throw error;
      } else {
        const data = await callFunction("username-login", { username: identity, password });
        const { error: sessionError } = await sb.auth.setSession(data);
        if (sessionError) throw sessionError;
      }
      await enter();
    });
  });

  $("registerForm").addEventListener("submit", (e) => {
    e.preventDefault();
    say("regMsg", "");
    busy(e.target, async () => {
      const username = $("regUsername").value.trim().toLowerCase();
      if (!/^[a-z0-9_.]{2,32}$/.test(username)) {
        throw new Error("Usernames are 2-32 letters, numbers, dots or underscores.");
      }
      const y = +$("regYear").value, m = +$("regMonth").value, d = +$("regDay").value;
      const born = new Date(y, m - 1, d);
      if (born.getMonth() !== m - 1) throw new Error("That date doesn't exist.");
      const limit = new Date();
      limit.setFullYear(limit.getFullYear() - 13);
      if (born > limit) throw new Error("You must be at least 13 to sign up.");

      const email = $("regEmail").value.trim();
      const password = $("regPassword").value;
      const dob = [y, m, d].map((n) => String(n).padStart(2, "0")).join("-");
      await callFunction("signup", { email, password, username, dob, invite: $("regInvite").value.trim() });
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await enter();
    });
  });

  $("showReset").addEventListener("click", () => showCard("resetCard"));
  $("resetBack").addEventListener("click", () => showCard("loginCard"));
  $("resetForm").addEventListener("submit", (e) => {
    e.preventDefault();
    say("resetMsg", "");
    busy(e.target, async () => {
      const username = $("resetUser").value.trim().toLowerCase();
      const verifier = await YappzCrypto.verifier($("resetCode").value);
      await callFunction("reset-password", { username, verifier, password: $("resetPassword").value });
      $("resetForm").reset();
      say("resetMsg", "Password changed. You can log in now.", true);
    });
  });

  // invite links look like landing.html?invite=CODE
  const invite = new URLSearchParams(location.search).get("invite");
  if (invite) {
    $("regInvite").value = invite.slice(0, 20);
    $("inviteField").hidden = false;
    showCard("registerCard");
  }
  sb.rpc("invite_required").then(({ data }) => { if (data) $("inviteField").hidden = false; });

  $("mfaForm").addEventListener("submit", (e) => {
    e.preventDefault();
    say("mfaMsg", "");
    busy(e.target, async () => {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) throw error;
      const res = await sb.auth.mfa.challengeAndVerify({
        factorId: data.totp[0].id,
        code: $("mfaCode").value.trim()
      });
      if (res.error) throw res.error;
      location.replace("index.html");
    });
  });

  try {
    const why = localStorage.getItem("yappz-kicked");
    if (why) {
      localStorage.removeItem("yappz-kicked");
      $("kickedWhy").textContent = "A staff member signed you out." + (why.trim() ? " Reason: " + why.trim() : "");
      $("kicked").showModal();
    }
  } catch {}

  // Already signed in? Skip the form.
  sb.auth.getSession().then(({ data }) => {
    if (data.session) enter().catch(() => {});
  });
})();
