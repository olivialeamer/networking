// /api/generate: asks Cloudflare Workers AI for a grocery list, then checks and
// cleans the answer with plain code before it reaches the browser.
//
// The AI only suggests items, quantities and rough prices. All totals are
// added up in plain JavaScript, never by the AI.

import { filterItems, filterMeals } from "../public/js/food-filter.js";

export const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export const CATEGORIES = [
  "Produce",
  "Protein",
  "Dairy & eggs",
  "Grains & bread",
  "Pantry",
  "Frozen",
  "Snacks",
  "Drinks",
  "Other",
];

const EQUIPMENT_LABELS = {
  microwave: "microwave",
  stovetop: "stovetop",
  oven: "oven",
  "air-fryer": "air fryer",
  toaster: "toaster or toaster oven",
  "rice-cooker": "rice cooker",
  "slow-cooker": "slow cooker or Instant Pot",
  blender: "blender",
  kettle: "electric kettle",
  "full-fridge": "full-size fridge",
  "mini-fridge": "mini fridge",
  freezer: "freezer",
};
const DIETS = ["vegetarian", "vegan", "gluten-free", "dairy-free", "nut-free"];
const STORES = ["Trader Joe's", "Safeway", "Fred Meyer", "Other", ""];

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          category: { type: "string", enum: CATEGORIES },
          quantity: { type: "number" },
          unit: { type: "string" },
          estimated_price: { type: "number" },
          servings: { type: "number" },
        },
        required: ["name", "category", "quantity", "unit", "estimated_price", "servings"],
      },
    },
    meal_plan: {
      type: "array",
      items: {
        type: "object",
        properties: {
          meal: { type: "string" },
          uses: { type: "string" },
          times: { type: "number" },
        },
        required: ["meal", "uses", "times"],
      },
    },
  },
  required: ["items", "meal_plan"],
};

// ---- Input checking ----------------------------------------------------------

