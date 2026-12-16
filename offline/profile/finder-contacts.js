/* Platforms, accents and country names */
(() => {
  "use strict";
  const platforms = {
    whatsapp: { type: "phone", colour: "#00b15c" },
    facebook: { type: "text", colour: "#1877F2" },
    instagram: { type: "text", colour: "#E1306C" },
    viber: { type: "phone", colour: "#7360f2" },
    telegram: { type: "text", colour: "#0088cc" },
    twitter: { type: "text", colour: "#000000" },
    tiktok: { type: "text", colour: "#000000" },
    snapchat: { type: "text", colour: "#FFFC00" },
    email: { type: "email", colour: "#EA4335" },
    qr: { type: "qr", colour: "#ff9000" }
  };
  const accents = {
    "default": "",
    "emerald": "#10b981",
    "ocean": "#0ea5e9",
    "purple": "#8b5cf6",
    "crimson": "#ef4444",
    "sunset": "#f97316",
    "amber": "#f59e0b",
    "pink": "#ec4899",
    "forest": "#14b8a6",
    "slate": "#475569"
  };
  const kurdishCountries = {
    "1": "ئەمریکا / کەنەدا",
    "7": "ڕووسیا",
    "20": "میسر",
    "31": "هۆڵەندا",
    "33": "فەڕەنسا",
    "44": "بەریتانیا",
    "46": "سوید",
    "49": "ئەڵمانیا",
    "81": "ژاپۆن",
    "86": "چین",
    "90": "تورکیا",
    "91": "هندستان",
    "93": "ئەفغانستان",
    "98": "ئێران",
    "212": "مەغریب",
    "213": "جەزائیر",
    "216": "تونس",
    "218": "لیبیا",
    "249": "سۆدان",
    "961": "لوبنان",
    "962": "ئوردن",
    "963": "سوریا",
    "964": "عێراق",
    "965": "کوەیت",
    "966": "سعودیە",
    "968": "عومان",
    "970": "فەلەستین",
    "971": "ئیمارات",
    "973": "بەحرەین",
    "974": "قەتەر"
  };
  Bizhar.finder = { platforms, accents, kurdishCountries };
})();

