/* Shared, touch- and keyboard-operated list for languages and Finder colours. */
(() => {
  "use strict";
  let dismissCurrent;
  function element(tag, className) {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }
  function mark(option) {
    const { flag, colour } = option.dataset;
    const node = element("span", flag ? "country-flag flag-" + flag : "colour-swatch");
    if (colour) node.style.backgroundColor = colour;
    node.setAttribute("aria-hidden", "true");
    return node;
  }
  function name(option) {
    const label = element("bdi", "choice-name");
    label.textContent = option.text;
    label.dir = option.dir || "auto";
    if (option.lang) label.lang = option.lang;
    return label;
  }
  function createPicker(select, kind, title) {
    const trigger = element("button", "choice-trigger choose-" + kind);
    trigger.type = "button";
    trigger.id = select.id + "-trigger";
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const panel = element("div", "choice-panel panel-" + kind);
    panel.hidden = true;
    const heading = element("div", "choice-heading");
    heading.id = select.id + "-heading";
    const list = element("div", "choice-list");
    list.id = select.id + "-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-labelledby", heading.id);
    trigger.setAttribute("aria-controls", list.id);
    panel.append(heading, list);
    document.body.append(panel);
    for (const label of Array.from(select.labels || [])) label.htmlFor = trigger.id;
    select.after(trigger);
    select.hidden = true;
    let active = 0, frame = 0, typed = "", lastKey = 0;

    function refresh() {
      const chosen = select.options[select.selectedIndex];
      if (!chosen) return;
      const caption = name(chosen);
      trigger.replaceChildren(mark(chosen), caption, element("span", "choice-arrow"));
      trigger.setAttribute("aria-label", title() + " · " + chosen.text);
      heading.textContent = title();
      if (!panel.hidden) {
        buildRows();
        focusRow(select.selectedIndex);
        place();
      }
    }
    function buildRows() {
      const rows = document.createDocumentFragment();
      for (const option of select.options) {
        const row = element("div", "choice-row");
        row.id = list.id + "-" + option.value;
        row.dataset.value = option.value;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(option.selected));
        row.append(mark(option), name(option));
        if (option.dataset.colour) {
          const hex = element("bdi", "choice-hex");
          hex.dir = "ltr";
          hex.textContent = option.dataset.colour.toUpperCase();
          hex.setAttribute("aria-hidden", "true");
          row.append(hex);
        }
        const check = element("span", "choice-check");
        check.setAttribute("aria-hidden", "true");
        row.append(check);
        rows.append(row);
      }
      list.replaceChildren(rows);
    }
    function focusRow(index) {
      list.children[active]?.classList.remove("is-active");
      active = Math.max(0, Math.min(index, list.children.length - 1));
      const row = list.children[active];
      row.classList.add("is-active");
      trigger.setAttribute("aria-activedescendant", row.id);
      const distance = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (distance < 0) list.scrollTop += distance;
      else if (distance + row.offsetHeight > list.clientHeight) list.scrollTop += distance + row.offsetHeight - list.clientHeight;
    }
    function place() {
      if (panel.hidden) return;
      const view = window.visualViewport;
      const left = view?.offsetLeft || 0, top = view?.offsetTop || 0;
      const width = Math.min(view?.width || innerWidth, document.documentElement.clientWidth);
      const height = view?.height || innerHeight;
      const rect = trigger.getBoundingClientRect();
      if (!rect.width || rect.bottom <= top || rect.top >= top + height) { close(); return; }
      const margin = 8, gap = 6;
      const preferredWidth = kind === "language" ? 258 : Math.min(400, Math.max(290, rect.width));
      const panelWidth = Math.min(preferredWidth, width - 2 * margin);
      panel.style.width = panelWidth + "px";
      const natural = Math.min(520, list.scrollHeight + heading.offsetHeight + 2);
      const above = rect.top - top - margin - gap, below = top + height - margin - rect.bottom - gap;
      const up = below < natural && above > below;
      const room = Math.max(above, below) < 125 ? height - 2 * margin : (up ? above : below);
      panel.style.maxHeight = Math.max(64, Math.min(natural, room)) + "px";
      const panelHeight = panel.offsetHeight;
      const x = document.documentElement.dir === "rtl" ? rect.right - panelWidth : rect.left;
      const y = up ? rect.top - gap - panelHeight : rect.bottom + gap;
      panel.style.left = Math.max(left + margin, Math.min(x, left + width - margin - panelWidth)) + "px";
      panel.style.top = Math.max(top + margin, Math.min(y, top + height - margin - panelHeight)) + "px";
    }
    function reposition(event) {
      if (event.target instanceof Node && panel.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    function outside(event) {
      if (!trigger.contains(event.target) && !panel.contains(event.target)) close();
    }
    function open() {
      if (!panel.hidden || !select.options.length) return;
      dismissCurrent?.();
      dismissCurrent = close;
      buildRows();
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      place();
      if (panel.hidden) return;
      focusRow(select.selectedIndex);
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("focusin", outside);
      document.addEventListener("scroll", reposition, true);
      window.addEventListener("resize", reposition);
      window.visualViewport?.addEventListener("resize", reposition);
      window.visualViewport?.addEventListener("scroll", reposition);
    }
    function close() {
      if (panel.hidden) return;
      panel.hidden = true;
      typed = "";
      dismissCurrent = null;
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeAttribute("aria-activedescendant");
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("scroll", reposition);
    }
    function commit(value) {
      close();
      trigger.focus({preventScroll: true});
      if (select.value === value) return;
      select.value = value;
      select.dispatchEvent(new Event("change", {bubbles: true}));
    }
    trigger.addEventListener("click", () => {
      trigger.focus({preventScroll: true});
      if (panel.hidden) open();
      else close();
    });
    trigger.addEventListener("keydown", event => {
      const key = event.key;
      if (key === "Tab") { close(); return; }
      if (key === "Escape") {
        if (!panel.hidden) { event.preventDefault(); event.stopPropagation(); close(); }
        return;
      }
      const closed = panel.hidden;
      if (["ArrowDown", "ArrowUp", "Home", "End", "Enter", " "].includes(key)) {
        event.preventDefault();
        if (closed) open();
        if (panel.hidden) return;
        if (key === "Home") focusRow(0);
        else if (key === "End") focusRow(select.length - 1);
        else if (!closed && key === "ArrowDown") focusRow(active + 1);
        else if (!closed && key === "ArrowUp") focusRow(active - 1);
        else if (!closed && (key === "Enter" || key === " ")) commit(select.options[active].value);
      } else if (key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
        event.preventDefault();
        if (closed) open();
        const now = Date.now();
        typed = (now - lastKey < 700 ? typed : "") + key.toLocaleLowerCase();
        lastKey = now;
        const index = Array.from(select.options).findIndex(o => o.text.toLocaleLowerCase().startsWith(typed));
        if (index >= 0 && !panel.hidden) focusRow(index);
      }
    });
    list.addEventListener("mousedown", event => event.preventDefault());
    list.addEventListener("click", event => {
      const row = event.target.closest('[role="option"]');
      if (row) commit(row.dataset.value);
    });
    select.addEventListener("change", refresh);
    window.addEventListener("pagehide", close);
    refresh();
    return {refresh};
  }
  window.Bizhar.createPicker = createPicker;
})();
