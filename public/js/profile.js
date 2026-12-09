import * as store from "./storage.js";
import { renderPrefsFields, readPrefsFields, validatePrefs, esc } from "./prefs-form.js";

const $ = (id) => document.getElementById(id);

if (!store.storageAvailable()) $("storage-warning").classList.remove("hidden");

// ---- Profile defaults ------------------------------------------------------

function renderProfile() {
  const p = store.getProfile();
  $("pf-name").value = p.name || "";
  renderPrefsFields($("prefs-fields"), p, { includeStore: true });
  $("greeting").textContent = p.name ? `${p.name}'s Profile` : "My Profile";
}

$("profile-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const current = store.getProfile();
  const prefs = readPrefsFields(e.target, current);
  const problem = validatePrefs(prefs);
  const err = $("profile-error");
  err.textContent = problem;
  err.classList.toggle("hidden", !problem);
  if (problem) return;
  const name = $("pf-name").value.trim().slice(0, 40);
  store.setProfile({ ...prefs, name });
  renderProfile();
  const msg = $("profile-saved");
  msg.classList.remove("hidden");
  setTimeout(() => msg.classList.add("hidden"), 2500);
});

// ---- Dislikes ---------------------------------------------------------------

function renderDislikes() {
  const list = store.getDislikes();
  const ul = $("dislike-list");
  if (!list.length) {
    ul.innerHTML = `<li class="muted">Nothing added yet.</li>`;
    return;
  }
  ul.innerHTML = list
    .map(
      (food, i) => `
      <li data-index="${i}">
        <span class="grow dislike-text">${esc(food)}</span>
        <button type="button" class="secondary icon-button" data-action="edit">Edit</button>
        <button type="button" class="danger icon-button" data-action="remove" aria-label="Remove ${esc(food)}">Remove</button>
      </li>`
    )
    .join("");
}

$("dislike-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("dislike-input");
  store.addDislike(input.value);
  input.value = "";
  input.focus();
  renderDislikes();
});

$("dislike-list").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const li = btn.closest("li");
  const index = Number(li.dataset.index);
  const action = btn.dataset.action;

  if (action === "remove") {
    store.removeDislike(index);
    renderDislikes();
  } else if (action === "edit") {
    const food = store.getDislikes()[index];
    li.innerHTML = `
      <input type="text" class="grow" maxlength="60" value="${esc(food)}" aria-label="Edit food">
      <button type="button" class="primary icon-button" data-action="save">Save</button>
      <button type="button" class="secondary icon-button" data-action="cancel">Cancel</button>`;
    li.querySelector("input").focus();
  } else if (action === "save") {
    store.updateDislike(index, li.querySelector("input").value);
    renderDislikes();
  } else if (action === "cancel") {
    renderDislikes();
  }
});

$("dislike-list").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("input")) {
    e.preventDefault();
    e.target.closest("li").querySelector('[data-action="save"]').click();
  }
});

// ---- Clear all ----------------------------------------------------------------

$("clear-start").addEventListener("click", () => {
  $("clear-confirm").classList.remove("hidden");
  $("clear-start").classList.add("hidden");
  $("clear-no").focus();
});
$("clear-no").addEventListener("click", () => {
  $("clear-confirm").classList.add("hidden");
  $("clear-start").classList.remove("hidden");
});
$("clear-yes").addEventListener("click", () => {
  store.clearAll();
  $("clear-confirm").classList.add("hidden");
  $("clear-start").classList.remove("hidden");
  renderAll();
  alert("All your data has been deleted from this browser.");
});

function renderAll() {
  renderProfile();
  renderDislikes();
}

renderAll();
