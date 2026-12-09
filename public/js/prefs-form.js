// Shared form fields for weekly budget, people, meals, diet, equipment and store.
// Used on both the Planner and My Profile pages so they always match.

import { DIET_OPTIONS, EQUIPMENT_OPTIONS, STORE_OPTIONS } from "./storage.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function renderPrefsFields(container, prefs, { includeStore = true } = {}) {
  container.innerHTML = `
    <div class="field-row">
      <div class="field">
        <label for="pf-budget">Weekly budget ($)</label>
        <input id="pf-budget" name="budget" type="number" inputmode="decimal" min="1" max="1000" step="1" required value="${esc(prefs.budget)}">
      </div>
      <div class="field">
        <label for="pf-people">People</label>
        <input id="pf-people" name="people" type="number" inputmode="numeric" min="1" max="10" step="1" required value="${esc(prefs.people)}">
      </div>
      <div class="field">
        <label for="pf-meals">Meals per week</label>
        <input id="pf-meals" name="meals" type="number" inputmode="numeric" min="1" max="35" step="1" required value="${esc(prefs.meals)}">
      </div>
    </div>

    <fieldset>
      <legend>Dietary needs</legend>
      <p class="note small">Always check package labels for allergens and ingredients. This tool can make mistakes.</p>
      <div class="checks">
        ${DIET_OPTIONS.map(
          (d) => `<label class="check"><input type="checkbox" name="diet" value="${d.id}" ${prefs.diet.includes(d.id) ? "checked" : ""}> ${d.label}</label>`
        ).join("")}
      </div>
      <div class="field" style="margin-top:0.75rem">
        <label for="pf-diet-other">Other dietary needs <span class="muted small">(optional)</span></label>
        <input id="pf-diet-other" name="dietOther" type="text" maxlength="120" placeholder="e.g. halal, low sodium, shellfish allergy" value="${esc(prefs.dietOther)}">
      </div>
    </fieldset>

    <fieldset>
      <legend>Kitchen equipment <span class="muted small">(check everything you can use)</span></legend>
      <div class="checks">
        ${EQUIPMENT_OPTIONS.map(
          (e) => `<label class="check"><input type="checkbox" name="equipment" value="${e.id}" ${prefs.equipment.includes(e.id) ? "checked" : ""}> ${e.label}</label>`
        ).join("")}
      </div>
      <div class="field" style="margin-top:0.75rem">
        <label for="pf-equipment-other">Other equipment <span class="muted small">(optional)</span></label>
        <input id="pf-equipment-other" name="equipmentOther" type="text" maxlength="120" placeholder="e.g. grill, waffle maker, shared dorm kitchen" value="${esc(prefs.equipmentOther)}">
      </div>
      <p class="muted small" style="margin:0.5rem 0 0">Nothing checked? The planner will stick to no-cook foods.</p>
    </fieldset>

    ${
      includeStore
        ? `<div class="field">
        <label for="pf-store">Store <span class="muted small">(optional; changes which items are suggested, not the prices)</span></label>
        <select id="pf-store" name="store">
          ${STORE_OPTIONS.map((s) => `<option value="${esc(s.id)}" ${prefs.store === s.id ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
        </select>
      </div>`
        : ""
    }
  `;
}

// Returns NaN for blank or non-numeric input so validatePrefs can flag it.
function num(value) {
  const text = String(value ?? "").trim();
  return text === "" ? NaN : Number(text);
}

export function readPrefsFields(form, fallback) {
  const fd = new FormData(form);
  return {
    budget: Math.round(num(fd.get("budget")) * 100) / 100,
    people: Math.round(num(fd.get("people"))),
    meals: Math.round(num(fd.get("meals"))),
    diet: fd.getAll("diet").map(String),
    dietOther: String(fd.get("dietOther") || "").trim().slice(0, 120),
    equipment: fd.getAll("equipment").map(String),
    equipmentOther: String(fd.get("equipmentOther") || "").trim().slice(0, 120),
    store: fd.has("store") ? String(fd.get("store") || "") : fallback.store,
  };
}

export function validatePrefs(prefs) {
  if (!(prefs.budget >= 1 && prefs.budget <= 1000)) return "Enter a weekly budget between $1 and $1,000.";
  if (!(prefs.people >= 1 && prefs.people <= 10)) return "Enter between 1 and 10 people.";
  if (!(prefs.meals >= 1 && prefs.meals <= 35)) return "Enter between 1 and 35 meals per week.";
  return "";
}

export { esc };