const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const clampNum = (v, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

export function cleanInput(body) {
  if (!body || typeof body !== "object") return { error: "Missing form details." };
  const budget = clampNum(body.budget, 1, 1000);
  const people = clampNum(body.people, 1, 10);
  const meals = clampNum(body.meals, 1, 35);
  if (budget === null || people === null || meals === null) {
    return { error: "Budget, people and meals need to be numbers in range." };
  }
  const list = (v, allowed, maxItems) =>
    (Array.isArray(v) ? v : []).map((x) => String(x)).filter((x) => allowed.includes(x)).slice(0, maxItems);
  return {
    value: {
      budget: Math.round(budget * 100) / 100,
      people: Math.round(people),
      meals: Math.round(meals),
      diet: list(body.diet, DIETS, 5),
      dietOther: text(body.dietOther, 120),
      equipment: list(body.equipment, Object.keys(EQUIPMENT_LABELS), 12),
      equipmentOther: text(body.equipmentOther, 120),
      store: STORES.includes(body.store) ? body.store : "",
      dislikes: (Array.isArray(body.dislikes) ? body.dislikes : []).map((d) => text(d, 60)).filter(Boolean).slice(0, 50),
    },
  };
}

// ---- Prompt -------------------------------------------------------------------

function kitchenRules(p) {
  const eq = new Set(p.equipment);
  const has = (...ids) => ids.some((id) => eq.has(id));
  const rules = [];
  if (!p.equipment.length && !p.equipmentOther) {
    rules.push("They have NO kitchen equipment: only no-cook, ready-to-eat, shelf-stable foods.");
  } else {
    rules.push(`They can ONLY use: ${p.equipment.map((e) => EQUIPMENT_LABELS[e]).join(", ") || "none of the listed appliances"}${p.equipmentOther ? `; also: ${p.equipmentOther}` : ""}. Every meal must be possible with just that.`);
    if (!has("full-fridge", "mini-fridge")) rules.push("No fridge: avoid anything that must be refrigerated.");
    else if (!has("full-fridge")) rules.push("Only a mini fridge: keep refrigerated items few and small.");
    if (!has("freezer")) rules.push("No freezer: no frozen foods.");
    if (!has("stovetop", "oven", "air-fryer", "rice-cooker", "slow-cooker", "microwave", "toaster")) {
      rules.push("Nothing that heats food: only no-cook foods.");
    }
  }
  return rules;
}

export function buildMessages(p) {
  const system = [
    "You plan weekly grocery lists for college students in Spokane, Washington, on a tight budget.",
    "Reply with JSON only, matching the schema you were given.",
    "",
    "Rules:",
    `- Budget: the sum of estimated_price across all items must be at or under $${p.budget.toFixed(2)}. Aim for about 85-95% of it.`,
    `- Feed ${p.people} ${p.people === 1 ? "person" : "people"} for ${p.meals} meals this week in total. Include enough servings.`,
    "- estimated_price is a rough guess in US dollars for the WHOLE quantity listed, at typical Spokane grocery prices. These are estimates; the student will replace them with real prices.",
    "- servings is how many single-person servings that item provides.",
    "- quantity and unit describe what to buy, e.g. 1 \"dozen\", 2 \"lb\", 1 \"bag (2 lb)\", 3 \"cans\".",
    `- category must be one of: ${CATEGORIES.join(", ")}.`,
    "- Prefer cheap staples, store brands, ingredients that work in several meals, and food that won't go to waste.",
    "- Use 8 to 22 items. Use plain grocery names without brand claims.",
    "- meal_plan: 4 to 10 simple meal ideas using only items on the list. 'uses' names the list items it uses. 'times' is how many of the week's meals that idea covers; the times should add up to about the number of meals.",
    ...kitchenRules(p).map((r) => `- ${r}`),
  ];
  if (p.diet.length || p.dietOther) {
    system.push(`- Dietary needs (strict): ${[...p.diet, p.dietOther].filter(Boolean).join(", ")}.`);
  }
  if (p.dislikes.length) {
    system.push(`- NEVER include these foods, in items or meals: ${p.dislikes.join(", ")}.`);
  }
  if (p.store) {
    system.push(
      p.store === "Other"
        ? "- They shop at a regular grocery store."
        : `- They shop at ${p.store}. Suggest items that store typically carries. You do not know its current prices; estimate.`
    );
  }
  return [
    { role: "system", content: system.join("\n") },
    { role: "user", content: `Make my grocery list for this week. Budget $${p.budget.toFixed(2)}.` },
  ];
}

// ---- Reading and checking the AI's answer --------------------------------------

export function parseAiResponse(raw) {
  let data = raw && typeof raw === "object" && "response" in raw ? raw.response : raw;
  if (typeof data === "string") {
    const start = data.indexOf("{");
    const end = data.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      data = JSON.parse(data.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return data && typeof data === "object" ? data : null;
}

const toNum = (v) => {
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export function cleanList(data, prefs) {
  if (!data || !Array.isArray(data.items)) return null;
  const items = [];
  for (const raw of data.items.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const name = text(raw.name, 80);
    const price = toNum(raw.estimated_price ?? raw.price);
    const quantity = toNum(raw.quantity);
    const servings = toNum(raw.servings);
    if (!name || !(price >= 0) || price > 200) continue;
    items.push({
      name,
      category: CATEGORIES.includes(raw.category) ? raw.category : "Other",
      quantity: quantity > 0 && quantity < 1000 ? Math.round(quantity * 100) / 100 : 1,
      unit: text(raw.unit, 30) || "item",
      estPrice: Math.round(price * 100) / 100,
      servings: servings > 0 && servings < 1000 ? Math.round(servings * 10) / 10 : 0,
    });
  }
  if (!items.length) return null;

  const { items: kept, removed } = filterItems(items, prefs);
  if (!kept.length) return null;

  const meals = (Array.isArray(data.meal_plan) ? data.meal_plan : [])
    .slice(0, 12)
    .map((m) => ({
      meal: text(m?.meal, 100),
      uses: text(m?.uses, 200),
      times: Math.max(0, Math.min(35, Math.round(toNum(m?.times) || 0))),
    }))
    .filter((m) => m.meal);

  return { items: kept, removed, mealPlan: filterMeals(meals, prefs) };
}

export const estTotal = (items) => Math.round(items.reduce((sum, i) => sum + i.estPrice, 0) * 100) / 100;

// ---- Calling the AI -------------------------------------------------------------

async function ask(env, messages, { structured = true } = {}) {
  const options = { messages, max_tokens: 2500, temperature: 0.4 };
  // Structured (JSON) mode keeps the answer in the right shape. If the model
  // ever rejects it, the second try asks for plain JSON text instead.
  if (structured) options.response_format = { type: "json_schema", json_schema: SCHEMA };
  return env.AI.run(MODEL, options);
}

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export async function generateList(env, prefs) {
  const messages = buildMessages(prefs);
  let list = null;

  // Up to two tries if the AI's answer can't be used.
  for (let attempt = 0; attempt < 2 && !list; attempt++) {
    let raw;
    try {
      raw = await ask(env, messages, { structured: attempt === 0 });
    } catch (err) {
      const msg = String(err && err.message || err);
      if (/quota|limit|neuron|429|capacity/i.test(msg)) {
        throw new AiError("The free AI allowance for today is used up, or the AI is busy. Please try again later.", 429);
      }
      if (attempt === 1) throw new AiError("The AI didn't respond. Please try again.");
      continue;
    }
    list = cleanList(parseAiResponse(raw), prefs);
  }
  if (!list) throw new AiError("The AI's answer came back in a form the planner couldn't read. Please try again.");

  // If the estimate is well over budget, ask once for a trimmed list.
  // (The total is added up here in code, not by the AI.)
  const total = estTotal(list.items);
  if (total > prefs.budget * 1.1) {
    try {
      const revised = cleanList(
        parseAiResponse(
          await ask(env, [
            ...messages,
            { role: "assistant", content: JSON.stringify({ items: list.items.map(({ estPrice, ...i }) => ({ ...i, estimated_price: estPrice })), meal_plan: list.mealPlan }) },
            {
              role: "user",
              content: `Those estimated prices add up to $${total.toFixed(2)}, which is over my $${prefs.budget.toFixed(2)} budget. Send the full revised list with cheaper items or smaller quantities so the total is at or under budget.`,
            },
          ])
        ),
        prefs
      );
      if (revised && estTotal(revised.items) < total) {
        revised.removed = [...list.removed, ...revised.removed];
        list = revised;
      }
    } catch {
      /* keep the first list; the page will show it's over budget */
    }
  }
  return list;
}
