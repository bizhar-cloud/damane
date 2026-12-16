(() => {
  "use strict";
  const panel = document.querySelector(".contact-panel");
  const services = panel.querySelector(".services");
  const slides = Array.from(services.querySelectorAll(".service-slide"));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let current = 0;
  let timer;

  function advance() {
    const outgoing = slides[current];
    outgoing.classList.remove("is-entering");
    outgoing.setAttribute("aria-hidden", "true");

    current = (current + 1) % slides.length;
    const incoming = slides[current];
    panel.dataset.activeService = incoming.dataset.service;
    incoming.setAttribute("aria-hidden", "false");
    incoming.classList.add("is-entering");
  }

  function schedule() {
    clearInterval(timer);
    if (!document.hidden && !reducedMotion.matches) {
      timer = setInterval(advance, 4800);
    }
  }

  function applyMotionPreference() {
    services.toggleAttribute("data-rotating", !reducedMotion.matches);
    panel.dataset.activeService = slides[current].dataset.service;
    slides.forEach((slide, index) => {
      slide.classList.remove("is-entering");
      if (reducedMotion.matches) slide.removeAttribute("aria-hidden");
      else slide.setAttribute("aria-hidden", String(index !== current));
    });
    schedule();
  }

  if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", applyMotionPreference);
  else reducedMotion.addListener(applyMotionPreference);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("pageshow", schedule);
  window.addEventListener("pagehide", () => clearInterval(timer));
  applyMotionPreference();
})();
