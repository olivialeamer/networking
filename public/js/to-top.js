// "Back to top" button: shows once you've scrolled down, on every page.
(() => {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "to-top";
  btn.setAttribute("aria-label", "Back to top");
  btn.innerHTML = '<span aria-hidden="true">↑</span> Top';
  btn.addEventListener("click", () => {
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    const target = document.querySelector(".brand");
    if (target) target.focus({ preventScroll: true });
  });
  document.body.appendChild(btn);
  const update = () => btn.classList.toggle("show", window.scrollY > 400);
  window.addEventListener("scroll", update, { passive: true });
  update();
})();
