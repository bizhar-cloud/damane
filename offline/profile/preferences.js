(() => {
  "use strict";
  const languages = {
    kub: { label: "بادینی", tag: "kmr-Arab", dir: "rtl", flag: "krd" },
    kus: { label: "سۆرانی", tag: "ckb", dir: "rtl", flag: "krd" },
    kuk: { label: "Kurmancî", tag: "kmr-Latn", dir: "ltr", flag: "krd" },
    ar: { label: "العربية", tag: "ar", dir: "rtl", flag: "iq" },
    fa: { label: "فارسی", tag: "fa", dir: "rtl", flag: "ir" },
    en: { label: "English", tag: "en", dir: "ltr", flag: "gb" },
    tr: { label: "Türkçe", tag: "tr", dir: "ltr", flag: "tr" }
  };
  const pages = {
    home: ["index.html", "nav_home"], about: ["about.html", "nav_about"],
    skills: ["skills.html", "nav_skills"], qr: ["qr.html", "nav_qrcode"],
    contact: ["contact.html", "nav_contact"], finder: ["finder.html", "nav_finder"]
  };
  const root = document.documentElement;
  root.classList.add("has-js");
  // Both sky orbits return to their starting positions every 72 seconds.
  root.style.setProperty("--sky-phase", -(Date.now() % 72000) + "ms");
  // Apply the fixed scale only in an installed window. Normal browser tabs keep their viewport.
  const standalone = matchMedia("(display-mode: standalone)");
  const viewport = document.querySelector('meta[name="viewport"]');
  const browserViewport = viewport.content;
  function setViewport() {
    const installed = navigator.standalone === true ||
      (standalone.matches && (navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches));
    root.classList.toggle("installed-app", installed);
    viewport.content = installed ? browserViewport + ", maximum-scale=1, user-scalable=no" : browserViewport;
  }
  setViewport();
  if (standalone.addEventListener) standalone.addEventListener("change", setViewport);
  else standalone.addListener(setViewport);
  for (const type of ["gesturestart", "gesturechange", "dblclick"]) {
    document.addEventListener(type, event => {
      if (root.classList.contains("installed-app")) event.preventDefault();
    }, { passive: false });
  }
  const prefix = "bizhar.portfolio:" + new URL(".", location.href).pathname + ":";
  const query = new URLSearchParams(location.search);
  let useQuery = location.protocol === "file:" || query.has("lang") || query.has("theme");
  function read(key) {
    try { return localStorage.getItem(key); }
    catch { useQuery = true; return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(prefix + key, value); }
    catch { useQuery = true; }
  }
  const hasLanguage = value => Object.prototype.hasOwnProperty.call(languages, value);
  const hasTheme = value => value === "dark" || value === "light";
  function initial(name, oldKey, valid, fallback) {
    return [query.get(name), read(prefix + name), read(oldKey)].find(valid) || fallback;
  }
  const legacyLanguages = { bd: "kub", ckb: "kus", ar: "ar", fa: "fa", tr: "tr", en: "en" };
  const legacy = read("appLang");
  const state = {
    lang: initial("lang", "siteLang", hasLanguage, Object.prototype.hasOwnProperty.call(legacyLanguages, legacy) ? legacyLanguages[legacy] : "kub"),
    theme: initial("theme", "siteTheme", hasTheme, "dark")
  };
  function apply() {
    const language = languages[state.lang];
    root.lang = language.tag;
    root.dir = language.dir;
    root.dataset.theme = state.theme;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = state.theme === "dark" ? "#081525" : "#eaf1f6";
  }
  function linkURL(href) {
    const url = new URL(href, location.href);
    if (useQuery) {
      url.searchParams.set("lang", state.lang);
      url.searchParams.set("theme", state.theme);
    }
    return url;
  }
  function change(name, value) {
    if (name === "lang" ? !hasLanguage(value) : name !== "theme" || !hasTheme(value)) return;
    state[name] = value;
    write(name, value);
    apply();
    if (useQuery) {
      try { history.replaceState(history.state, "", linkURL(location.href).href); }
      catch { /* Some file viewers restrict local history. Links still carry the selection. */ }
    }
  }
  function refresh() {
    const params = new URLSearchParams(location.search);
    const lang = params.get("lang") || read(prefix + "lang");
    const theme = params.get("theme") || read(prefix + "theme");
    if (hasLanguage(lang)) state.lang = lang;
    if (hasTheme(theme)) state.theme = theme;
    apply();
  }
  apply();
  // Some engines resolve kmr-Arab to Latin-script ku. Use an Arabic-script Kurdish
  // locale for generated date and region names while retaining the Badini UI.
  function formatLocales() {
    if (state.lang === "kub") return ["ckb-IQ", "ar-IQ"];
    if (state.lang === "kuk") return ["ku-Latn", "ku"];
    return [languages[state.lang].tag];
  }
  window.Bizhar = { languages, pages, state, change, refresh, linkURL, formatLocales, messages: Object.create(null) };
  if (location.protocol === 'file:' && parent !== window) window.addEventListener('message', event => {
    if (event.source === parent && event.data === 'damane-ready-to-switch') {
      const editing = document.querySelector('dialog[open]') ||
        document.activeElement?.matches('input,textarea,select,[contenteditable=true]');
      event.ports[0]?.postMessage(!editing);
    }
  });
})();
