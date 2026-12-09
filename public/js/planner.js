import * as store from "./storage.js";
import { renderPrefsFields, readPrefsFields, validatePrefs, esc } from "./prefs-form.js";
import { filterItems } from "./food-filter.js";
import * as B from "./budget.js";

const $ = (id) => document.getElementById(id);
const CATEGORY_ORDER = ["Produce", "Protein", "Dairy & eggs", "Grains & bread", "Pantry", "Frozen", "Snacks", "Drinks", "Other"];

if (!store.storageAvailable()) $("storage-warning").classList.remove("hidden");

// ---- Form -------------------------------------------------------------------

function renderForm(prefs) {
  renderPrefsFields($("prefs-fields"), prefs, { includeStore: true });
  const dislikes = store.getDislikes();
  $("dislike-summary").innerHTML = dislikes.length
    ? `${dislikes.map(esc).join(", ")} · <a href="/profile.html">edit</a>`
    : `None yet · <a href="/profile.html">add some in My Profile</a>`;
}

function showFormError(msg, { retry = false } = {}) {
  const box = $("form-error");
  box.classList.toggle("hidden", !msg);
  box.innerHTML = msg
    ? `${esc(msg)}${retry ? ` <div class="actions"><button type="button" class="secondary icon-button" id="retry-btn">Try again</button></div>` : ""}`
    : "";
  if (retry) $("retry-btn").addEventListener("click", () => $("plan-form").requestSubmit());
}

function setLoading(on) {
  const btn = $("generate-btn");
  btn.disabled = on;
  btn.textContent = on ? "Stocking your fridge… (up to 30 seconds)" : "Make my grocery list";
  $("plan-form").setAttribute("aria-busy", on ? "true" : "false");
}

let inFlight = null;

$("plan-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (inFlight) return;
  const prefs = readPrefsFields(e.target, store.getProfile());
  const problem = validatePrefs(prefs);
  showFormError(problem);
  if (problem) return;

  const dislikes = store.getDislikes();
  setLoading(true);
  inFlight = new AbortController();
  const timer = setTimeout(() => inFlight && inFlight.abort(), 60_000);

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Note: the visitor's name is never sent.
      body: JSON.stringify({ ...prefs, dislikes }),
      signal: inFlight.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || !data || data.error) {
      throw new Error((data && data.error) || "The planner couldn't make a list just now.");
    }
    const list = buildList(data, prefs, dislikes);
    if (!list) throw new Error("The AI's answer came back in a form the planner couldn't read.");
    store.setCurrent(list);
    showFormError("");
    renderList();
    $("list-section").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    const msg = err.name === "AbortError" ? "That took too long." : err.message;
    showFormError(`${msg} Your form is still filled in.`, { retry: true });
  } finally {
    clearTimeout(timer);
    inFlight = null;
    setLoading(false);
  }
});

