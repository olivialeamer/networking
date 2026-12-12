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
      wants: (Array.isArray(body.wants) ? body.wants : []).map((d) => text(d, 60)).filter(Boolean).slice(0, 20),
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

// The exact shape we want back. Shown to the AI in the instructions so it
// works even when the model's structured-output mode isn't available.
const EXAMPLE = `{
  "items": [
    {"name": "Brown rice", "category": "Grains & bread", "quantity": 1, "unit": "bag (2 lb)", "estimated_price": 3.49, "servings": 20},
    {"name": "Black beans", "category": "Pantry", "quantity": 3, "unit": "cans (15 oz)", "estimated_price": 3.57, "servings": 10}
  ],
  "meal_plan": [
    {"meal": "Rice and bean burrito bowls", "uses": "Brown rice, Black beans", "times": 4}
  ]
}`;

export function buildMessages(p) {
  const need = p.people * p.meals;
  const system = [
    "You plan weekly grocery lists for college students in Spokane, Washington, on a tight budget.",
    "Answer with ONE JSON object and nothing else: no markdown, no comments, no text before or after it.",
    'It must have exactly two keys, "items" and "meal_plan", shaped like this example:',
    EXAMPLE,
    "",
    "Rules:",
    `- Budget: the estimated_price values must add up to between $${(p.budget * 0.8).toFixed(2)} and $${p.budget.toFixed(2)}. Use the budget well: don't leave lots of it unspent.`,
    `- Food must cover ${p.meals} meals for ${p.people} ${p.people === 1 ? "person" : "people"}: at least ${need} servings of meal-worthy food in total.`,
    "- estimated_price is the price in US dollars for the WHOLE quantity listed, at realistic 2025 Spokane grocery prices. Don't lowball. Rough guides: dozen eggs $3.50-5, gallon milk $3.50-4.50, loaf of bread $2.50-4, 2 lb rice $2.50-4, 1 lb pasta $1.50-2.50, can of beans $1-1.50, 1 lb chicken thighs $3-5, bananas $0.30 each, bag of frozen vegetables $2-3.50.",
    "- servings is how many single-person servings that item provides.",
    "- quantity is a number. unit says what to buy, e.g. \"dozen\", \"lb\", \"bag (2 lb)\", \"cans (15 oz)\".",
    `- category must be exactly one of: ${CATEGORIES.join(", ")}.`,
    "- Prefer cheap staples, store brands, ingredients that work in several meals, and food that won't go to waste.",
    "- Use 10 to 22 items. Plain grocery names, no brand names.",
    `- meal_plan: 4 to 10 simple meal ideas that use only items on the list. "uses" names the list items it needs. "times" is how many of the week's meals that idea covers; the times should add up to about ${p.meals}.`,
    ...kitchenRules(p).map((r) => `- ${r}`),
  ];
  if (p.diet.length || p.dietOther) {
    system.push(`- Dietary needs (strict): ${[...p.diet, p.dietOther].filter(Boolean).join(", ")}.`);
  }
  if (p.wants.length) {
    system.push(`- They already know they want these foods: ${p.wants.join(", ")}. Include EVERY one of them as its own item, with a realistic price, and plan the rest of the list and the meals around them. They count toward the budget.`);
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
    { role: "user", content: `Make my grocery list for this week. Budget $${p.budget.toFixed(2)}. Reply with the JSON object only.` },
  ];
}

// ---- Reading and checking the AI's answer --------------------------------------

// Finds the first complete {...} block in text, ignoring braces inside strings.
function firstJsonObject(str) {
  const start = str.indexOf("{");
  if (start === -1) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < str.length; i++) {
    const c = str[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return str.slice(start, i + 1);
  }
  return null;
}

