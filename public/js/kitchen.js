// Home page: a fridge or freezer door swings open, the kitchen zooms into
// that compartment, then the browser goes to its page (which fades in).
// The doors are ordinary links, so they still work if this script fails.
(function () {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scene = document.getElementById("kitchen");
  let veil = null;

  function zoomInto(door) {
    const inside = door.parentElement.querySelector(".inside") || door;
    const r = inside.getBoundingClientRect();
    const s = scene.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const scale = Math.max(vw / r.width, vh / r.height) * 1.15;

    // Scale around the compartment's centre and slide it to the middle of the screen.
    scene.style.transformOrigin = `${cx - s.left}px ${cy - s.top}px`;
    scene.classList.add("zooming");
    document.documentElement.style.overflow = "hidden";
    scene.style.transform = `translate(${vw / 2 - cx}px, ${vh / 2 - cy}px) scale(${scale})`;

    veil = document.createElement("div");
    veil.className = "zoom-veil" + (door.dataset.door === "freezer" ? " freezer" : "");
    document.body.appendChild(veil);
    void veil.offsetWidth; // let the browser draw it see-through first, so it fades
    veil.classList.add("on");
  }

  document.querySelectorAll("[data-door]").forEach((door) => {
    door.addEventListener("click", (e) => {
      // Let new-tab / modified clicks behave normally.
      if (reduceMotion || !scene || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (scene.classList.contains("zooming")) return;
      door.classList.add("open");
      try { sessionStorage.setItem("zoom", door.dataset.door); } catch (err) { /* private mode: no fade-in */ }
      setTimeout(() => zoomInto(door), 380);
      setTimeout(() => { window.location.href = door.href; }, 1150);
    });
  });

  // Reset everything when someone comes back with the Back button.
  window.addEventListener("pageshow", () => {
    document.querySelectorAll("[data-door].open").forEach((d) => d.classList.remove("open"));
    if (scene) {
      scene.classList.remove("zooming");
      scene.style.transform = "";
    }
    document.documentElement.style.overflow = "";
    if (veil) { veil.remove(); veil = null; }
    try { sessionStorage.removeItem("zoom"); } catch (err) { /* ignore */ }
  });
})();
