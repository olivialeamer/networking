import * as store from "./storage.js";
import { renderPrefsFields, readPrefsFields, validatePrefs, esc } from "./prefs-form.js";

const $ = (id) => document.getElementById(id);

if (!store.storageAvailable()) $("storage-warning").classList.remove("hidden");

function renderForm(prefs) {
  renderPrefsFields($("prefs-fields"), prefs, { includeStore: true });
  const dislikes = store.getDislikes();
  $("dislike-summary").innerHTML = dislikes.length
    ? `${dislikes.map(esc).join(", ")} · <a href="/profile.html">edit</a>`
    : `None yet · <a href="/profile.html">add some in My Profile</a>`;
}

function showFormError(msg) {
  const box = $("form-error");
  box.textContent = msg;
  box.classList.toggle("hidden", !msg);
}

$("plan-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const prefs = readPrefsFields(e.target, store.getProfile());
  const problem = validatePrefs(prefs);
  showFormError(problem);
  if (problem) return;
  // Stage 2 connects this to the AI.
  showFormError("List generation is coming in the next build stage.");
});

$("start-over").addEventListener("click", () => {
  if (!confirm("Start over? This clears the current list. Saved lists and your profile are kept.")) return;
  store.setCurrent(null);
  showFormError("");
  $("list-section").classList.add("hidden");
  $("list-section").innerHTML = "";
  renderForm(store.getProfile());
  window.scrollTo({ top: 0, behavior: "smooth" });
});

renderForm(store.getProfile());
