(() => {
  const TOKEN_KEY = "kavora.session.token";
  const originalFetch = window.fetch.bind(window);
  let cachedUser = null;
  let userLoaded = false;

  function token() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
  }
  function saveToken(value) {
    try {
      if (value) localStorage.setItem(TOKEN_KEY, value);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
    cachedUser = null;
    userLoaded = false;
    window.dispatchEvent(new CustomEvent("kavora:authchange"));
  }

  window.fetch = (input, init = {}) => {
    let url;
    try { url = new URL(typeof input === "string" ? input : input.url, location.href); }
    catch { return originalFetch(input, init); }
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) {
      return originalFetch(input, init);
    }
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    const currentToken = token();
    if (currentToken && !url.pathname.startsWith("/api/auth/")) {
      headers.set("Authorization", `Bearer ${currentToken}`);
    }
    return originalFetch(input, { ...init, headers });
  };

  async function getUser() {
    if (userLoaded) return cachedUser;
    try {
      const response = await originalFetch("/api/auth/me", {
        headers: token() ? { Authorization: `Bearer ${token()}` } : {},
        cache: "no-store"
      });
      const data = await response.json();
      cachedUser = data.signedIn ? data.user : null;
    } catch { cachedUser = null; }
    userLoaded = true;
    return cachedUser;
  }

  window.kavora = {
    acceptSession(value, user) { saveToken(value); cachedUser = user || null; userLoaded = true; renderAuth(cachedUser); },
    getUser,
    getToken: token,
    async logout() {
      const currentToken = token();
      if (currentToken) {
        try {
          await originalFetch("/api/auth/logout", {
            method: "POST",
            headers: { Authorization: `Bearer ${currentToken}` }
          });
        } catch {}
      }
      saveToken("");
      renderAuth(null);
      // A full navigation clears account-specific UI and opens the requested
      // SignUp route after the server session has been invalidated.
      window.location.replace("/SignUp");
    },
    async refreshUser() {
      cachedUser = null;
      userLoaded = false;
      const user = await getUser();
      renderAuth(user);
      return user;
    }
  };

  function renderAuth(user) {
    const buttons = document.querySelectorAll("[data-kavora-account]");
    const labels = document.querySelectorAll("[data-kavora-account-label]");
    const name = document.getElementById("kavora-account-name");
    const logout = document.getElementById("kavora-logout");
    const form = document.getElementById("kavora-auth-form");
    const switchMode = document.getElementById("kavora-auth-switch");
    if (!buttons.length && !labels.length) return;
    const account = user === undefined ? cachedUser : user;
    const text = account ? `@${account.username}` : "Sign in";
    buttons.forEach(button => {
      button.textContent = text;
      button.classList.toggle("is-signed-in", !!account);
    });
    labels.forEach(label => { label.textContent = account ? `@${account.username}` : "Sign in"; });
    if (name) name.textContent = account ? `Signed in as @${account.username}` : "Not signed in";
    if (logout) logout.hidden = !account;
    if (form) form.hidden = !!account;
    if (switchMode) switchMode.hidden = !!account;
  }

  function setup() {
    const modal = document.getElementById("kavora-auth-modal");
    const form = document.getElementById("kavora-auth-form");
    const accountTriggers = [
      ...document.querySelectorAll("[data-kavora-account], [data-kavora-account-card]")
    ];
    const button = accountTriggers[0];
    const close = document.getElementById("kavora-auth-close");
    const switchMode = document.getElementById("kavora-auth-switch");
    const title = document.getElementById("kavora-auth-title");
    const submit = document.getElementById("kavora-auth-submit");
    const status = document.getElementById("kavora-auth-status");
    const logout = document.getElementById("kavora-logout");
    if (!modal || !form || !button) return;

    let mode = "login";
    const open = () => { modal.hidden = false; status.textContent = ""; };
    const shut = () => { modal.hidden = true; };
    function setMode(next) {
      mode = next;
      title.textContent = mode === "login" ? "Welcome back" : "Create your KAVORA account";
      submit.textContent = mode === "login" ? "Sign in" : "Create account";
      switchMode.textContent = mode === "login" ? "Need an account? Register" : "Already registered? Sign in";
      form.elements.password.autocomplete = mode === "login" ? "current-password" : "new-password";
      status.textContent = "";
    }
    const openAccount = async () => {
      const user = await getUser();
      if (user) {
        status.textContent = `You are signed in as @${user.username}.`;
        open();
      } else open();
    };
    accountTriggers.forEach(trigger => trigger.addEventListener("click", openAccount));
    close?.addEventListener("click", shut);
    modal.addEventListener("click", event => { if (event.target === modal) shut(); });
    switchMode?.addEventListener("click", () => setMode(mode === "login" ? "register" : "login"));
    logout?.addEventListener("click", async () => { await window.kavora.logout(); shut(); });
    window.addEventListener("kavora:authchange", () => void window.kavora.refreshUser());

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const username = String(form.elements.username.value || "").trim();
      const password = String(form.elements.password.value || "");
      submit.disabled = true;
      status.textContent = "Connecting...";
      try {
        const response = await originalFetch(`/api/auth/${mode === "login" ? "login" : "register"}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Authentication failed.");
        saveToken(data.token);
        cachedUser = data.user;
        userLoaded = true;
        renderAuth(data.user);
        status.textContent = `Welcome to KAVORA, @${data.user.username}!`;
        form.reset();
        window.setTimeout(shut, 700);
      } catch (error) {
        status.textContent = error.message || "Could not sign in.";
      } finally { submit.disabled = false; }
    });
    setMode("login");
    void window.kavora.refreshUser();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();
