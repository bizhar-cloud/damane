/* QR cards and scanning */
(() => {
  "use strict";
  const f = Bizhar.finder,
    byId = (id) => document.getElementById(id);
  function destination(anchor, href) {
    anchor.removeAttribute("href");
    anchor.hidden = !href;
    if (!href) return;
    anchor.href = href;
    anchor.target = /^https?:/i.test(href) ? "_blank" : "_self";
    anchor.rel = "noopener noreferrer";
  }
  async function copy(text, visibleField) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* Continue with a selectable field when clipboard access is restricted. */
    }
    if (visibleField && visibleField.value !== text) return false;
    const prior = document.activeElement;
    const node = visibleField || document.createElement("textarea");
    if (!visibleField) {
      node.value = text;
      node.readOnly = true;
      node.className = "copy-text";
      document.body.append(node);
    }
    let done = false;
    try {
      node.focus({ preventScroll: true });
      node.select();
      done = !!document.execCommand("copy");
    } catch {
      /* Manual copying remains available. */
    } finally {
      if (!visibleField) node.remove();
      if (done || !visibleField) prior?.focus?.({ preventScroll: true });
    }
    return done;
  }
  function scanner(say) {
    const file = byId("scan-file"),
      result = byId("scan-result"),
      output = byId("scan-text"),
      kind = byId("scan-kind"),
      open = byId("open-scan");
    let generation = 0,
      type = null;
    function reset() {
      generation++;
      result.hidden = true;
      file.value = "";
      output.textContent = "";
      type = null;
      destination(open, null);
    }
    const refresh = () => {
      if (type) kind.textContent = Bizhar.t(type);
    };
    async function read(image) {
      const longest = Math.max(image.naturalWidth, image.naturalHeight);
      if (!longest) throw new Error("Empty image");
      const canvas = document.createElement("canvas"),
        ctx = canvas.getContext("2d", { willReadFrequently: true });
      const sizes = [Math.min(longest, 880), Math.min(longest, 2048)];
      for (const size of new Set(sizes)) {
        const scale = size / longest;
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "attemptBoth" });
        if (decoded && decoded.data) return decoded.data;
      }
      return null;
    }
    file.addEventListener("change", async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      reset();
      const ticket = generation;
      if ((chosen.type && !chosen.type.startsWith("image/")) || chosen.size > 40 * 1024 * 1024) {
        say("fImageErr", true);
        return;
      }
      say("fReading");
      let objectURL;
      try {
        objectURL = URL.createObjectURL(chosen);
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = objectURL;
        });
        if (ticket !== generation) return;
        const value = await read(image);
        if (ticket !== generation) return;
        if (!value) {
          say("fNoQr", true);
          return;
        }
        const dest = f.scanned(value);
        output.textContent = value;
        type = dest.type;
        refresh();
        destination(open, dest.url);
        result.hidden = false;
        say("fScanResult");
        output.focus({ preventScroll: true });
      } catch {
        if (ticket === generation) say("fImageErr", true);
      } finally {
        if (objectURL) URL.revokeObjectURL(objectURL);
      }
    });
    byId("copy-scan").addEventListener("click", async () => {
      const ok = await copy(output.textContent);
      say(ok ? "fCopied" : "fCopyErr", !ok);
    });
    return { reset, refresh, choose: () => file.click() };
  }
  function personalCard() {
    const input = byId("card-value"),
      result = byId("card-result"),
      image = byId("card-image"),
      link = byId("card-download"),
      status = byId("card-status");
    let generation = 0,
      imgURL,
      message = "",
      content = "";
    function refresh() {
      status.textContent = message ? Bizhar.t(message) : "";
      if (content) image.alt = Bizhar.t("qrAlt") + " " + content;
    }
    function say(key, error = false) {
      message = key;
      status.dataset.kind = error ? "error" : "info";
      refresh();
    }
    function reset(key = "") {
      generation++;
      content = "";
      result.hidden = true;
      image.removeAttribute("src");
      link.removeAttribute("href");
      if (imgURL) URL.revokeObjectURL(imgURL);
      imgURL = null;
      input.removeAttribute("aria-invalid");
      say(key);
    }
    input.addEventListener("input", () => reset());
    byId("card-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      reset();
      const ticket = generation;
      const href = f.card(input.value, f.country.region, f.country.code),
        version = href && Bizhar.qr.versionFor(href);
      if (!version) {
        input.setAttribute("aria-invalid", "true");
        say(href ? "qrTooLong" : "fCardErr", true);
        input.focus();
        return;
      }
      say("qrBuilding");
      try {
        const blob = await Bizhar.qr.png(
          { href, version, ink: "#10283b", paper: "#ffffff", shape: "square" },
          1024,
        );
        if (ticket !== generation) return;
        imgURL = URL.createObjectURL(blob);
        content = href;
        image.src = imgURL;
        link.href = imgURL;
        result.hidden = false;
        say("qrReady");
      } catch {
        if (ticket === generation) say("qrError", true);
      }
    });
    return {
      refresh,
      countryChanged: () => {
        if (input.value) reset();
      },
    };
  }
  Object.assign(f, { destination, copy, scanner, personalCard });
})();

