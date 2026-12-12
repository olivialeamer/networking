// Home page: a fridge or freezer door swings open, the fridge zooms in
// toward that compartment, then the browser goes to its page (which fades in).
// The doors are ordinary links, so they still work if this script fails.
(function () {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let veil = null;
  let busy = false;

  function zoomInto(door) {
    // Zoom just the fridge corner: small enough to stay smooth on any laptop.
    const scene = door.closest(".fridge-corner") || document.getElementById("kitchen");
    if (!scene) return;
    const inside = door.parentElement.querySelector(".inside") || door;
    const r = inside.getBoundingClientRect();
    const s = scene.getBoundingClientRect();
    // On big or small screens the slide is scaled with CSS zoom; convert
    // screen pixels back to the element's own pixels.
    const z = scene.offsetWidth ? s.width / scene.offsetWidth : 1;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const scale = Math.min(2.6 / Math.max(1, z), Math.max(vw / r.width, vh / r.height) * 1.1);

    // Scale around the compartment's centre and slide it to the middle of the screen.
    scene.style.transformOrigin = `${(cx - s.left) / z}px ${(cy - s.top) / z}px`;
    scene.classList.add("zooming");
    document.documentElement.style.overflow = "hidden";
    scene.style.transform = `translate(${(vw / 2 - cx) / z}px, ${(vh / 2 - cy) / z}px) scale(${scale})`;

    veil = document.createElement("div");
    veil.className = "zoom-veil" + (door.dataset.door === "freezer" ? " freezer" : "");
    document.body.appendChild(veil);
    void veil.offsetWidth; // let the browser draw it see-through first, so it fades
    veil.classList.add("on");
  }

  function openDoor(door, href, e) {
    // Let new-tab / modified clicks behave normally.
    if (reduceMotion || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    door.classList.add("open");
    try { sessionStorage.setItem("zoom", door.dataset.door); } catch (err) { /* private mode: no fade-in */ }
    setTimeout(() => zoomInto(door), 380);
    setTimeout(() => { window.location.href = href; }, 1150);
  }

  document.querySelectorAll("[data-door]").forEach((door) => {
    door.addEventListener("click", (e) => openDoor(door, door.href, e));
  });

  // "The solution" card opens the fridge door the same way.
  document.querySelectorAll("[data-opens]").forEach((card) => {
    const door = document.querySelector(`[data-door="${card.dataset.opens}"]`);
    if (door) card.addEventListener("click", (e) => openDoor(door, card.href, e));
  });

  // Reset everything when someone comes back with the Back button.
  window.addEventListener("pageshow", () => {
    busy = false;
    document.querySelectorAll("[data-door].open").forEach((d) => d.classList.remove("open"));
    document.querySelectorAll(".zooming").forEach((el) => {
      el.classList.remove("zooming");
      el.style.transform = "";
    });
    document.documentElement.style.overflow = "";
    if (veil) { veil.remove(); veil = null; }
    try { sessionStorage.removeItem("zoom"); } catch (err) { /* ignore */ }
  });
})();
