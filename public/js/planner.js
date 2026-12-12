import * as store from "./storage.js";
import { renderPrefsFields, readPrefsFields, validatePrefs, esc } from "./prefs-form.js";
import { filterItems, makeMatcher } from "./food-filter.js";
import * as B from "./budget.js";

const $ = (id) => document.getElementById(id);
const ADDED = "Added while shopping";
const CATEGORY_ORDER = ["Produce", "Protein", "Dairy & eggs", "Grains & bread", "Pantry", "Frozen", "Snacks", "Drinks", "Other", ADDED];

if (!store.storageAvailable()) $("storage-warning").classList.remove("hidden");

// ---- Form -------------------------------------------------------------------

function renderForm(prefs) {
  renderPrefsFields($("prefs-fields"), prefs, { includeStore: true });
  $("wants-input").value = (prefs.wants || []).join(", ");
  renderDislikeSummary();
}

// "oat milk, apples;peanut butter" -> ["oat milk", "apples", "peanut butter"], no repeats
function readWants() {
  const seen = new Set();
  return $("wants-input").value.split(/[,;\n]/).map((w) => w.trim().replace(/\s+/g, " ").slice(0, 60))
    .filter((w) => w && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase())).slice(0, 20);
}

function renderDislikeSummary() {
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

  prefs.wants = readWants();
  // A food you ask for wins over a "don't want" that matches it.
  const wanted = makeMatcher(prefs.wants);
  const dislikes = store.getDislikes().filter((d) => !wanted(d) && !makeMatcher([d])(prefs.wants.join(" | ")));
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
  // Foods you asked for: mark them, and add any the AI left out (price to fill in).
  for (const want of prefs.wants || []) {
    const isIt = makeMatcher([want]);
    const found = kept.filter((i) => isIt(i.name));
    if (found.length) found.forEach((i) => (i.wanted = true));
    else kept.push({ id: store.uid(), name: want, category: "Other", quantity: 1, unit: "item", estPrice: 0, price: 0, servings: 0, got: false, wanted: true, noPrice: true });
  }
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
// Everything below edits the "current" list. Totals are recalculated in
// budget.js every time something changes.

function groupByCategory(items) {
  const groups = new Map(CATEGORY_ORDER.map((c) => [c, []]));
  for (const item of items) groups.get(groups.has(item.category) ? item.category : "Other").push(item);
  return [...groups].filter(([, list]) => list.length);
}

const fmtQty = (q) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100));

function itemRow(i) {
  const ps = B.perServing(i);
  return `
    <li class="item${i.got ? " got" : ""}" data-id="${esc(i.id)}">
      <label class="got-box" title="Got it">
        <input type="checkbox" data-field="got" ${i.got ? "checked" : ""} aria-label="Got ${esc(i.name)}">
      </label>
      <div class="item-main">
        <span class="item-name">${esc(i.name)}</span>${i.wanted ? ` <span class="tag tag-want">you asked</span>` : ""}${i.added ? ` <span class="tag tag-added">added</span>` : ""}${i.noPrice ? ` <span class="tag tag-price">add a price</span>` : ""}
        <span class="item-meta muted small">${esc(i.unit)}${i.servings ? ` · ${i.servings} servings` : ""}${ps !== null ? ` · <span data-show="ps">${B.money(ps)}</span>/serving` : ""}</span>
        <div class="item-edit">
          <label class="mini-field">Qty
            <input type="number" inputmode="decimal" min="0.1" max="999" step="any" data-field="quantity" value="${fmtQty(i.quantity)}" aria-label="Quantity of ${esc(i.name)}">
          </label>
          <label class="mini-field price-field">$
            <input type="number" inputmode="decimal" min="0" max="999" step="0.01" data-field="price" value="${(Number(i.price) || 0).toFixed(2)}" aria-label="Price for ${esc(i.name)}">
          </label>
          ${i.added || i.noPrice || i.price !== i.estPrice ? "" : `<span class="est-tag small">est.</span>`}
          <button type="button" class="dislike-btn" data-action="dislike" title="Remove it and save it to Foods I don't want, so future lists skip it">Don't suggest again</button>
        </div>
      </div>
      <button type="button" class="remove-btn" data-action="remove" aria-label="Remove ${esc(i.name)}">✕</button>
    </li>`;
}

// "Bananas (bunch)" -> "Bananas"; "Rice, brown, 2 lb" -> "Rice". Keeps the saved
// dislike short so it also matches the same food in future lists.
function dislikeName(name) {
  const short = String(name || "").replace(/\([^)]*\)/g, " ").split(/[,–—]| - /)[0].replace(/\s+/g, " ").trim();
  return short || String(name || "").trim();
}