// Turns the server's answer into the list we keep and edit.
// Checks everything again here, in case anything slipped through.
function buildList(data, prefs, dislikes) {
  if (!data || !Array.isArray(data.items)) return null;
  const items = data.items
    .filter((i) => i && typeof i.name === "string" && Number.isFinite(Number(i.estPrice)))
    .map((i) => ({
      id: store.uid(),
      name: i.name,
      category: CATEGORY_ORDER.includes(i.category) ? i.category : "Other",
      quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1,
      unit: String(i.unit || "item"),
      estPrice: Number(i.estPrice),
      price: Number(i.estPrice), // the editable price starts at the estimate
      servings: Number(i.servings) > 0 ? Number(i.servings) : 0,
      got: false,
    }));
  const { items: kept, removed } = filterItems(items, { dislikes, diet: prefs.diet });
  if (!kept.length) return null;
  const date = new Date();
  return {
    id: null,
    name: `Week of ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
    createdAt: date.toISOString(),
    prefs: { ...prefs, dislikes },
    items: kept,
    mealPlan: Array.isArray(data.mealPlan) ? data.mealPlan : [],
    removed: [...(Array.isArray(data.removed) ? data.removed : []), ...removed],
  };
}

// ---- List view ------------------------------------------------------------------

function groupByCategory(items) {
  const groups = new Map(CATEGORY_ORDER.map((c) => [c, []]));
  for (const item of items) groups.get(groups.has(item.category) ? item.category : "Other").push(item);
  return [...groups].filter(([, list]) => list.length);
}

function qtyText(item) {
  const q = Number.isInteger(item.quantity) ? item.quantity : item.quantity.toFixed(2).replace(/0+$/, "");
  return `${q} ${item.unit}`;
}

export function renderList() {
  const list = store.getCurrent();
  const section = $("list-section");
  if (!list || !list.items) {
    section.classList.add("hidden");
    section.innerHTML = "";
    return;
  }
  const budget = list.prefs.budget;
  const total = B.listTotal(list.items);
  const left = B.remaining(budget, list.items);
  const over = left < 0;
  const perServing = B.listPerServing(list.items);

  section.classList.remove("hidden");
  section.innerHTML = `
    <div class="card tape" id="list-card">
      <span class="script" style="font-size:1.5rem">your list</span>
      <h2 style="margin-top:0">${esc(list.name)}</h2>
      <p class="note small" style="margin-bottom:0.75rem"><strong>Prices are AI estimates, not current store prices. Edit them as you shop.</strong></p>
      <p class="totals">
        Estimated total <strong>${B.money(total)}</strong> of ${B.money(budget)} ·
        <strong class="${over ? "over-text" : "ok-text"}">${over ? `${B.money(-left)} over` : `${B.money(left)} left`}</strong>
        ${perServing !== null ? `<br><span class="muted small">About ${B.money(perServing)} per serving</span>` : ""}
      </p>
      ${
        list.removed && list.removed.length
          ? `<p class="success small">Removed ${list.removed.length} suggestion${list.removed.length > 1 ? "s" : ""} that didn't fit you: ${list.removed
              .map((r) => `${esc(r.name)} <span class="muted">(${esc(r.reason)})</span>`)
              .join("; ")}.</p>`
          : ""
      }
    </div>

    ${groupByCategory(list.items)
      .map(
        ([category, items]) => `
      <section class="shelf-card" aria-label="${esc(category)}">
        <h3>${esc(category)}</h3>
        <ul class="item-list">
          ${items
            .map(
              (i) => `
            <li class="item">
              <span class="item-name">${esc(i.name)}</span>
              <span class="item-qty muted small">${esc(qtyText(i))}${i.servings ? ` · ${i.servings} servings` : ""}</span>
              <span class="item-price">${B.money(i.price)} <span class="muted small">est.</span></span>
            </li>`
            )
            .join("")}
        </ul>
      </section>`
      )
      .join("")}

    ${
      list.mealPlan && list.mealPlan.length
        ? `<div class="card recipe-card" style="border-top-color:var(--butter)">
        <h3 style="margin-top:0">Meal ideas</h3>
        <ul class="meal-list">
          ${list.mealPlan
            .map((m) => `<li><strong>${esc(m.meal)}</strong>${m.times ? ` <span class="muted small">× ${m.times}</span>` : ""}${m.uses ? `<br><span class="muted small">Uses: ${esc(m.uses)}</span>` : ""}</li>`)
            .join("")}
        </ul>
      </div>`
        : ""
    }
  `;
}

// ---- Utilities ----------------------------------------------------------------------

$("start-over").addEventListener("click", () => {
  if (!confirm("Start over? This clears the current list. Saved lists and your profile are kept.")) return;
  store.setCurrent(null);
  showFormError("");
  renderList();
  renderForm(store.getProfile());
  window.scrollTo({ top: 0, behavior: "smooth" });
});

// Re-open the list being worked on, with the form showing the settings it was made with.
const current = store.getCurrent();
renderForm(current && current.prefs ? current.prefs : store.getProfile());
renderList();
