// Everything the site remembers is stored here, in this browser's localStorage.
// Nothing is sent to a server for storage. Clearing browser data, switching
// browsers or switching devices means starting fresh.

const KEY = "grocery-planner:v1";

export const DIET_OPTIONS = [
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "gluten-free", label: "Gluten-free" },
  { id: "dairy-free", label: "Dairy-free" },
  { id: "nut-free", label: "Nut-free" },
];

export const EQUIPMENT_OPTIONS = [
  { id: "microwave", label: "Microwave" },
  { id: "stovetop", label: "Stovetop" },
  { id: "oven", label: "Oven" },
  { id: "air-fryer", label: "Air fryer" },
  { id: "toaster", label: "Toaster or toaster oven" },
  { id: "rice-cooker", label: "Rice cooker" },
  { id: "slow-cooker", label: "Slow cooker or Instant Pot" },
  { id: "blender", label: "Blender" },
  { id: "kettle", label: "Electric kettle" },
  { id: "full-fridge", label: "Full-size fridge" },
  { id: "mini-fridge", label: "Mini fridge" },
  { id: "freezer", label: "Freezer" },
];

// Earlier versions stored one kitchen type; convert it to the matching checkboxes.
const LEGACY_EQUIPMENT = {
  microwave: ["microwave"],
  "microwave-fridge": ["microwave", "mini-fridge"],
  "full-kitchen": ["microwave", "stovetop", "oven", "full-fridge", "freezer"],
};

function normalizeEquipment(value) {
  if (Array.isArray(value)) {
    const valid = new Set(EQUIPMENT_OPTIONS.map((e) => e.id));
    return value.filter((v) => valid.has(v));
  }
  if (typeof value === "string" && LEGACY_EQUIPMENT[value]) return [...LEGACY_EQUIPMENT[value]];
  return [...DEFAULT_PROFILE.equipment];
}

export const STORE_OPTIONS = [
  { id: "", label: "No preference" },
  { id: "Trader Joe's", label: "Trader Joe's" },
  { id: "Safeway", label: "Safeway" },
  { id: "Fred Meyer", label: "Fred Meyer" },
  { id: "Other", label: "Other" },
];

export const DEFAULT_PROFILE = {
  name: "",
  budget: 50,
  people: 1,
  meals: 14,
  diet: [],
  dietOther: "",
  equipment: ["microwave", "mini-fridge"],
  equipmentOther: "",
  store: "",
};

function emptyState() {
  return {
    profile: { ...DEFAULT_PROFILE, diet: [], equipment: [...DEFAULT_PROFILE.equipment] },
    dislikes: [],
    lists: [], // saved grocery lists
    receipts: [], // receipt-check history
    current: null, // the list being worked on in the planner (not yet saved)
  };
}

let memoryOnly = false;

export function storageAvailable() {
  try {
    const t = "__test__";
    localStorage.setItem(t, t);
    localStorage.removeItem(t);
    return true;
  } catch {
    memoryOnly = true;
    return false;
  }
}

let cache = null;

export function load() {
  if (cache) return cache;
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    data = null;
  }
  const base = emptyState();
  if (data && typeof data === "object") {
    cache = {
      ...base,
      ...data,
      profile: { ...base.profile, ...(data.profile || {}) },
      dislikes: Array.isArray(data.dislikes) ? data.dislikes : [],
      lists: Array.isArray(data.lists) ? data.lists : [],
      receipts: Array.isArray(data.receipts) ? data.receipts : [],
    };
    cache.profile.equipment = normalizeEquipment(cache.profile.equipment);
  } else {
    cache = base;
  }
  return cache;
}

export function save() {
  if (memoryOnly) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(load()));
    return true;
  } catch {
    return false;
  }
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---- Profile -------------------------------------------------------------

export function getProfile() {
  const p = load().profile;
  return { ...p, diet: [...p.diet], equipment: [...p.equipment] };
}

export function setProfile(profile) {
  const merged = { ...DEFAULT_PROFILE, ...profile };
  merged.equipment = normalizeEquipment(merged.equipment);
  load().profile = merged;
  return save();
}

// ---- Dislikes ------------------------------------------------------------

export function getDislikes() {
  return [...load().dislikes];
}

function cleanFood(text) {
  return String(text || "").trim().replace(/\s+/g, " ").slice(0, 60);
}

export function addDislike(text) {
  const food = cleanFood(text);
  if (!food) return false;
  const list = load().dislikes;
  if (list.some((d) => d.toLowerCase() === food.toLowerCase())) return false;
  list.push(food);
  return save();
}

export function updateDislike(index, text) {
  const food = cleanFood(text);
  const list = load().dislikes;
  if (!food || index < 0 || index >= list.length) return false;
  list[index] = food;
  return save();
}

export function removeDislike(index) {
  load().dislikes.splice(index, 1);
  return save();
}

// ---- Current (unsaved) list ---------------------------------------------

export function getCurrent() {
  return load().current;
}

export function setCurrent(list) {
  load().current = list;
  return save();
}

// ---- Saved lists ---------------------------------------------------------

export function getLists() {
  return [...load().lists].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export function getList(id) {
  return load().lists.find((l) => l.id === id) || null;
}

// Saves a copy of `list`. If it already has an id that exists, it is updated.
export function saveList(list) {
  const lists = load().lists;
  const now = new Date().toISOString();
  const copy = structuredClone(list);
  copy.updatedAt = now;
  if (!copy.id || !lists.some((l) => l.id === copy.id)) {
    copy.id = uid();
    copy.createdAt = now;
    lists.push(copy);
  } else {
    lists[lists.findIndex((l) => l.id === copy.id)] = copy;
  }
  save();
  return copy;
}

export function renameList(id, name) {
  const list = getList(id);
  if (!list) return false;
  list.name = String(name || "").trim().slice(0, 80) || list.name;
  list.updatedAt = new Date().toISOString();
  return save();
}

export function duplicateList(id) {
  const list = getList(id);
  if (!list) return null;
  const copy = structuredClone(list);
  copy.id = null;
  copy.name = `${list.name} (copy)`;
  return saveList(copy);
}

export function deleteList(id) {
  const state = load();
  state.lists = state.lists.filter((l) => l.id !== id);
  return save();
}

// ---- Receipt checks ------------------------------------------------------

export function getReceipts() {
  return [...load().receipts];
}

export function addReceipt(entry) {
  load().receipts.push({ id: uid(), date: new Date().toISOString(), ...entry });
  return save();
}

export function deleteReceipt(id) {
  const state = load();
  state.receipts = state.receipts.filter((r) => r.id !== id);
  return save();
}

// ---- Clear everything ----------------------------------------------------

export function clearAll() {
  cache = emptyState();
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