function setFormCollapsed(collapsed) {
  $("form-section").classList.toggle("collapsed", collapsed);
  $("show-form").setAttribute("aria-expanded", String(!collapsed));
}

$("show-form").addEventListener("click", () => setFormCollapsed(false));

export function renderList() {
  const list = store.getCurrent();
  const section = $("list-section");
  const bar = $("budget-bar");
  if (!list || !list.items) {
    section.classList.add("hidden");
    section.innerHTML = "";
    bar.classList.add("hidden");
    setFormCollapsed(false);
    return;
  }
  setFormCollapsed(true);

  section.classList.remove("hidden");
  bar.classList.remove("hidden");
  section.innerHTML = `
    <div class="card tape" id="list-card">
      <span class="mag mag-cherry" style="right:12px;top:-14px" aria-hidden="true"></span>
      <span class="script" style="font-size:1.5rem">your list</span>
      <h2 style="margin-top:0">${esc(list.name)}</h2>
      ${list.id ? `<p class="muted small" style="margin-top:-0.4rem">Saved in My Profile. Use "Save changes" after editing.</p>` : ""}
      <p class="note small" style="margin-bottom:0.75rem"><strong>Prices are AI estimates, not current store prices. Edit them as you shop.</strong></p>
      <div id="summary"></div>
      ${
        list.removed && list.removed.length
          ? `<p class="success small" style="margin-top:0.75rem">Removed ${list.removed.length} suggestion${list.removed.length > 1 ? "s" : ""} that didn't fit you: ${list.removed
              .map((r) => `${esc(r.name)} <span class="muted">(${esc(r.reason)})</span>`)
              .join("; ")}.</p>`
          : ""
      }
      <p class="muted small" style="margin:0.75rem 0 0">Tick <strong>✓</strong> as things go in your cart. Change the quantity and the price adjusts; type the shelf price to replace the estimate.</p>
    </div>

    <div id="shelves">
      ${groupByCategory(list.items)
        .map(
          ([category, items]) => `
        <section class="shelf-card" aria-label="${esc(category)}">
          <h3>${esc(category)}</h3>
          <ul class="item-list">${items.map(itemRow).join("")}</ul>
        </section>`
        )
        .join("")}
      ${list.items.length ? "" : `<p class="card muted">This list is empty. Tap "Start over" to make a new one.</p>`}
    </div>

    <div class="card add-card" id="add-card">
      <h3 style="margin-top:0">Add something while you shop</h3>
      <p class="small muted" style="margin-top:-0.2rem">Grabbed something that wasn't on the list? Add it with the shelf price. It goes in your cart and counts toward your budget.</p>
      <form id="add-form" novalidate>
        <div class="add-row">
          <div class="field">
            <label for="add-name">Item</label>
            <input id="add-name" type="text" maxlength="80" placeholder="e.g. hummus" autocomplete="off">
          </div>
          <div class="field">
            <label for="add-qty">Qty</label>
            <input id="add-qty" type="number" inputmode="decimal" min="0.1" max="999" step="any" value="1">
          </div>
          <div class="field">
            <label for="add-price">Price for all ($)</label>
            <input id="add-price" type="number" inputmode="decimal" min="0" max="999" step="0.01" placeholder="0.00">
          </div>
        </div>
        <div id="add-error" class="error hidden" role="alert"></div>
        <button type="submit" class="primary">Add to my list</button>
      </form>
    </div>

    ${
      list.mealPlan && list.mealPlan.length
        ? `<div class="card recipe-card">
        <span class="mag mag-pear" style="right:14px;top:-16px;transform:rotate(10deg)" aria-hidden="true"></span>
        <h3 style="margin-top:0">Meal ideas</h3>
        <ul class="meal-list">
          ${list.mealPlan
            .map((m) => `<li><strong>${esc(m.meal)}</strong>${m.times ? ` <span class="muted small">× ${m.times}</span>` : ""}${m.uses ? `<br><span class="muted small">Uses: ${esc(m.uses)}</span>` : ""}</li>`)
            .join("")}
        </ul>
      </div>`
        : ""
    }

    <div class="card" id="save-card">
      <h3 style="margin-top:0">Save this list</h3>
      <div class="field">
        <label for="list-name">List name</label>
        <input id="list-name" type="text" maxlength="80" value="${esc(list.name)}">
      </div>
      <div class="actions">
        ${list.id ? `<button type="button" class="primary" id="save-changes">Save changes</button><button type="button" class="secondary" id="save-new">Save as a new list</button>` : `<button type="button" class="primary" id="save-new">Save to My Profile</button>`}
        <button type="button" class="secondary" id="copy-list">Copy list</button>
      </div>
      <p id="save-msg" class="small muted hidden" role="status" style="margin:0.6rem 0 0"></p>
    </div>

    <div class="card lined" id="receipt-card">
      <h3 style="margin-top:0">Receipt check</h3>
      <p class="small muted">After shopping, enter the total from your real receipt to see how close the estimate was.</p>
      <form id="receipt-form" novalidate>
        <div class="field-row">
          <div class="field">
            <label for="receipt-total">Receipt total ($)</label>
            <input id="receipt-total" type="number" inputmode="decimal" min="0.01" max="5000" step="0.01" required>
          </div>
          <div class="field">
            <label for="receipt-store">Store</label>
            <input id="receipt-store" type="text" maxlength="40" value="${esc(list.prefs.store || "")}">
          </div>
        </div>
        <div class="field">
          <label for="receipt-note">Note <span class="muted small">(optional; please no names)</span></label>
          <input id="receipt-note" type="text" maxlength="140" placeholder="e.g. tester 2, skipped snacks">
        </div>
        <div id="receipt-error" class="error hidden" role="alert"></div>
        <button type="submit" class="primary">Check my receipt</button>
      </form>
      <div id="receipt-result" aria-live="polite"></div>
    </div>
  `;
  updateTotals();
  wasOver = B.remaining(list.prefs.budget, list.items) < 0;
  wireList();
}

