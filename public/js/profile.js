import * as store from "./storage.js";
import { renderPrefsFields, readPrefsFields, validatePrefs, esc } from "./prefs-form.js";
import * as B from "./budget.js";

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

// ---- Saved lists ---------------------------------------------------------------

const fmtDate = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

function renderSavedLists() {
  const lists = store.getLists();
  const box = $("saved-lists");
  if (!lists.length) {
    box.innerHTML = `<p class="muted">No saved lists yet. Make a list in the <a href="/planner.html">planner</a> and tap "Save to My Profile."</p>`;
    return;
  }
  box.innerHTML = `<ul class="plain-list">${lists
    .map(
      (l) => `
      <li data-id="${esc(l.id)}">
        <div class="grow">
          <strong class="list-title">${esc(l.name)}</strong><br>
          <span class="muted small">${fmtDate(l.updatedAt)} · ${l.items.length} items · ${B.money(B.listTotal(l.items))} of ${B.money(l.prefs.budget)}</span>
        </div>
        <div class="actions" style="margin:0">
          <button type="button" class="primary icon-button" data-action="open">Open</button>
          <button type="button" class="secondary icon-button" data-action="rename">Rename</button>
          <button type="button" class="secondary icon-button" data-action="duplicate">Duplicate</button>
          <button type="button" class="danger icon-button" data-action="delete">Delete</button>
        </div>
      </li>`
    )
    .join("")}</ul>`;
}

$("saved-lists").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const li = btn.closest("li");
  const id = li.dataset.id;
  const list = store.getList(id);
  if (!list) return;
  const action = btn.dataset.action;

  if (action === "open") {
    const current = store.getCurrent();
    if (current && current.items && current.id !== id && !confirm("Open this list? The list currently in the planner will be replaced (saved lists are kept).")) return;
    store.setCurrent(structuredClone(list));
    location.href = "/planner.html#list";
  } else if (action === "rename") {
    li.querySelector(".grow").innerHTML = `
      <input type="text" maxlength="80" value="${esc(list.name)}" aria-label="New name for ${esc(list.name)}">
      <div class="actions"><button type="button" class="primary icon-button" data-action="rename-save">Save name</button><button type="button" class="secondary icon-button" data-action="rename-cancel">Cancel</button></div>`;
    li.querySelector("input").focus();
  } else if (action === "rename-save") {
    const name = li.querySelector("input").value;
    store.renameList(id, name);
    const current = store.getCurrent();
    if (current && current.id === id) store.setCurrent({ ...current, name: store.getList(id).name });
    renderSavedLists();
  } else if (action === "rename-cancel") {
    renderSavedLists();
  } else if (action === "duplicate") {
    store.duplicateList(id);
    renderSavedLists();
  } else if (action === "delete") {
    if (!confirm(`Delete "${list.name}"? This can't be undone.`)) return;
    store.deleteList(id);
    const current = store.getCurrent();
    if (current && current.id === id) store.setCurrent({ ...current, id: null });
    renderSavedLists();
  }
});

$("saved-lists").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("input")) {
    e.preventDefault();
    e.target.closest("li").querySelector('[data-action="rename-save"]').click();
  }
});

// ---- Receipt history + CSV export ---------------------------------------------

function renderReceipts() {
  const receipts = store.getReceipts().slice().reverse();
  const box = $("receipt-history");
  $("export-csv").disabled = !receipts.length;
  if (!receipts.length) {
    box.innerHTML = `<p class="muted">No receipt checks yet. After shopping, enter your receipt total at the bottom of the planner.</p>`;
    return;
  }
  box.innerHTML = `<ul class="plain-list">${receipts
    .map(
      (r) => `
      <li data-id="${esc(r.id)}">
        <div class="grow">
          <strong>${esc(r.listName || "List")}</strong> <span class="muted small">· ${fmtDate(r.date)}${r.store ? ` · ${esc(r.store)}` : ""}</span><br>
          <span class="small">Receipt ${B.money(r.receiptTotal)} vs. estimate ${B.money(r.estimateTotal)}:
            <strong class="${r.diff > 0 ? "over-text" : "ok-text"}">${r.diff >= 0 ? "+" : "−"}${B.money(Math.abs(r.diff))}${r.pct !== null && r.pct !== undefined ? ` (${r.pct > 0 ? "+" : ""}${r.pct}%)` : ""}</strong>
            · ${r.underBudget ? "under" : "over"} ${B.money(r.budget)} budget</span>
          ${r.note ? `<br><span class="muted small">${esc(r.note)}</span>` : ""}
        </div>
        <button type="button" class="danger icon-button" data-action="delete-receipt" aria-label="Delete this receipt check">Delete</button>
      </li>`
    )
    .join("")}</ul>`;
}

$("receipt-history").addEventListener("click", (e) => {
  const btn = e.target.closest('[data-action="delete-receipt"]');
  if (!btn) return;
  if (!confirm("Delete this receipt check?")) return;
  store.deleteReceipt(btn.closest("li").dataset.id);
  renderReceipts();
});

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote everything; also stop spreadsheet formulas from text fields.
  const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function receiptsCsv(receipts) {
  const header = [
    "date", "list_name", "store", "people", "meals", "budget", "items",
    "ai_estimate_total", "list_total_after_edits", "receipt_total",
    "diff_vs_estimate_usd", "diff_vs_estimate_pct", "under_budget", "note",
  ];
  const rows = receipts.map((r) => [
    r.date, r.listName, r.store, r.people, r.meals, (r.budget ?? 0).toFixed(2), r.itemCount,
    (r.estimateTotal ?? 0).toFixed(2), (r.listTotal ?? 0).toFixed(2), (r.receiptTotal ?? 0).toFixed(2),
    (r.diff ?? 0).toFixed(2), r.pct ?? "", r.underBudget ? "yes" : "no", r.note,
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

$("export-csv").addEventListener("click", () => {
  const csv = receiptsCsv(store.getReceipts());
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `receipt-checks-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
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
  renderSavedLists();
  renderReceipts();
}

renderAll();

// ---- Start shopping / start the list ------------------------------------------
// If a list is in progress, the button picks it up; otherwise it starts a new one.
{
  const current = store.getCurrent();
  if (current && Array.isArray(current.items) && current.items.length) {
    const left = current.items.filter((i) => !i.got).length;
    document.getElementById("go-btn").textContent = "Start shopping →";
    document.getElementById("go-btn").href = "/planner.html#list";
    document.getElementById("go-text").textContent = `"${current.name}" is ready: ${left} of ${current.items.length} item${current.items.length > 1 ? "s" : ""} still to get.`;
  }
}
