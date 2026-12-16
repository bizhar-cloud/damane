/* Contact Finder form */
(() => {
  "use strict";
  const f = Bizhar.finder,
    el = (id) => document.getElementById(id);
  const form = el("finder-form"),
    phone = el("finder-phone"),
    value = el("finder-value"),
    panel = document.querySelector(".finder-panel");
  const status = el("finder-status"),
    last = el("last-link"),
    copyButton = el("copy-contact-link"),
    linkPreview = el("contact-link-preview"),
    linkField = el("contact-link"),
    vcf = el("save-vcf"),
    drafts = new Map(),
    buttons = new Map();
  let selected = "whatsapp",
    message = "",
    validNumber = "",
    vcfURL;
  const kind = () => f.platforms[selected].type;
  const field = () => (kind() === "qr" ? null : kind() === "phone" ? phone : value);
  function say(key, error = false) {
    message = key;
    status.dataset.key = key;
    status.dataset.kind = error ? "error" : "info";
    status.textContent = key ? Bizhar.t(key) : "";
  }
  function translated(node, key) {
    node.dataset.i18n = key;
    node.textContent = Bizhar.t(key);
  }
  function current() {
    return field() ? f.contact(selected, field().value, f.country.region, f.country.code) : null;
  }
  function clearVcf() {
    if (vcfURL) URL.revokeObjectURL(vcfURL);
    vcfURL = null;
    validNumber = "";
    vcf.hidden = true;
    vcf.removeAttribute("href");
  }
  function syncActions(dest = current()) {
    const url = dest?.url || "";
    if (linkField.value !== url) linkField.value = url;
    linkPreview.hidden = !url;
    copyButton.hidden = kind() === "qr";
    copyButton.disabled = !url;

    const number = dest?.phone?.number;
    if (!number) {
      clearVcf();
      return;
    }
    if (number === validNumber) return;
    clearVcf();
    try {
      vcfURL = URL.createObjectURL(new Blob([f.vcard(number)], { type: "text/vcard;charset=utf-8" }));
      vcf.href = vcfURL;
      vcf.download = "contact_" + number.slice(1) + ".vcf";
      vcf.hidden = false;
      validNumber = number;
    } catch {
      clearVcf();
    }
  }
  function edited() {
    field()?.removeAttribute("aria-invalid");
    f.destination(last, null);
    say("");
    syncActions();
  }
  const scan = f.scanner(say),
    card = f.personalCard(),
    speech = f.voice(field, edited, say);
  const opts = f.options(colour, () => f.platforms[selected].colour);
  function colour() {
    panel.style.setProperty("--finder-colour", f.accents[opts.tone] || f.platforms[selected].colour);
    opts.syncPlatform();
  }
  function display() {
    const type = kind(),
      hint = { phone: "fPhoneHint", text: "fNameHint", email: "fEmailHint", qr: "fScanHint" }[type];
    for (const [id, { button, label }] of buttons) {
      button.setAttribute("aria-pressed", String(id === selected));
      label.textContent = Bizhar.t("plat_" + id);
    }
    translated(el("platform-title"), "plat_" + selected);
    translated(el("platform-hint"), hint);
    translated(el("finder-go"), "open_" + selected);
    el("active-icon").className = "finder-glyph glyph-" + selected;
    el("phone-fields").hidden = type !== "phone";
    el("name-field").hidden = type !== "text" && type !== "email";
    translated(el("value-label"), type === "email" ? "fEmail" : "fName");
    value.type = type === "email" ? "email" : "text";
    value.inputMode = type === "email" ? "email" : "text";
    value.placeholder = type === "email" ? "name@example.com" : "@username";
    el("voice").hidden = !speech.available || type === "qr";
    colour();
    syncActions();
  }
  function select(id) {
    if (!Object.hasOwn(f.platforms, id)) return;
    if (selected !== id) {
      if (field()) drafts.set(selected, field().value);
      selected = id;
      if (field()) field().value = drafts.get(id) || "";
    }
    speech.stop();
    scan.reset();
    f.destination(last, null);
    phone.removeAttribute("aria-invalid");
    value.removeAttribute("aria-invalid");
    say("");
    display();
  }
  for (const [id, p] of Object.entries(f.platforms)) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.platform = id;
    button.style.setProperty("--finder-colour", p.colour);
    const tile = document.createElement("span"),
      icon = document.createElement("span"),
      label = document.createElement("span");
    tile.className = "platform-tile-icon";
    tile.setAttribute("aria-hidden", "true");
    icon.className = "finder-glyph glyph-" + id;
    tile.append(icon);
    button.append(tile, label);
    button.addEventListener("click", () => select(id));
    el("platform-list").append(button);
    buttons.set(id, { button, label });
  }
  const showRecent = f.historyUI((entry) => {
    select(entry.platId);
    if (kind() === "phone") {
      const p = f.phone(entry.value, "", "");
      if (p) {
        f.country.restore(p);
        phone.value = p.national;
      }
    } else value.value = entry.value;
    edited();
    field()?.focus();
  }, say);
  for (const node of [phone, value]) {
    node.addEventListener("input", edited);
    node.addEventListener("change", () => syncActions());
  }
  for (const event of ["input", "change"])
    el("dial").addEventListener(event, () => {
      edited();
      card.countryChanged();
    });
  vcf.addEventListener("click", () => say("fVcf"));
  copyButton.addEventListener("click", async () => {
    const dest = current();
    syncActions(dest);
    if (!dest) return;
    const copied = await f.copy(dest.url, linkField);
    if (linkField.value === dest.url) say(copied ? "fLinkCopied" : "fCopyErr", !copied);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (kind() === "qr") {
      scan.choose();
      return;
    }
    const dest = current();
    if (!dest) {
      f.destination(last, null);
      const target = field();
      target.setAttribute("aria-invalid", "true");
      say(kind() === "phone" ? "fErrPhone" : kind() === "email" ? "fErrMail" : "fErrName", true);
      target.focus();
      return;
    }
    f.addRecent(selected, dest.value);
    showRecent();
    say("");
    syncActions(dest);
    f.destination(last, dest.url);
    last.click();
  });
  document.addEventListener("bizhar:language", () => {
    speech.stop();
    f.country.refresh();
    opts.refresh();
    display();
    scan.refresh();
    card.refresh();
    showRecent();
    say(message === "fListening" ? "" : message, status.dataset.kind === "error");
  });
  window.addEventListener("hashchange", () => {
    if (location.hash === "#scan") select("qr");
  });
  window.addEventListener("pageshow", () => {
    syncActions();
    showRecent();
  });
  select(location.hash === "#scan" ? "qr" : "whatsapp");
})();