// Updates totals, the progress bar and per-serving numbers without rebuilding the inputs.
function updateTotals() {
  const list = store.getCurrent();
  if (!list) return;
  const items = list.items;
  const budget = list.prefs.budget;
  const total = B.listTotal(items);
  const left = B.remaining(budget, items);
  const over = left < 0;
  const pct = B.percentUsed(budget, items);
  const per = B.listPerServing(items);
  const cart = B.cartTotal(items);
  const gotCount = items.filter((i) => i.got).length;

  const summary = $("summary");
  if (summary) {
    summary.innerHTML = `
      <div class="progress ${over ? "over" : "under"}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Budget used">
        <span style="width:${pct}%"></span>
      </div>
      ${over ? `<div class="over-banner" role="status"><span class="over-icon" aria-hidden="true">!</span><div><strong>You're ${B.money(-left)} over budget.</strong><br><span class="small">Remove something, lower a quantity, or swap in a cheaper option.</span></div></div>` : ""}
      <p class="totals">
        <strong>${B.money(total)}</strong> of ${B.money(budget)} ·
        <strong class="${over ? "over-text" : "ok-text"}">${over ? `${B.money(-left)} over budget` : `${B.money(left)} left`}</strong><br>
        <span class="muted small">${per !== null ? `About ${B.money(per)} per serving · ` : ""}${B.totalServings(items)} servings · ${gotCount}/${items.length} in cart (${B.money(cart)})</span>
      </p>`;
  }

  const bar = $("budget-bar");
  bar.classList.toggle("over", over);
  bar.innerHTML = `
    <div class="inner">
      <div class="progress ${over ? "over" : "under"}" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <div class="bar-text">${over ? `<span class="over-flag">Over budget</span> ` : ""}<strong>${B.money(total)}</strong> / ${B.money(budget)} <span class="${over ? "over-amt" : "ok-text"}">${over ? `${B.money(-left)} over` : `${B.money(left)} left`}</span> <span class="small bar-cart">· cart ${gotCount}/${items.length} (${B.money(cart)})</span></div>
    </div>`;

  // per-serving per item
  for (const item of items) {
    const row = document.querySelector(`.item[data-id="${CSS.escape(item.id)}"]`);
    const ps = row && row.querySelector('[data-show="ps"]');
    const p = B.perServing(item);
    if (ps && p !== null) ps.textContent = B.money(p);
  }
}

// ---- Over-budget alert ---------------------------------------------------------------
// Pops up when a change (a price, a quantity, or something added while shopping)
// takes the list over budget, and again for each addition while it stays over.

let wasOver = null;

function overBudgetAlert(force = false) {
  const list = store.getCurrent();
  if (!list) return;
  const left = B.remaining(list.prefs.budget, list.items);
  const over = left < 0;
  const crossed = over && wasOver === false;
  wasOver = over;
  if (!over || !(crossed || force)) return;
  const box = $("over-alert");
  box.querySelector(".msg").innerHTML = `<strong>Over budget.</strong> Your list is now ${B.money(B.listTotal(list.items))}, which is <strong>${B.money(-left)} over</strong> your ${B.money(list.prefs.budget)} budget. Remove something or swap in a cheaper option to get back under.`;
  box.classList.remove("hidden");
  if (navigator.vibrate) navigator.vibrate(120);
  clearTimeout(overBudgetAlert.t);
  overBudgetAlert.t = setTimeout(() => box.classList.add("hidden"), 9000);
}

function saveCurrent(list) {
  store.setCurrent(list);
  updateTotals();
  overBudgetAlert();
}

function wireList() {
  const shelves = $("shelves");

  shelves.addEventListener("change", (e) => {
    const input = e.target;
    const row = input.closest(".item");
    if (!row) return;
    const list = store.getCurrent();
    const idx = list.items.findIndex((i) => i.id === row.dataset.id);
    if (idx === -1) return;
    const item = list.items[idx];
    const field = input.dataset.field;

    if (field === "got") {
      item.got = input.checked;
      row.classList.toggle("got", item.got);
    } else if (field === "quantity") {
      const q = Number(input.value);
      if (!(q > 0 && q <= 999)) {
        input.value = fmtQty(item.quantity);
        return;
      }
      list.items[idx] = B.rescale(item, Math.round(q * 100) / 100);
      saveCurrent(list);
      row.outerHTML = itemRow(list.items[idx]); // refresh price, servings and per-serving
      return;
    } else if (field === "price") {
      const p = Number(input.value);
      if (!(p >= 0 && p <= 999) || input.value === "") {
        input.value = (Number(item.price) || 0).toFixed(2);
        return;
      }
      item.price = Math.round(p * 100) / 100;
      input.value = item.price.toFixed(2);
      delete item.noPrice;
      row.querySelectorAll(".est-tag, .tag-price").forEach((t) => t.remove());
    }
    saveCurrent(list);
  });

  shelves.addEventListener("click", (e) => {
    const dis = e.target.closest('[data-action="dislike"]');
    if (dis) {
      // Save to Foods I don't want (My Profile), then take it off this list.
      const list = store.getCurrent();
      const id = dis.closest(".item").dataset.id;
      const item = list.items.find((i) => i.id === id);
      if (!item) return;
      const food = dislikeName(item.name);
      const added = store.addDislike(food);
      list.items = list.items.filter((i) => i.id !== id);
      store.setCurrent(list);
      renderList();
      renderDislikeSummary();
      flash(added
        ? `Removed ${item.name}. "${food}" is saved to Foods I don't want, so future lists will skip it.`
        : `Removed ${item.name}. "${food}" was already in Foods I don't want.`);
      return;
    }
    const btn = e.target.closest('[data-action="remove"]');
    if (!btn) return;
    const list = store.getCurrent();
    const id = btn.closest(".item").dataset.id;
    const item = list.items.find((i) => i.id === id);
    list.items = list.items.filter((i) => i.id !== id);
    store.setCurrent(list);
    renderList();
    flash(`Removed ${item ? item.name : "item"}.`);
  });

  // Save
  const nameInput = $("list-name");
  const readName = () => nameInput.value.trim().slice(0, 80) || store.getCurrent().name;
  const saveNew = $("save-new");
  if (saveNew) {
    saveNew.addEventListener("click", () => {
      const list = store.getCurrent();
      const saved = store.saveList({ ...list, id: null, name: readName() });
      store.setCurrent(saved);
      renderList();
      flash(`Saved "${saved.name}" to My Profile.`);
    });
  }
  const saveChanges = $("save-changes");
  if (saveChanges) {
    saveChanges.addEventListener("click", () => {
      const list = store.getCurrent();
      const saved = store.saveList({ ...list, name: readName() });
      store.setCurrent(saved);
      renderList();
      flash(`Saved changes to "${saved.name}".`);
    });
  }

  $("add-form").addEventListener("submit", addWhileShopping);
  $("copy-list").addEventListener("click", copyList);
  $("receipt-form").addEventListener("submit", submitReceipt);
}

