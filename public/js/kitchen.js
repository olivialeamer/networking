// Home page: fridge and freezer doors swing open, then go to their page.
// The doors are ordinary links, so they still work if this script fails.
(function () {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.querySelectorAll("[data-door]").forEach((door) => {
    door.addEventListener("click", (e) => {
      // Let new-tab / modified clicks behave normally.
      if (reduceMotion || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      door.classList.add("open");
      setTimeout(() => { window.location.href = door.href; }, 600);
    });
  });

  // Close the doors again when someone comes back with the Back button.
  window.addEventListener("pageshow", () => {
    document.querySelectorAll("[data-door].open").forEach((d) => d.classList.remove("open"));
  });
})();