function parseLoose(str) {
  const cleaned = str.replace(/```(?:json)?/gi, "").trim();
  const block = firstJsonObject(cleaned);
  if (!block) return null;
  for (const attempt of [block, block.replace(/,\s*([}\]])/g, "$1")]) {
    try {
      return JSON.parse(attempt);
    } catch {
      /* try the next fix */
    }
  }
  return null;
}

export function parseAiResponse(raw) {
  let data = raw && typeof raw === "object" && "response" in raw ? raw.response : raw;
  if (typeof data === "string") data = parseLoose(data);
  if (!data || typeof data !== "object") return null;
  // Some answers come wrapped one level deep, e.g. {"grocery_list": {...}}.
  if (!findArray(data, ITEM_KEYS)) {
    const inner = Object.values(data).find((v) => v && typeof v === "object" && !Array.isArray(v) && findArray(v, ITEM_KEYS));
    if (inner) data = inner;
  }
  return data;
}

const ITEM_KEYS = ["items", "grocery_list", "groceryList", "groceries", "shopping_list", "shoppingList", "list"];
const MEAL_KEYS = ["meal_plan", "mealPlan", "meals", "meal_ideas", "mealIdeas", "meal plan"];

function findArray(obj, keys) {
  for (const k of keys) if (Array.isArray(obj[k])) return obj[k];
  return null;
}

const toNum = (v) => {
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : Number(v);
  return Number.isFinite(n) ? n : NaN;
};

const CATEGORY_ALIASES = {
  produce: "Produce", fruit: "Produce", fruits: "Produce", vegetables: "Produce", veggies: "Produce",
  protein: "Protein", meat: "Protein", "meat & seafood": "Protein", seafood: "Protein",
  dairy: "Dairy & eggs", "dairy and eggs": "Dairy & eggs", eggs: "Dairy & eggs",
  grains: "Grains & bread", bread: "Grains & bread", "grains and bread": "Grains & bread", bakery: "Grains & bread",
  pantry: "Pantry", "canned goods": "Pantry", canned: "Pantry", frozen: "Frozen", snacks: "Snacks",
  drinks: "Drinks", beverages: "Drinks",
};

function toCategory(value) {
  const v = String(value || "").trim();
  if (CATEGORIES.includes(v)) return v;
  return CATEGORY_ALIASES[v.toLowerCase()] || "Other";
}

export function cleanList(data, prefs) {
  const rawItems = data && findArray(data, ITEM_KEYS);
  if (!rawItems) return null;
  const items = [];
  for (const raw of rawItems.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const name = text(raw.name ?? raw.item, 80);
    const price = toNum(raw.estimated_price ?? raw.estimatedPrice ?? raw.price ?? raw.cost);
    const quantity = toNum(raw.quantity ?? raw.qty);
    const servings = toNum(raw.servings);
    if (!name || !(price >= 0) || price > 200) continue;
    items.push({
      name,
      category: toCategory(raw.category),
      quantity: quantity > 0 && quantity < 1000 ? Math.round(quantity * 100) / 100 : 1,
      unit: text(raw.unit, 30) || "item",
      estPrice: Math.round(price * 100) / 100,
      servings: servings > 0 && servings < 1000 ? Math.round(servings * 10) / 10 : 0,
    });
  }
  if (!items.length) return null;

  const { items: kept, removed } = filterItems(items, prefs);
  if (!kept.length) return null;

  const meals = (findArray(data, MEAL_KEYS) || [])
    .slice(0, 12)
    .map((m) => (typeof m === "string" ? { meal: m } : m))
    .map((m) => ({
      meal: text(m?.meal ?? m?.name ?? m?.title, 100),
      uses: text(Array.isArray(m?.uses) ? m.uses.join(", ") : m?.uses ?? m?.ingredients, 200),
      times: Math.max(0, Math.min(35, Math.round(toNum(m?.times) || 0))),
    }))
    .filter((m) => m.meal);

  return { items: kept, removed, mealPlan: filterMeals(meals, prefs) };
}

export const estTotal = (items) => Math.round(items.reduce((sum, i) => sum + i.estPrice, 0) * 100) / 100;

// ---- Calling the AI -------------------------------------------------------------

async function ask(env, messages, { structured = true } = {}) {
  const options = { messages, max_tokens: 3000, temperature: 0.3 };
  // Structured (JSON) mode keeps the answer in the right shape. If the model
  // rejects it, the next try asks for plain JSON text instead.
  if (structured) options.response_format = { type: "json_schema", json_schema: SCHEMA };
  return env.AI.run(MODEL, options);
}

export class AiError extends Error {
  constructor(message, status = 502, trace = []) {
    super(message);
    this.status = status;
    this.trace = trace;
  }
}

// Short description of what came back, for troubleshooting (no visitor data beyond the request itself).
function describe(raw) {
  const r = raw && typeof raw === "object" && "response" in raw ? raw.response : raw;
  if (typeof r === "string") return `text(${r.length}): ${r.slice(0, 300)}`;
  if (r && typeof r === "object") return `object keys: ${Object.keys(r).join(", ")}`;
  return `type ${typeof r}`;
}

const isQuota = (msg) => /quota|neuron|429|capacity|rate limit|daily free allocation/i.test(msg);

export async function generateList(env, prefs) {
  const messages = buildMessages(prefs);
  const trace = [];
  let list = null;
  let structured = true;

  // Up to three tries if an answer can't be used. If structured mode errors,
  // the remaining tries use plain JSON text.
  for (let attempt = 0; attempt < 3 && !list; attempt++) {
    let raw;
    try {
      raw = await ask(env, messages, { structured });
    } catch (err) {
      const msg = String((err && err.message) || err);
      trace.push(`try ${attempt + 1} (${structured ? "structured" : "plain"}) error: ${msg.slice(0, 300)}`);
      if (isQuota(msg)) {
        throw new AiError("The free AI allowance for today is used up, or the AI is busy. Please try again later.", 429, trace);
      }
      structured = false;
      continue;
    }
    list = cleanList(parseAiResponse(raw), prefs);
    trace.push(`try ${attempt + 1} (${structured ? "structured" : "plain"}): ${list ? "ok" : "unusable"} | ${describe(raw)}`);
  }
  if (!list) {
    throw new AiError("The AI's answer came back in a form the planner couldn't read. Please try again.", 502, trace);
  }

  // Check the list in code. If the estimate is over budget, far under it, or
  // doesn't cover enough servings, ask once for an adjusted list.
  const total = estTotal(list.items);
  const servings = list.items.reduce((sum, i) => sum + i.servings, 0);
  const need = prefs.people * prefs.meals;
  const problems = [];
  if (total > prefs.budget * 1.05) problems.push(`the prices add up to $${total.toFixed(2)}, which is over my $${prefs.budget.toFixed(2)} budget`);
  else if (total < prefs.budget * 0.6) problems.push(`the prices add up to only $${total.toFixed(2)} of my $${prefs.budget.toFixed(2)} budget, so use more of it`);
  if (servings < need * 0.8) problems.push(`it has about ${Math.round(servings)} servings but I need at least ${need}`);
  if (!list.mealPlan.length) problems.push("the meal_plan is missing");

  if (problems.length) {
    try {
      const raw = await ask(
        env,
        [
          ...messages,
          {
            role: "assistant",
            content: JSON.stringify({
              items: list.items.map(({ estPrice, ...i }) => ({ ...i, estimated_price: estPrice })),
              meal_plan: list.mealPlan,
            }),
          },
          {
            role: "user",
            content: `Please fix this list: ${problems.join("; ")}. Keep all the rules. Send the full revised JSON object only.`,
          },
        ],
        { structured }
      );
      const revised = cleanList(parseAiResponse(raw), prefs);
      trace.push(`adjust (${problems.length} issues): ${revised ? "ok" : "unusable"} | ${describe(raw)}`);
      if (revised && isBetter(revised, list, prefs)) {
        revised.removed = [...list.removed, ...revised.removed];
        list = revised;
      }
    } catch (err) {
      trace.push(`adjust error: ${String((err && err.message) || err).slice(0, 200)}`);
      /* keep the first list; the page shows the real totals */
    }
  }
  list.trace = trace;
  return list;
}

// Scores a list in code: staying within budget matters most, then servings.
function score(list, prefs) {
  const total = estTotal(list.items);
  const servings = list.items.reduce((sum, i) => sum + i.servings, 0);
  const need = prefs.people * prefs.meals;
  const overBy = Math.max(0, total - prefs.budget);
  const unused = Math.max(0, prefs.budget * 0.8 - total);
  const short = Math.max(0, need - servings);
  return overBy * 10 + unused * 0.5 + short * 0.5 + (list.mealPlan.length ? 0 : 5);
}

function isBetter(revised, original, prefs) {
  return score(revised, prefs) < score(original, prefs);
}