/* Contact links and input validation */
(() => {
  "use strict";
  const finder = Bizhar.finder;
  const digits = (value) =>
    value.normalize("NFKC").replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c <= "٩" ? 0x660 : 0x6f0)));
  const regions = libphonenumber.getCountries();
  function phone(value, region, dial) {
    let number = digits(value.trim())
      .replace(/[\u200e\u200f\u061c]/g, "")
      .replace(/^tel:/i, "");
    if (!/^(?:\+|00)?[\d ()\-.]+$/.test(number)) return null;
    number = number.replace(/[\s().-]/g, "").replace(/^00/, "+");
    const international = number.startsWith("+");
    const code = digits(String(dial || "")).replace(/^\+/, "");
    if (!international && !/^[1-9]\d{0,2}$/.test(code)) return null;
    const iso =
      regions.includes(region) && libphonenumber.getCountryCallingCode(region) === code ? region : undefined;
    try {
      const parsed = libphonenumber.parsePhoneNumberFromString(number, {
        defaultCountry: iso,
        defaultCallingCode: code,
        extract: false,
      });
      if (!parsed || !parsed.isPossible() || (!international && parsed.countryCallingCode !== code)) return null;
      return {
        number: parsed.number,
        region: parsed.country,
        code: parsed.countryCallingCode,
        national: parsed.nationalNumber,
      };
    } catch {
      return null;
    }
  }
  function email(value) {
    const parts = value
      .trim()
      .replace(/^mailto:/i, "")
      .split("@");
    if (parts.length !== 2) return null;
    const [user, domain] = parts;
    if (
      !/^[\p{L}\p{N}!#$%&'*+\-./=^_`{|}~]+$/u.test(user) ||
      user.length > 64 ||
      user.startsWith(".") ||
      user.endsWith(".") ||
      user.includes("..") ||
      !/^[\p{L}\p{N}.-]+$/u.test(domain) ||
      !domain.includes(".")
    )
      return null;
    try {
      const host = new URL("https://" + domain).hostname;
      if (
        host.length > 253 ||
        !host.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part))
      )
        return null;
      return { value: user + "@" + host, url: "mailto:" + encodeURIComponent(user) + "@" + host, type: "fEmail" };
    } catch {
      return null;
    }
  }
  function web(value) {
    if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
    try {
      const url = new URL(value);
      return url.hostname && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }
  const profiles = {
    facebook: { host: "facebook.com", pattern: /^[A-Za-z0-9.]{1,80}$/ },
    instagram: { host: "instagram.com", pattern: /^[A-Za-z0-9._]{1,30}$/ },
    telegram: { host: "t.me", pattern: /^[A-Za-z][A-Za-z0-9_]{0,31}$/ },
    twitter: { host: "x.com", pattern: /^[A-Za-z0-9_]{1,15}$/ },
    tiktok: { host: "tiktok.com", pattern: /^[A-Za-z0-9._]{1,24}$/, prefix: "/@" },
    snapchat: { host: "snapchat.com", pattern: /^[A-Za-z0-9._-]{1,32}$/, prefix: "/add/" },
  };
  function profile(id, value) {
    const p = profiles[id];
    let handle = value.trim();
    const full = /^(?:https?:\/\/|(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/)/i.test(handle);
    if (full) {
      const url = web(/^https?:/i.test(handle) ? handle : "https://" + handle);
      if (!url || url.port) return null;
      const host = url.hostname.replace(/^www\./, "");
      if (
        host !== p.host &&
        !(id === "twitter" && host === "twitter.com") &&
        !(id === "facebook" && host === "m.facebook.com")
      )
        return null;
      if (id === "facebook" && url.pathname === "/profile.php") {
        const uid = url.searchParams.get("id");
        return /^\d+$/.test(uid || "")
          ? { value: uid, url: "https://www.facebook.com/profile.php?id=" + uid }
          : null;
      }
      const start = p.prefix || "/";
      if (!url.pathname.startsWith(start)) return null;
      handle = url.pathname.slice(start.length).replace(/\/$/, "");
    }
    handle = handle.replace(/^@/, "");
    if (!p.pattern.test(handle) || handle === "." || handle === "..") return null;
    if (id === "facebook" && /^\d+$/.test(handle))
      return { value: handle, url: "https://www.facebook.com/profile.php?id=" + handle };
    return { value: handle, url: "https://" + p.host + (p.prefix || "/") + encodeURIComponent(handle) };
  }
  function contact(id, raw, region, code) {
    if (!Object.hasOwn(finder.platforms, id) || typeof raw !== "string" || raw.length > 2048) return null;
    if (id === "email") return email(raw);
    if (Object.hasOwn(profiles, id)) return profile(id, raw);
    if (id !== "whatsapp" && id !== "viber") return null;
    let value = raw.trim();
    if (id === "whatsapp") {
      const url = web(value);
      if (url && url.hostname === "wa.me" && /^\/\d+\/?$/.test(url.pathname))
        value = "+" + url.pathname.replace(/\//g, "");
      if (url && ["api.whatsapp.com", "wa.me"].includes(url.hostname) && url.pathname === "/send")
        value = "+" + (url.searchParams.get("phone") || "").replace(/^\+/, "");
    }
    const normalized = phone(value, region, code);
    if (!normalized) return null;
    const dest =
      id === "whatsapp"
        ? "https://wa.me/" + normalized.number.slice(1)
        : "viber://add?number=" + encodeURIComponent(normalized.number);
    return { value: normalized.number, url: dest, phone: normalized };
  }
  function scanned(value) {
    const raw = value.trim(),
      link = web(raw);
    if (link) return { type: "fWeb", url: link.href };
    if (/^tel:\+/i.test(raw)) {
      const p = phone(raw, "", "");
      if (p) return { type: "fPhone", url: "tel:" + p.number };
    }
    if (/^mailto:/i.test(raw)) {
      try {
        const m = email(decodeURIComponent(raw.slice(7)));
        if (m) return m;
      } catch {
        /* Leave unrecognized text readable. */
      }
    }
    return { type: "fText", url: null };
  }
  function card(value, region, code) {
    const raw = value.trim();
    if (!raw) return null;
    const allowed = scanned(raw);
    if (allowed.url) return allowed.url;
    const number = phone(raw, region, code);
    if (number) return "tel:" + number.number;
    const m = email(raw);
    if (m) return m.url;
    if (/^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?:[/:?#]|$)/u.test(raw)) return web("https://" + raw)?.href || null;
    return null;
  }
  function vcard(number) {
    return [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:" + number,
      "N:;" + number + ";;;",
      "TEL;TYPE=CELL:" + number,
      "END:VCARD",
      "",
    ].join("\r\n");
  }
  Object.assign(finder, { digits, regions, phone, contact, scanned, card, vcard });
})();

/* Country picker */
(() => {
  "use strict";
  const f = Bizhar.finder;
  const picker = document.getElementById("country-picker");
  const current = document.getElementById("country-current");
  const filter = document.getElementById("country-filter");
  const list = document.getElementById("country-list");
  const dial = document.getElementById("dial");
  const phone = document.getElementById("finder-phone");
  let region = "IQ",
    selectedLanguage,
    rows = [];
  const codeFor = (iso) => libphonenumber.getCountryCallingCode(iso);
  function formatter(locales) {
    try {
      return new Intl.DisplayNames(locales, { type: "region" });
    } catch {
      return null;
    }
  }
  function updateNames() {
    if (selectedLanguage === Bizhar.state.lang) return;
    selectedLanguage = Bizhar.state.lang;
    const local = formatter(Bizhar.formatLocales()),
      en = formatter("en");
    const kurdish = selectedLanguage === "kub" || selectedLanguage === "kus";
    const examples = {
      IQ: "964",
      GB: "44",
      TR: "90",
      IR: "98",
      SY: "963",
      SA: "966",
      AE: "971",
      DE: "49",
      FR: "33",
      SE: "46",
      NL: "31",
      RU: "7",
      EG: "20",
      JO: "962",
      KW: "965",
      OM: "968",
      QA: "974",
      BH: "973",
      LB: "961",
      PS: "970",
      MA: "212",
      DZ: "213",
      TN: "216",
      LY: "218",
      SD: "249",
      AF: "93",
      CN: "86",
      IN: "91",
      JP: "81",
    };
    rows = f.regions
      .map((iso) => {
        const English = en?.of(iso) || iso;
        const native = iso === "US" ? "ئەمریکا" : iso === "CA" ? "کەنەدا" : f.kurdishCountries[examples[iso]];
        const name = (kurdish && native) || local?.of(iso) || English;
        return {
          iso,
          code: codeFor(iso),
          name,
          search: [iso, name, English, native || ""].join(" ").toLocaleLowerCase(),
        };
      })
      .sort((x, y) => x.name.localeCompare(y.name));
  }
  function renderTitle() {
    const chosen = rows.find((r) => r.iso === region);
    const code = f.digits(dial.value).replace(/^\+/, "");
    current.textContent = chosen?.name || Bizhar.t("fOther");
    if (code) {
      const number = document.createElement("bdi");
      number.dir = "ltr";
      number.textContent = "+" + code;
      current.append(" ", number);
    }
    phone.placeholder = region === "IQ" ? "0750 123 4567" : "+" + code + " …";
  }
  function select(iso, code) {
    region = iso;
    dial.value = code ? "+" + code : "";
    filter.value = "";
    picker.open = false;
    renderTitle();
    dial.dispatchEvent(new Event("change", { bubbles: true }));
    (iso ? phone : dial).focus();
  }
  function showRows() {
    if (!picker.open) return;
    const term = f.digits(filter.value).trim().toLocaleLowerCase();
    list.replaceChildren();
    const choices = rows.filter((r) => !term || r.search.includes(term) || ("+" + r.code).includes(term));
    function option(label, code, iso) {
      const b = document.createElement("button");
      b.type = "button";
      const name = document.createElement("span");
      name.textContent = label;
      b.append(name);
      if (code) {
        const c = document.createElement("bdi");
        c.dir = "ltr";
        c.textContent = "+" + code;
        b.append(c);
      }
      b.addEventListener("click", () => select(iso, code));
      list.append(b);
    }
    if (!choices.length) {
      const p = document.createElement("p");
      p.textContent = Bizhar.t("fNoCountry");
      list.append(p);
    }
    for (const r of choices) option(r.name, r.code, r.iso);
    option(Bizhar.t("fOther"), "", "");
  }
  function refresh() {
    updateNames();
    renderTitle();
    showRows();
  }
  picker.addEventListener("toggle", () => {
    if (picker.open) {
      showRows();
      filter.focus();
    }
  });
  picker.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && picker.open) {
      event.preventDefault();
      picker.open = false;
      picker.querySelector("summary").focus();
    }
  });
  filter.addEventListener("input", showRows);
  filter.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      list.querySelector("button")?.focus();
    }
  });
  dial.addEventListener("input", () => {
    const digits = f
      .digits(dial.value)
      .replace(/[^0-9]/g, "")
      .slice(0, 3);
    dial.value = digits ? "+" + digits : "";
    if (!region || codeFor(region) !== digits) region = rows.find((r) => r.code === digits)?.iso || "";
    renderTitle();
  });
  f.country = {
    get region() {
      return region;
    },
    get code() {
      return dial.value;
    },
    restore(p) {
      region = p.region || "";
      dial.value = "+" + p.code;
      filter.value = "";
      picker.open = false;
      renderTitle();
    },
    refresh,
  };
  refresh();
})();

