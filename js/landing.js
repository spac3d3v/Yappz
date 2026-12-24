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
    ["loginCard", "registerCard", "mfaCard"].forEach((c) => ($(c).hidden = c !== id));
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
        const { data, error } = await sb.functions.invoke("username-login", {
          body: { username: identity, password }
        });
        if (error) {
          const body = await error.context?.json?.().catch(() => null);
          throw new Error(body?.error || "Couldn't reach the server. Try again.");
        }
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

      const free = await sb.rpc("username_available", { name: username });
      if (free.error) throw free.error;
      if (!free.data) throw new Error("That username is taken.");

      const options = {
        data: { username, dob: [y, m, d].map((n) => String(n).padStart(2, "0")).join("-") }
      };
      if (location.protocol.startsWith("http")) {
        options.emailRedirectTo = new URL("landing.html", location.href).href;
      }
      const { data, error } = await sb.auth.signUp({
        email: $("regEmail").value.trim(),
        password: $("regPassword").value,
        options
      });
      if (error) throw error;
      if (!data.session) {
        say("regMsg", "Check your email to confirm your account, then log in.", true);
        return;
      }
      await enter();
    });
  });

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

  // Already signed in? Skip the form.
  sb.auth.getSession().then(({ data }) => {
    if (data.session) enter().catch(() => {});
  });
})();
