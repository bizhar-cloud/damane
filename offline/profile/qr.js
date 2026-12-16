(() => {
  "use strict";
  const form = document.getElementById("qr-form");
  const urlInput = document.getElementById("qr-url");
  const dots = document.getElementById("qr-dots");
  const background = document.getElementById("qr-bg");
  const style = document.getElementById("qr-style");
  const preview = document.getElementById("qr-preview");
  const destination = document.getElementById("qr-destination");
  const status = document.getElementById("qr-status");
  const saveLink = document.getElementById("save-png");
  const buttons = [...document.querySelectorAll("button[data-size]")];
  let revision = 0, ready = null, previewURL = null, downloadURL = null;
  let message = "qrBuilding", working = false;

  const fieldValues = () => JSON.stringify([urlInput.value, dots.value, background.value, style.value]);
  let lastFields = fieldValues();

  function announce(key, error = false) {
    message = key;
    status.dataset.kind = error ? "error" : "info";
    status.textContent = Bizhar.t(key);
  }
  function refreshButtons() {
    buttons.forEach(button => { button.disabled = !ready || working; });
  }
  function clearDownload() {
    saveLink.hidden = true;
    saveLink.removeAttribute("href");
    if (downloadURL) URL.revokeObjectURL(downloadURL);
    downloadURL = null;
  }
  function invalidate(key) {
    revision++;
    lastFields = fieldValues();
    ready = null;
    working = false;
    refreshButtons();
    clearDownload();
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = null;
    preview.replaceChildren();
    const placeholder = document.createElement("span");
    placeholder.className = "icon i-qr";
    placeholder.setAttribute("aria-hidden", "true");
    preview.append(placeholder);
    destination.hidden = true;
    destination.textContent = "";
    [urlInput, dots, background].forEach(el => el.removeAttribute("aria-invalid"));
    announce(key);
  }
  function luminance(hex) {
    const channels = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
  }
  function problem(key, field) {
    field.setAttribute("aria-invalid", "true");
    return { error: key, field };
  }
  function settings() {
    const raw = urlInput.value.trim();
    if (!/^https?:\/\/[^/\\\s]/i.test(raw) || /[\\\u0000-\u001f\u007f]/.test(raw)) return problem("qrInvalid", urlInput);
    let url;
    try { url = new URL(raw); }
    catch { return problem("qrInvalid", urlInput); }
    if (!url.hostname) return problem("qrInvalid", urlInput);
    // HTTP URL serialization preserves a Unicode destination as ASCII (IDNA and UTF-8 escapes).
    const href = url.href;
    const version = Bizhar.qr.versionFor(href);
    if (!version) return problem("qrTooLong", urlInput);
    const ink = dots.value, paper = background.value;
    if ((luminance(paper) + .05) / (luminance(ink) + .05) < 3) {
      background.setAttribute("aria-invalid", "true");
      return problem("qrContrast", dots);
    }
    return { href, label: raw, version, ink, paper, shape: style.value };
  }
  async function generate(explicit) {
    invalidate("qrBuilding");
    const ticket = revision;
    const config = settings();
    if (config.error) {
      announce(config.error, true);
      if (explicit) config.field.focus();
      return;
    }
    try {
      const blob = await Bizhar.qr.png(config, Math.max(340, (27 + 4 * config.version) * 4));
      if (ticket !== revision) return;
      previewURL = URL.createObjectURL(blob);
      const image = document.createElement("img");
      image.alt = Bizhar.t("qrAlt") + " " + config.label;
      image.width = 340;
      image.height = 340;
      image.src = previewURL;
      preview.replaceChildren(image);
      destination.textContent = config.label;
      destination.hidden = false;
      ready = Object.freeze(config);
      refreshButtons();
      announce("qrReady");
    } catch {
      if (ticket === revision) announce("qrError", true);
    }
  }
  async function download(button) {
    if (!ready || working) return;
    const config = ready;
    const fields = settings();
    if (fields.error || Object.keys(config).some(key => fields[key] !== config[key])) {
      invalidate("qrStale"); return;
    }
    const ticket = revision;
    const size = Number(button.dataset.size);
    const names = { 1024: "QR", 1920: "FullHD", 2560: "2K", 4096: "4K" };
    working = true;
    refreshButtons();
    clearDownload();
    announce("qrWorking");
    try {
      const blob = await Bizhar.qr.png(config, size);
      if (ticket !== revision) return;
      downloadURL = URL.createObjectURL(blob);
      saveLink.href = downloadURL;
      saveLink.download = "Bizhar_QR_" + names[size] + "_" + size + "px.png";
      saveLink.hidden = false;
      announce("qrFileReady");
      saveLink.click();
    } catch {
      if (ticket === revision) announce("qrDownloadError", true);
    } finally {
      if (ticket === revision) { working = false; refreshButtons(); }
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); generate(true); });
  function edited() {
    if (fieldValues() !== lastFields) invalidate("qrStale");
  }
  form.addEventListener("input", edited);
  form.addEventListener("change", edited);
  buttons.forEach(button => button.addEventListener("click", () => download(button)));
  document.addEventListener("bizhar:language", () => {
    status.textContent = Bizhar.t(message);
    const image = preview.querySelector("img");
    if (image && ready) image.alt = Bizhar.t("qrAlt") + " " + ready.label;
  });
  window.addEventListener("pageshow", event => { if (event.persisted) generate(false); });
  generate(false);
})();