/* Recent contacts */
(() => {
  "use strict";
  const f = Bizhar.finder;
  const prefix = "bizhar.portfolio:" + new URL(".", location.href).pathname + ":finder:";
  const memory = new Map();
  let sessionOnly = false;
  function get(key, legacy) {
    if (sessionOnly) return memory.get(key) ?? null;
    try {
      const value = localStorage.getItem(prefix + key) ?? (legacy ? localStorage.getItem(legacy) : null);
      if (value !== null) memory.set(key, value);
      return value;
    } catch {
      sessionOnly = true;
      return memory.get(key) ?? null;
    }
  }
  function set(key, value) {
    memory.set(key, value);
    if (!sessionOnly)
      try {
        localStorage.setItem(prefix + key, value);
      } catch {
        sessionOnly = true;
      }
  }
  function entries() {
    let raw;
    try {
      raw = JSON.parse(get("history", "contactHistory") || "[]");
    } catch {
      return [];
    }
    if (!Array.isArray(raw)) return [];
    const result = [];
    for (const entry of raw) {
      if (!entry || typeof entry.value !== "string" || !Object.hasOwn(f.platforms, entry.platId)) continue;
      const dest = f.contact(entry.platId, entry.value, "IQ", "964");
      if (!dest || result.some((e) => e.platId === entry.platId && e.value === dest.value)) continue;
      result.push({
        platId: entry.platId,
        value: dest.value,
        note: typeof entry.note === "string" ? entry.note.slice(0, 500) : "",
      });
      if (result.length === 10) break;
    }
    return result;
  }
  const same = (x, id, value) => x.platId === id && x.value === value;
  const save = (list) => set("history", JSON.stringify(list));
  function add(id, value) {
    const list = entries(),
      prior = list.find((e) => same(e, id, value));
    save(
      [{ platId: id, value, note: prior?.note || "" }, ...list.filter((e) => !same(e, id, value))].slice(0, 10),
    );
  }
  function historyUI(restore, say) {
    const tool = document.getElementById("history-tool"),
      list = document.getElementById("recent-list"),
      clear = document.getElementById("clear-recent");
    function render() {
      const data = entries();
      list.replaceChildren();
      clear.hidden = !data.length;
      document.getElementById("history-private").hidden = !sessionOnly;
      if (!data.length) {
        const li = document.createElement("li");
        li.textContent = Bizhar.t("fEmpty");
        list.append(li);
      }
      for (const entry of data) {
        const li = document.createElement("li"),
          title = document.createElement("strong"),
          value = document.createElement("bdi");
        title.textContent = Bizhar.t("plat_" + entry.platId);
        value.textContent = entry.value;
        value.dir = "auto";
        const label = document.createElement("label"),
          name = document.createElement("span"),
          note = document.createElement("input");
        label.className = "finder-field";
        name.textContent = Bizhar.t("fNote");
        note.value = entry.note;
        note.maxLength = 500;
        note.dir = "auto";
        note.addEventListener("change", () => {
          const current = entries(),
            target = current.find((e) => same(e, entry.platId, entry.value));
          if (target) {
            target.note = note.value.slice(0, 500);
            save(current);
            say("fNoteSaved");
          }
        });
        label.append(name, note);
        const actions = document.createElement("div");
        actions.className = "finder-actions";
        function button(key, handler) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "soft-button";
          b.textContent = Bizhar.t(key);
          b.addEventListener("click", handler);
          actions.append(b);
        }
        button("fRestore", () => {
          tool.open = false;
          restore(entry);
        });
        button("fDelete", () => {
          save(entries().filter((e) => !same(e, entry.platId, entry.value)));
          render();
          say("fDeleteOne");
        });
        li.append(title, value, label, actions);
        list.append(li);
      }
    }
    tool.addEventListener("toggle", () => {
      if (tool.open) render();
    });
    clear.addEventListener("click", () => {
      save([]);
      render();
      say("fCleared");
    });
    window.addEventListener("storage", (event) => {
      if (event.key === null || event.key === prefix + "history") render();
    });
    render();
    return render;
  }
  Object.assign(f, { store: { get, set }, addRecent: add, historyUI });
})();