/* Finder settings, speech and sharing */
(() => {
  "use strict";
  const f = Bizhar.finder,
    el = (id) => document.getElementById(id);
  let promptEvent;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event;
  });
  function options(updateAccent, platformColour) {
    const settings = el("finder-settings"),
      accent = el("finder-accent"),
      status = el("option-status"),
      shareValue = el("share-value"),
      install = el("install-finder"),
      clock = el("finder-clock");
    let tone = f.store.get("accent", "appTheme") || "default",
      msg = "",
      timer;
    if (!Object.hasOwn(f.accents, tone)) tone = "default";
    const palette = Bizhar.createPicker(accent, "colour", () => Bizhar.t("fAccent"));
    const hosted = () => /^https?:$/.test(location.protocol);
    function say(key) {
      msg = key;
      status.textContent = key ? Bizhar.t(key) : "";
    }
    function time() {
      const d = new Date(),
        locale = Bizhar.formatLocales();
      clock.dateTime = d.toISOString();
      clock.textContent = new Intl.DateTimeFormat(locale, {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(d);
    }
    function schedule() {
      clearInterval(timer);
      if (settings.open && !document.hidden) {
        time();
        timer = setInterval(time, 1000);
      }
    }
    function refresh() {
      accent.replaceChildren();
      for (const id of Object.keys(f.accents)) {
        const op = document.createElement("option");
        op.value = id;
        op.textContent = Bizhar.t("accent_" + id);
        op.dataset.colour = f.accents[id] || platformColour();
        accent.append(op);
      }
      accent.value = tone;
      palette.refresh();
      say(msg);
      schedule();
      install.hidden = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    }
    accent.addEventListener("change", () => {
      if (!Object.hasOwn(f.accents, accent.value)) return;
      tone = accent.value;
      f.store.set("accent", tone);
      updateAccent();
    });
    settings.addEventListener("toggle", schedule);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("pagehide", () => clearInterval(timer));
    window.addEventListener("pageshow", schedule);
    el("share-finder").addEventListener("click", async () => {
      shareValue.hidden = true;
      if (!hosted()) {
        say("fHosted");
        return;
      }
      const url = new URL("finder.html", location.href).href;
      if (navigator.share)
        try {
          await navigator.share({ title: Bizhar.t("nav_finder"), url });
          say("");
          return;
        } catch (e) {
          if (e.name === "AbortError") return;
        }
      const ok = await f.copy(url);
      say(ok ? "fCopied" : "fShareLink");
      if (!ok) {
        shareValue.value = url;
        shareValue.hidden = false;
        shareValue.focus();
        shareValue.select();
      }
    });
    install.addEventListener("click", async () => {
      if (!hosted() || !window.isSecureContext) {
        say("fHosted");
        return;
      }
      if (promptEvent) {
        const event = promptEvent;
        promptEvent = null;
        try {
          await event.prompt();
          const choice = await event.userChoice;
          if (choice.outcome === "accepted") {
            install.hidden = true;
            say("fInstalled");
          }
          return;
        } catch {
          /* A browser may expire the install prompt. */
        }
      }
      const ios =
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      say(ios ? "fIOSInstall" : "fInstalling");
    });
    window.addEventListener("appinstalled", () => {
      promptEvent = null;
      install.hidden = true;
      say("fInstalled");
    });
    refresh();
    return {
      refresh,
      syncPlatform() {
        accent.options[0].dataset.colour = platformColour();
        palette.refresh();
      },
      get tone() {
        return tone;
      },
    };
  }
  function voice(field, onInput, say) {
    const Recognizer = window.SpeechRecognition || window.webkitSpeechRecognition,
      button = el("voice");
    let current = null;
    function stop() {
      const old = current;
      current = null;
      if (old)
        try {
          old.abort();
        } catch {}
    }
    button.addEventListener("click", () => {
      if (!Recognizer) return;
      stop();
      const target = field();
      if (!target) return;
      try {
        const r = new Recognizer();
        current = r;
        r.lang = {
          kub: "kmr-IQ",
          kus: "ckb-IQ",
          kuk: "kmr-TR",
          ar: "ar-IQ",
          fa: "fa-IR",
          en: "en-US",
          tr: "tr-TR",
        }[Bizhar.state.lang];
        r.onresult = (event) => {
          if (current !== r || target !== field()) return;
          target.value = event.results[0][0].transcript.trim();
          onInput();
          say("");
        };
        r.onerror = () => {
          if (current === r) say("fVoiceErr", true);
        };
        r.onend = () => {
          if (current === r) {
            current = null;
            if (el("finder-status").dataset.key === "fListening") say("");
          }
        };
        say("fListening");
        r.start();
      } catch {
        current = null;
        say("fVoiceErr", true);
      }
    });
    window.addEventListener("pagehide", stop);
    return { stop, available: !!Recognizer };
  }
  Object.assign(f, { options, voice });
})();