function addWhileShopping(e) {
  e.preventDefault();
  const name = $("add-name").value.trim().replace(/\s+/g, " ").slice(0, 80);
  const qty = Number($("add-qty").value || 1);
  const priceText = $("add-price").value.trim();
  const price = Number(priceText);
  const err = $("add-error");
  let problem = "";
  if (!name) problem = "Type what you're adding, like \"hummus\".";
  else if (!(qty > 0 && qty <= 999)) problem = "Enter a quantity, like 1 or 2.";
  else if (priceText === "" || !(price >= 0 && price <= 999)) problem = "Enter the price for all of them, like 3.49.";
  err.textContent = problem;
  err.classList.toggle("hidden", !problem);
  if (problem) return;

  const list = store.getCurrent();
  const p = Math.round(price * 100) / 100;
  list.items.push({ id: store.uid(), name, category: ADDED, quantity: Math.round(qty * 100) / 100, unit: "item", estPrice: p, price: p, servings: 0, got: true, added: true });
  store.setCurrent(list);
  renderList();
  wasOver = wasOver ?? false;
  overBudgetAlert(true);
  const left = B.remaining(list.prefs.budget, list.items);
  flash(`Added ${name} (${B.money(p)}). ${left < 0 ? `You're ${B.money(-left)} over budget.` : `${B.money(left)} left in your budget.`}`);
  document.querySelector(".tag-added") && $("add-card").scrollIntoView({ block: "nearest" });
  $("add-name").focus();
}

function flash(msg) {
  const el = $("save-msg");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(flash.t);
  flash.t = setTimeout(() => el.classList.add("hidden"), 4000);
}

// ---- Copy to clipboard ------------------------------------------------------------

function listAsText(list) {
  const lines = [list.name, ""];
  for (const [category, items] of groupByCategory(list.items)) {
    lines.push(category.toUpperCase());
    for (const i of items) lines.push(`${i.got ? "[x]" : "[ ]"} ${i.name} — ${fmtQty(i.quantity)} ${i.unit} — ${B.money(i.price)}`);
    lines.push("");
  }
  lines.push(`Total: ${B.money(B.listTotal(list.items))} of ${B.money(list.prefs.budget)} budget`);
  lines.push("Prices are AI estimates, not current store prices.");
  return lines.join("\n");
}

async function copyList() {
  const text = listAsText(store.getCurrent());
  try {
    await navigator.clipboard.writeText(text);
    flash("List copied. Paste it into Notes or a text.");
  } catch {
    // Fallback for browsers that block the clipboard API.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    ta.remove();
    flash(ok ? "List copied. Paste it into Notes or a text." : "Couldn't copy on this browser.");
  }
}

// ---- Receipt check ------------------------------------------------------------------

function submitReceipt(e) {
  e.preventDefault();
  const list = store.getCurrent();
  const actual = Number($("receipt-total").value);
  const err = $("receipt-error");
  if (!(actual > 0 && actual <= 5000)) {
    err.textContent = "Enter the receipt total in dollars, like 42.17.";
    err.classList.remove("hidden");
    return;
  }
  err.classList.add("hidden");

  const estimate = B.estimateTotal(list.items);
  const listTotal = B.listTotal(list.items);
  const { diff, pct } = B.receiptDiff(estimate, actual);
  const entry = {
    listName: list.name,
    store: $("receipt-store").value.trim().slice(0, 40),
    note: $("receipt-note").value.trim().slice(0, 140),
    people: list.prefs.people,
    meals: list.prefs.meals,
    budget: list.prefs.budget,
    itemCount: list.items.length,
    estimateTotal: estimate,
    listTotal,
    receiptTotal: Math.round(actual * 100) / 100,
    diff,
    pct,
    underBudget: actual <= list.prefs.budget,
  };
  store.addReceipt(entry);

  const more = diff > 0;
  $("receipt-result").innerHTML = `
    <div class="${entry.underBudget ? "success" : "error"}" style="margin-top:1rem">
      <strong>Receipt ${B.money(actual)}</strong> vs. AI estimate ${B.money(estimate)}:
      ${diff === 0 ? "exactly the same." : `${B.money(Math.abs(diff))} ${more ? "more" : "less"}${pct !== null ? ` (${pct > 0 ? "+" : ""}${pct}%)` : ""}.`}<br>
      ${entry.underBudget ? `Under your ${B.money(list.prefs.budget)} budget by ${B.money(list.prefs.budget - actual)}.` : `Over your ${B.money(list.prefs.budget)} budget by ${B.money(actual - list.prefs.budget)}.`}
      <br><span class="small">Saved to your receipt history in <a href="/profile.html#receipts-heading">My Profile</a>, where you can export it as CSV.</span>
    </div>`;
  $("receipt-total").value = "";
  $("receipt-note").value = "";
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
if (current && location.hash === "#list") {
  requestAnimationFrame(() => $("list-section").scrollIntoView({ block: "start" }));
}
