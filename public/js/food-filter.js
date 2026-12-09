// Plain-code safety checks on AI suggestions. Used by both the Worker (server)
// and the browser, so the rules are the same in both places.
//
// Dislikes: anything whose name matches a disliked food is removed, so the AI
// can never put one on the list. Vegetarian/vegan: obvious meat, fish (and, for
// vegan, dairy/egg/honey) items are removed as a backstop. These checks are
// simple word matches, which is why the site still tells people to read labels.

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "mushrooms" -> matches "mushroom", "Mushrooms", "sliced mushrooms";
// "egg" does not match "eggplant".
function wordPattern(food) {
  let stem = food.toLowerCase().trim().replace(/\s+/g, " ");
  if (stem.length > 3 && stem.endsWith("ies")) stem = stem.slice(0, -3) + "(?:y|ies)";
  else if (stem.length > 3 && stem.endsWith("oes")) stem = escapeRegex(stem.slice(0, -2)) + "(?:es)?";
  else if (stem.length > 3 && stem.endsWith("s")) stem = escapeRegex(stem.slice(0, -1)) + "(?:s|es)?";
  else stem = escapeRegex(stem) + "(?:s|es)?";
  return new RegExp(`(^|[^a-z])${stem}($|[^a-z])`, "i");
}

export function makeMatcher(words) {
  const patterns = (words || []).map((w) => String(w || "").trim()).filter(Boolean).map((w) => [w, wordPattern(w)]);
  return (text) => {
    const t = String(text || "");
    const hit = patterns.find(([, re]) => re.test(t));
    return hit ? hit[0] : null;
  };
}

const MEAT = [
  "chicken", "beef", "pork", "turkey", "ham", "bacon", "sausage", "pepperoni", "salami", "prosciutto",
  "steak", "ground meat", "lamb", "meatball", "hot dog", "jerky", "chorizo", "fish", "tuna", "salmon",
  "cod", "tilapia", "shrimp", "crab", "lobster", "anchovy", "sardine", "gelatin", "lard", "bone broth",
  "chicken broth", "beef broth",
];
const ANIMAL = [
  "milk", "cheese", "butter", "yogurt", "yoghurt", "cream", "egg", "honey", "whey", "mayonnaise", "mayo",
  "ghee", "sour cream", "cream cheese", "cottage cheese", "ice cream",
];
// Plant versions that should NOT be removed.
// Plant-based phrases are blanked out before checking, e.g. "oat milk" or "peanut butter".
const PLANT_OK = /\b((?:plant[- ]based|oat|almond|soy|coconut|rice|cashew|vegan|dairy[- ]free|non[- ]dairy|meatless|veggie) [a-z ]*?(?:milk|cheese|butter|yogurt|yoghurt|cream|mayo|mayonnaise|sausage|burger|chicken|nuggets|crumbles|meat)s?|peanut butter|almond butter|sunflower butter|apple butter|cocoa butter|cream of tartar|vegetable broth|veggie broth|beyond [a-z]+|impossible [a-z]+)\b/gi;

export function dietMatcher(diet) {
  const set = new Set(diet || []);
  if (!set.has("vegetarian") && !set.has("vegan")) return () => null;
  const meat = makeMatcher(MEAT);
  const animal = set.has("vegan") ? makeMatcher(ANIMAL) : () => null;
  return (text) => {
    const t = String(text || "").replace(PLANT_OK, " ");
    return meat(t) || animal(t);
  };
}

// Returns { items, removed: [{ name, reason }] }
export function filterItems(items, { dislikes = [], diet = [] } = {}) {
  const disliked = makeMatcher(dislikes);
  const notForDiet = dietMatcher(diet);
  const kept = [];
  const removed = [];
  for (const item of items) {
    const d = disliked(item.name);
    if (d) {
      removed.push({ name: item.name, reason: `on your "don't want" list (${d})` });
      continue;
    }
    const m = notForDiet(item.name);
    if (m) {
      removed.push({ name: item.name, reason: `doesn't fit your dietary needs (${m})` });
      continue;
    }
    kept.push(item);
  }
  return { items: kept, removed };
}

// Drops meal ideas that mention a disliked food.
export function filterMeals(meals, { dislikes = [], diet = [] } = {}) {
  const disliked = makeMatcher(dislikes);
  const notForDiet = dietMatcher(diet);
  return meals.filter((m) => {
    const text = `${m.meal} ${m.uses || ""}`;
    return !disliked(text) && !notForDiet(text);
  });
}
