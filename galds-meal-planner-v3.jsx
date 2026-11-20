import { useState, useMemo } from "react";

// ---------- Design tokens (Claude-inspired minimal) ----------
const T = {
  bg: "#FAF9F5",
  card: "#FFFFFF",
  ink: "#29261F",
  muted: "#8A8578",
  faint: "#B8B3A6",
  border: "#E8E4DA",
  accent: "#C15F3C",
  accentSoft: "#F6E8E1",
  green: "#5E7C5A",
  serif: "ui-serif, Georgia, 'Times New Roman', serif",
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
};

// ---------- Dinner library (no fish/seafood anywhere) ----------
// qty per 2 servings, per day. batch = suits cooking once for 2-3 days.
const DINNERS = [
  { id: "traybake", name: "Chicken & root vegetable tray bake", time: 45, veg: false, batch: false, tags: ["oven", "one tray"],
    ingredients: [
      { n: "Chicken thighs", q: 500, u: "g", c: "Meat & poultry" },
      { n: "Potatoes", q: 500, u: "g", c: "Produce" },
      { n: "Carrots", q: 300, u: "g", c: "Produce" },
      { n: "Red onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Garlic", q: 3, u: "cloves", c: "Produce" },
      { n: "Olive oil", q: 3, u: "tbsp", c: "Pantry" },
      { n: "Dried thyme", q: 1, u: "tsp", c: "Pantry" },
    ],
    steps: ["Heat oven to 200°C. Chop vegetables into chunks.", "Toss everything with oil and thyme on one tray, chicken on top.", "Roast 40–45 min until golden and crisp."] },
  { id: "stroganoff", name: "Beef stroganoff with rice", time: 35, veg: false, batch: false, tags: ["comfort"],
    ingredients: [
      { n: "Beef strips", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Mushrooms", q: 250, u: "g", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Sour cream", q: 200, u: "g", c: "Dairy & eggs" },
      { n: "Rice", q: 160, u: "g", c: "Pantry" },
      { n: "Butter", q: 30, u: "g", c: "Dairy & eggs" },
      { n: "Sweet paprika", q: 1, u: "tsp", c: "Pantry" },
    ],
    steps: ["Cook rice. Brown beef hard in butter, set aside.", "Soften onion and mushrooms in the pan, add paprika.", "Return beef, stir in sour cream, simmer 5 min."] },
  { id: "tomatopasta", name: "Tomato & basil pasta", time: 25, veg: true, batch: false, tags: ["quick", "vegetarian"],
    ingredients: [
      { n: "Spaghetti", q: 200, u: "g", c: "Pantry" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Garlic", q: 3, u: "cloves", c: "Produce" },
      { n: "Fresh basil", q: 1, u: "bunch", c: "Produce" },
      { n: "Parmesan", q: 50, u: "g", c: "Dairy & eggs" },
      { n: "Olive oil", q: 3, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Boil pasta. Fry garlic gently in oil, add tomatoes, simmer 10 min.", "Toss pasta through with a splash of pasta water.", "Finish with basil and parmesan."] },
  { id: "barley", name: "Mushroom & pearl barley risotto", time: 40, veg: true, batch: false, tags: ["vegetarian", "Latvian pantry"],
    ingredients: [
      { n: "Pearl barley (grūbas)", q: 180, u: "g", c: "Pantry" },
      { n: "Mushrooms", q: 300, u: "g", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Garlic", q: 2, u: "cloves", c: "Produce" },
      { n: "Butter", q: 40, u: "g", c: "Dairy & eggs" },
      { n: "Vegetable stock cube", q: 1, u: "pcs", c: "Pantry" },
      { n: "Parmesan", q: 40, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Soften onion and garlic in butter, add barley, then stock by ladlefuls.", "Fry mushrooms separately until deep brown, fold in near the end.", "Finish with butter and parmesan."] },
  { id: "schnitzel", name: "Pork schnitzel with cucumber-dill salad", time: 30, veg: false, batch: false, tags: ["classic"],
    ingredients: [
      { n: "Pork loin cutlets", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Breadcrumbs", q: 100, u: "g", c: "Pantry" },
      { n: "Eggs", q: 1, u: "pcs", c: "Dairy & eggs" },
      { n: "Flour", q: 50, u: "g", c: "Pantry" },
      { n: "Cucumber", q: 1, u: "pcs", c: "Produce" },
      { n: "Fresh dill", q: 1, u: "bunch", c: "Produce" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
      { n: "Potatoes", q: 400, u: "g", c: "Produce" },
    ],
    steps: ["Boil potatoes. Pound cutlets thin; coat in flour, egg, crumbs.", "Shallow-fry 2–3 min per side until golden.", "Mix cucumber with dill and sour cream."] },
  { id: "lentilsoup", name: "Red lentil soup with rye bread", time: 30, veg: true, batch: true, tags: ["quick", "vegetarian"],
    ingredients: [
      { n: "Red lentils", q: 200, u: "g", c: "Pantry" },
      { n: "Carrots", q: 200, u: "g", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Garlic", q: 2, u: "cloves", c: "Produce" },
      { n: "Ground cumin", q: 1, u: "tsp", c: "Pantry" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Rye bread (rupjmaize)", q: 4, u: "slices", c: "Bakery" },
    ],
    steps: ["Soften onion, carrot, garlic; add cumin.", "Add lentils, tomatoes, 800 ml water; simmer 20 min.", "Blend roughly or leave chunky. Serve with rye bread."] },
  { id: "curry", name: "Chicken curry with rice", time: 35, veg: false, batch: true, tags: ["one pot"],
    ingredients: [
      { n: "Chicken breast", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Curry paste", q: 3, u: "tbsp", c: "Pantry" },
      { n: "Coconut milk", q: 400, u: "ml", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Bell pepper", q: 1, u: "pcs", c: "Produce" },
      { n: "Rice", q: 160, u: "g", c: "Pantry" },
    ],
    steps: ["Cook rice. Brown chicken pieces, set aside.", "Fry onion and pepper, add curry paste, then coconut milk.", "Return chicken, simmer 10 min."] },
  { id: "halloumi", name: "Halloumi & roasted vegetable couscous", time: 30, veg: true, batch: false, tags: ["vegetarian", "light"],
    ingredients: [
      { n: "Halloumi", q: 225, u: "g", c: "Dairy & eggs" },
      { n: "Courgette", q: 1, u: "pcs", c: "Produce" },
      { n: "Bell pepper", q: 1, u: "pcs", c: "Produce" },
      { n: "Cherry tomatoes", q: 250, u: "g", c: "Produce" },
      { n: "Couscous", q: 150, u: "g", c: "Pantry" },
      { n: "Lemon", q: 1, u: "pcs", c: "Produce" },
      { n: "Olive oil", q: 3, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Roast chopped vegetables at 210°C for 20 min.", "Soak couscous; fluff with lemon and oil.", "Pan-fry halloumi until golden; serve on top."] },
  { id: "meatballs", name: "Meatballs in tomato sauce with pasta", time: 40, veg: false, batch: true, tags: ["comfort"],
    ingredients: [
      { n: "Beef & pork mince", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Eggs", q: 1, u: "pcs", c: "Dairy & eggs" },
      { n: "Breadcrumbs", q: 50, u: "g", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Pasta", q: 200, u: "g", c: "Pantry" },
      { n: "Parmesan", q: 40, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Mix mince with egg, crumbs, grated onion; roll into balls.", "Brown, add tomatoes, simmer 15 min.", "Boil pasta, combine, top with parmesan."] },
  { id: "pankukas", name: "Potato pancakes with sour cream", time: 30, veg: true, batch: false, tags: ["vegetarian", "Latvian classic"],
    ingredients: [
      { n: "Potatoes", q: 700, u: "g", c: "Produce" },
      { n: "Eggs", q: 1, u: "pcs", c: "Dairy & eggs" },
      { n: "Flour", q: 50, u: "g", c: "Pantry" },
      { n: "Onion", q: 0.5, u: "pcs", c: "Produce" },
      { n: "Sour cream", q: 150, u: "g", c: "Dairy & eggs" },
      { n: "Fresh dill", q: 1, u: "bunch", c: "Produce" },
    ],
    steps: ["Grate potatoes and onion, squeeze dry, mix with egg and flour.", "Fry spoonfuls until crisp on both sides.", "Serve with sour cream and dill."] },
  { id: "caesar", name: "Warm chicken caesar salad", time: 20, veg: false, batch: false, tags: ["quick", "light"],
    ingredients: [
      { n: "Chicken breast", q: 300, u: "g", c: "Meat & poultry" },
      { n: "Romaine lettuce", q: 1, u: "pcs", c: "Produce" },
      { n: "White bread (for croutons)", q: 2, u: "slices", c: "Bakery" },
      { n: "Parmesan", q: 40, u: "g", c: "Dairy & eggs" },
      { n: "Caesar dressing", q: 4, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Pan-fry seasoned chicken, rest, slice.", "Toast cubed bread for croutons.", "Toss lettuce with dressing, top with everything."] },
  { id: "griki", name: "Buckwheat with mushrooms & fried egg", time: 25, veg: true, batch: false, tags: ["quick", "vegetarian", "Latvian classic"],
    ingredients: [
      { n: "Buckwheat (griķi)", q: 180, u: "g", c: "Pantry" },
      { n: "Mushrooms", q: 250, u: "g", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Eggs", q: 2, u: "pcs", c: "Dairy & eggs" },
      { n: "Butter", q: 30, u: "g", c: "Dairy & eggs" },
      { n: "Fresh dill", q: 1, u: "bunch", c: "Produce" },
    ],
    steps: ["Simmer buckwheat until tender.", "Fry onion and mushrooms in butter; fold in.", "Top with a fried egg and dill."] },
  { id: "chili", name: "Chili con carne with rice", time: 45, veg: false, batch: true, tags: ["batch-friendly"],
    ingredients: [
      { n: "Beef mince", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Kidney beans", q: 400, u: "g", c: "Pantry" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Garlic", q: 2, u: "cloves", c: "Produce" },
      { n: "Chili powder", q: 2, u: "tsp", c: "Pantry" },
      { n: "Rice", q: 160, u: "g", c: "Pantry" },
    ],
    steps: ["Brown mince with onion and garlic; add chili powder.", "Add tomatoes and beans, simmer 25 min.", "Serve over rice. Better the next day."] },
  { id: "gnocchi", name: "Creamy spinach gnocchi", time: 20, veg: true, batch: false, tags: ["quick", "vegetarian"],
    ingredients: [
      { n: "Gnocchi", q: 500, u: "g", c: "Pantry" },
      { n: "Fresh spinach", q: 200, u: "g", c: "Produce" },
      { n: "Cooking cream", q: 200, u: "ml", c: "Dairy & eggs" },
      { n: "Garlic", q: 2, u: "cloves", c: "Produce" },
      { n: "Parmesan", q: 40, u: "g", c: "Dairy & eggs" },
      { n: "Nutmeg", q: 0.25, u: "tsp", c: "Pantry" },
    ],
    steps: ["Boil gnocchi until they float.", "Warm cream with garlic, wilt in spinach, season.", "Toss through, finish with parmesan."] },
  // ---- new dinners ----
  { id: "bolognese", name: "Beef bolognese with tagliatelle", time: 50, veg: false, batch: true, tags: ["batch-friendly", "comfort"],
    ingredients: [
      { n: "Beef mince", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Carrots", q: 150, u: "g", c: "Produce" },
      { n: "Celery", q: 1, u: "stalks", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Tomato paste", q: 2, u: "tbsp", c: "Pantry" },
      { n: "Tagliatelle", q: 200, u: "g", c: "Pantry" },
      { n: "Parmesan", q: 40, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Soften finely chopped onion, carrot, celery.", "Brown mince, add paste and tomatoes, simmer 30+ min.", "Boil pasta fresh each night; sauce keeps 3 days."] },
  { id: "goulash", name: "Beef & potato goulash", time: 60, veg: false, batch: true, tags: ["batch-friendly", "one pot"],
    ingredients: [
      { n: "Beef stewing chunks", q: 500, u: "g", c: "Meat & poultry" },
      { n: "Potatoes", q: 500, u: "g", c: "Produce" },
      { n: "Onion", q: 2, u: "pcs", c: "Produce" },
      { n: "Bell pepper", q: 1, u: "pcs", c: "Produce" },
      { n: "Sweet paprika", q: 2, u: "tbsp", c: "Pantry" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Brown beef, then soften onions generously; add paprika off the heat.", "Add tomatoes and water to cover; simmer 40 min.", "Add potatoes for the last 20 min. Serve with sour cream."] },
  { id: "chickensoup", name: "Chicken noodle soup", time: 45, veg: false, batch: true, tags: ["batch-friendly", "light"],
    ingredients: [
      { n: "Chicken thighs", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Carrots", q: 200, u: "g", c: "Produce" },
      { n: "Celery", q: 2, u: "stalks", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Soup noodles", q: 120, u: "g", c: "Pantry" },
      { n: "Fresh dill", q: 1, u: "bunch", c: "Produce" },
      { n: "Rye bread (rupjmaize)", q: 4, u: "slices", c: "Bakery" },
    ],
    steps: ["Simmer chicken with vegetables in 1.5 l water, 30 min.", "Shred chicken back in; season well.", "Cook noodles in the soup just before serving; finish with dill."] },
  { id: "stuffedpeppers", name: "Stuffed peppers with mince & rice", time: 55, veg: false, batch: true, tags: ["batch-friendly", "oven"],
    ingredients: [
      { n: "Bell pepper", q: 4, u: "pcs", c: "Produce" },
      { n: "Beef & pork mince", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Rice", q: 100, u: "g", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Mix mince with par-cooked rice and onion; stuff halved peppers.", "Nestle in a dish with tomatoes, cover with foil.", "Bake 45 min at 190°C. Serve with sour cream."] },
  { id: "fajita", name: "Chicken fajita bowls", time: 30, veg: false, batch: false, tags: ["quick"],
    ingredients: [
      { n: "Chicken breast", q: 400, u: "g", c: "Meat & poultry" },
      { n: "Bell pepper", q: 2, u: "pcs", c: "Produce" },
      { n: "Red onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Fajita seasoning", q: 1, u: "sachet", c: "Pantry" },
      { n: "Rice", q: 160, u: "g", c: "Pantry" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
      { n: "Lime", q: 1, u: "pcs", c: "Produce" },
    ],
    steps: ["Cook rice. Sear seasoned chicken strips hard.", "Char peppers and onion in the same pan.", "Build bowls with sour cream and lime."] },
  { id: "stirfry", name: "Pork & vegetable noodle stir-fry", time: 25, veg: false, batch: false, tags: ["quick"],
    ingredients: [
      { n: "Pork loin strips", q: 350, u: "g", c: "Meat & poultry" },
      { n: "Egg noodles", q: 200, u: "g", c: "Pantry" },
      { n: "Broccoli", q: 300, u: "g", c: "Produce" },
      { n: "Carrots", q: 150, u: "g", c: "Produce" },
      { n: "Soy sauce", q: 4, u: "tbsp", c: "Pantry" },
      { n: "Garlic", q: 3, u: "cloves", c: "Produce" },
      { n: "Fresh ginger", q: 20, u: "g", c: "Produce" },
    ],
    steps: ["Boil noodles. Sear pork strips hot and fast.", "Stir-fry vegetables with garlic and ginger.", "Toss everything with soy and a splash of noodle water."] },
  { id: "carbonara", name: "Pasta carbonara", time: 20, veg: false, batch: false, tags: ["quick", "comfort"],
    ingredients: [
      { n: "Spaghetti", q: 200, u: "g", c: "Pantry" },
      { n: "Smoked bacon (cubed)", q: 150, u: "g", c: "Meat & poultry" },
      { n: "Eggs", q: 3, u: "pcs", c: "Dairy & eggs" },
      { n: "Parmesan", q: 60, u: "g", c: "Dairy & eggs" },
      { n: "Black pepper", q: 1, u: "tsp", c: "Pantry" },
    ],
    steps: ["Boil pasta; crisp bacon meanwhile.", "Whisk eggs with parmesan and lots of pepper.", "Off the heat, toss pasta with bacon and egg mix until silky."] },
  { id: "kupati", name: "Sausages with braised cabbage & potatoes", time: 40, veg: false, batch: false, tags: ["Latvian classic", "comfort"],
    ingredients: [
      { n: "Fresh sausages (kupati)", q: 400, u: "g", c: "Meat & poultry" },
      { n: "White cabbage", q: 500, u: "g", c: "Produce" },
      { n: "Potatoes", q: 500, u: "g", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Caraway seeds", q: 1, u: "tsp", c: "Pantry" },
      { n: "Mustard", q: 2, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Boil potatoes. Brown sausages, set aside.", "Braise shredded cabbage with onion and caraway 15 min.", "Return sausages to finish. Serve with mustard."] },
  { id: "lazycabbage", name: "Lazy cabbage rolls stew", time: 50, veg: false, batch: true, tags: ["batch-friendly", "Latvian classic"],
    ingredients: [
      { n: "Beef & pork mince", q: 400, u: "g", c: "Meat & poultry" },
      { n: "White cabbage", q: 500, u: "g", c: "Produce" },
      { n: "Rice", q: 100, u: "g", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Sour cream", q: 150, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Brown mince with onion; add shredded cabbage until it slumps.", "Stir in rice and tomatoes plus a cup of water.", "Simmer covered 25 min. Serve with sour cream."] },
  { id: "chickpeacurry", name: "Chickpea & spinach curry", time: 30, veg: true, batch: true, tags: ["quick", "vegetarian", "batch-friendly"],
    ingredients: [
      { n: "Canned chickpeas", q: 400, u: "g", c: "Pantry" },
      { n: "Fresh spinach", q: 150, u: "g", c: "Produce" },
      { n: "Coconut milk", q: 400, u: "ml", c: "Pantry" },
      { n: "Curry paste", q: 3, u: "tbsp", c: "Pantry" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Rice", q: 160, u: "g", c: "Pantry" },
    ],
    steps: ["Fry onion, add curry paste for 1 min.", "Add chickpeas and coconut milk; simmer 15 min.", "Wilt in spinach. Serve over rice."] },
  { id: "quesadilla", name: "Chicken & cheese quesadillas with salad", time: 25, veg: false, batch: false, tags: ["quick"],
    ingredients: [
      { n: "Tortilla wraps", q: 4, u: "pcs", c: "Bakery" },
      { n: "Chicken breast", q: 300, u: "g", c: "Meat & poultry" },
      { n: "Grated cheese", q: 150, u: "g", c: "Dairy & eggs" },
      { n: "Bell pepper", q: 1, u: "pcs", c: "Produce" },
      { n: "Cherry tomatoes", q: 250, u: "g", c: "Produce" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
    ],
    steps: ["Cook and shred seasoned chicken with pepper strips.", "Fill tortillas with chicken and cheese; toast until crisp.", "Serve with tomato salad and sour cream."] },
  { id: "frittata", name: "Potato & vegetable frittata", time: 30, veg: true, batch: false, tags: ["vegetarian", "light"],
    ingredients: [
      { n: "Eggs", q: 6, u: "pcs", c: "Dairy & eggs" },
      { n: "Potatoes", q: 400, u: "g", c: "Produce" },
      { n: "Courgette", q: 1, u: "pcs", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Grated cheese", q: 80, u: "g", c: "Dairy & eggs" },
      { n: "Fresh dill", q: 1, u: "bunch", c: "Produce" },
    ],
    steps: ["Fry sliced boiled potatoes with onion and courgette.", "Pour over beaten eggs with cheese and dill.", "Cook low, finish under the grill until set."] },
];

// ---------- Breakfast library (protein-forward) ----------
// qty per 2 servings, per day
const BREAKFASTS = [
  { id: "skyr", name: "Skyr bowl with berries & seeds", time: 5, protein: "~22 g",
    ingredients: [
      { n: "Skyr (plain)", q: 400, u: "g", c: "Dairy & eggs" },
      { n: "Frozen berries", q: 150, u: "g", c: "Frozen" },
      { n: "Granola", q: 60, u: "g", c: "Pantry" },
      { n: "Pumpkin seeds", q: 20, u: "g", c: "Pantry" },
      { n: "Honey", q: 1, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Bowl of skyr, berries on top, granola and seeds for crunch, thread of honey."] },
  { id: "biezpiens_pancakes", name: "Cottage cheese pancakes (biezpiena plācenīši)", time: 20, protein: "~28 g",
    ingredients: [
      { n: "Cottage cheese (biezpiens)", q: 400, u: "g", c: "Dairy & eggs" },
      { n: "Eggs", q: 2, u: "pcs", c: "Dairy & eggs" },
      { n: "Flour", q: 60, u: "g", c: "Pantry" },
      { n: "Sour cream", q: 100, u: "g", c: "Dairy & eggs" },
      { n: "Berry jam", q: 2, u: "tbsp", c: "Pantry" },
    ],
    steps: ["Mix biezpiens, eggs and flour into a thick batter.", "Fry small pancakes 2–3 min per side.", "Serve with sour cream and a little jam."] },
  { id: "omelette", name: "Vegetable omelette with rye toast", time: 15, protein: "~25 g",
    ingredients: [
      { n: "Eggs", q: 5, u: "pcs", c: "Dairy & eggs" },
      { n: "Cherry tomatoes", q: 150, u: "g", c: "Produce" },
      { n: "Fresh spinach", q: 80, u: "g", c: "Produce" },
      { n: "Grated cheese", q: 60, u: "g", c: "Dairy & eggs" },
      { n: "Rye bread (rupjmaize)", q: 4, u: "slices", c: "Bakery" },
    ],
    steps: ["Wilt spinach and halved tomatoes in the pan.", "Pour over beaten eggs, scatter cheese, fold when just set.", "Serve on buttered rye toast."] },
  { id: "overnightoats", name: "Overnight oats with skyr & chia", time: 5, protein: "~20 g",
    ingredients: [
      { n: "Oats", q: 100, u: "g", c: "Pantry" },
      { n: "Skyr (plain)", q: 200, u: "g", c: "Dairy & eggs" },
      { n: "Milk", q: 200, u: "ml", c: "Dairy & eggs" },
      { n: "Chia seeds", q: 2, u: "tbsp", c: "Pantry" },
      { n: "Banana", q: 1, u: "pcs", c: "Produce" },
    ],
    steps: ["Stir everything except banana in two jars the night before.", "Top with sliced banana in the morning. Keeps 2 days."] },
  { id: "shakshuka", name: "Shakshuka with feta", time: 20, protein: "~21 g",
    ingredients: [
      { n: "Eggs", q: 4, u: "pcs", c: "Dairy & eggs" },
      { n: "Canned tomatoes", q: 400, u: "g", c: "Pantry" },
      { n: "Bell pepper", q: 1, u: "pcs", c: "Produce" },
      { n: "Onion", q: 1, u: "pcs", c: "Produce" },
      { n: "Feta", q: 100, u: "g", c: "Dairy & eggs" },
      { n: "White bread", q: 2, u: "slices", c: "Bakery" },
    ],
    steps: ["Soften onion and pepper, add tomatoes, simmer 8 min.", "Crack eggs into wells, cover until whites set.", "Crumble feta over; mop up with bread."] },
  { id: "proteinporridge", name: "Peanut butter protein porridge", time: 10, protein: "~24 g",
    ingredients: [
      { n: "Oats", q: 100, u: "g", c: "Pantry" },
      { n: "Milk", q: 400, u: "ml", c: "Dairy & eggs" },
      { n: "Peanut butter", q: 2, u: "tbsp", c: "Pantry" },
      { n: "Protein powder (optional)", q: 30, u: "g", c: "Pantry" },
      { n: "Banana", q: 1, u: "pcs", c: "Produce" },
    ],
    steps: ["Simmer oats in milk 5 min.", "Stir in peanut butter (and protein powder off the heat).", "Top with sliced banana."] },
  { id: "biezpiens_savory", name: "Biezpiens with radish, cucumber & dill", time: 5, protein: "~26 g",
    ingredients: [
      { n: "Cottage cheese (biezpiens)", q: 400, u: "g", c: "Dairy & eggs" },
      { n: "Radishes", q: 1, u: "bunch", c: "Produce" },
      { n: "Cucumber", q: 0.5, u: "pcs", c: "Produce" },
      { n: "Fresh dill", q: 0.5, u: "bunch", c: "Produce" },
      { n: "Rye bread (rupjmaize)", q: 4, u: "slices", c: "Bakery" },
    ],
    steps: ["Fold chopped radish, cucumber and dill through biezpiens; season.", "Pile onto buttered rye bread."] },
  { id: "eggwrap", name: "Egg & cheese breakfast wraps", time: 12, protein: "~23 g",
    ingredients: [
      { n: "Tortilla wraps", q: 2, u: "pcs", c: "Bakery" },
      { n: "Eggs", q: 4, u: "pcs", c: "Dairy & eggs" },
      { n: "Grated cheese", q: 60, u: "g", c: "Dairy & eggs" },
      { n: "Fresh spinach", q: 60, u: "g", c: "Produce" },
      { n: "Cherry tomatoes", q: 100, u: "g", c: "Produce" },
    ],
    steps: ["Soft-scramble the eggs with spinach.", "Fill warm tortillas with eggs, cheese, tomatoes; roll and toast seam-down."] },
  { id: "greekyogurt", name: "Greek yogurt with nuts & honey", time: 3, protein: "~19 g",
    ingredients: [
      { n: "Greek yogurt", q: 400, u: "g", c: "Dairy & eggs" },
      { n: "Mixed nuts", q: 50, u: "g", c: "Pantry" },
      { n: "Honey", q: 1, u: "tbsp", c: "Pantry" },
      { n: "Apple", q: 1, u: "pcs", c: "Produce" },
    ],
    steps: ["Yogurt in bowls, chopped apple and nuts on top, honey to finish."] },
  { id: "boiledeggs", name: "Soft eggs, avocado & rye", time: 10, protein: "~20 g",
    ingredients: [
      { n: "Eggs", q: 4, u: "pcs", c: "Dairy & eggs" },
      { n: "Avocado", q: 1, u: "pcs", c: "Produce" },
      { n: "Rye bread (rupjmaize)", q: 4, u: "slices", c: "Bakery" },
      { n: "Cherry tomatoes", q: 100, u: "g", c: "Produce" },
    ],
    steps: ["Boil eggs 6½ minutes; toast the rye.", "Smash avocado on toast, halve eggs on top, season well."] },
];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CAT_ORDER = ["Produce", "Meat & poultry", "Dairy & eggs", "Bakery", "Frozen", "Pantry"];

const fmtQty = (q) => String(Math.round(q * 10) / 10);
const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

export default function App() {
  const [cfg, setCfg] = useState(() => {
    const o = {};
    DAYS.forEach((d) => {
      o[d] = { dinner: ["Mon", "Tue", "Wed", "Thu"].includes(d), breakfast: false, people: 2 };
    });
    return o;
  });
  const [vegOnly, setVegOnly] = useState(false);
  const [quickOnly, setQuickOnly] = useState(false);
  const [mealPrep, setMealPrep] = useState(false);
  const [prepSize, setPrepSize] = useState(2);
  const [plan, setPlan] = useState(null); // { blocks: [{days:[], id}], breakfasts: [{id, days:[]}] }
  const [expanded, setExpanded] = useState(null);
  const [checked, setChecked] = useState({});
  const [copied, setCopied] = useState(false);
  const [exported, setExported] = useState(null);

  const setDay = (d, patch) => setCfg((c) => ({ ...c, [d]: { ...c[d], ...patch } }));

  const dinnerDays = DAYS.filter((d) => cfg[d].dinner);
  const breakfastDays = DAYS.filter((d) => cfg[d].breakfast);
  const anySelected = dinnerDays.length > 0 || breakfastDays.length > 0;

  const dinnerPool = useMemo(
    () => DINNERS.filter((r) => (!vegOnly || r.veg) && (!quickOnly || r.time <= 30)),
    [vegOnly, quickOnly]
  );

  // people-portions helpers (recipes are written per 2 servings)
  const blockMult = (days) => days.reduce((s, d) => s + cfg[d].people, 0) / 2;
  const blockPortions = (days) => days.reduce((s, d) => s + cfg[d].people, 0);

  const buildBlocks = () => {
    if (!mealPrep) return dinnerDays.map((d) => [d]);
    const blocks = [];
    let i = 0;
    while (i < dinnerDays.length) {
      const block = [dinnerDays[i]];
      while (
        block.length < prepSize &&
        i + block.length < dinnerDays.length &&
        DAYS.indexOf(dinnerDays[i + block.length]) === DAYS.indexOf(block[block.length - 1]) + 1
      ) {
        block.push(dinnerDays[i + block.length]);
      }
      blocks.push(block);
      i += block.length;
    }
    return blocks;
  };

  const pickForBlocks = (dayBlocks) => {
    const batchPool = dinnerPool.filter((r) => r.batch);
    const anyBatch = DINNERS.filter((r) => r.batch && (!vegOnly || r.veg));
    let single = shuffle(dinnerPool);
    let batch = shuffle(batchPool.length ? batchPool : anyBatch);
    const used = new Set();
    const takeFrom = (list) => {
      const fresh = list.find((r) => !used.has(r.id));
      const pick = fresh || list[Math.floor(Math.random() * list.length)];
      used.add(pick.id);
      return pick.id;
    };
    return dayBlocks.map((days) => ({
      days,
      id: days.length > 1 ? takeFrom(batch) : takeFrom(single),
    }));
  };

  const pickBreakfasts = () => {
    if (!breakfastDays.length) return [];
    const count = breakfastDays.length <= 2 ? 1 : breakfastDays.length <= 4 ? 2 : 3;
    const chosen = shuffle(BREAKFASTS).slice(0, count);
    const assigned = chosen.map(() => []);
    breakfastDays.forEach((d, i) => assigned[i % count].push(d));
    return chosen.map((b, i) => ({ id: b.id, days: assigned[i] }));
  };

  const generate = () => {
    setPlan({ blocks: pickForBlocks(buildBlocks()), breakfasts: pickBreakfasts() });
    setChecked({});
    setExpanded(null);
    setCopied(false);
  };

  const swapBlock = (idx) => {
    const block = plan.blocks[idx];
    const needsBatch = block.days.length > 1;
    const usedIds = plan.blocks.map((b) => b.id);
    let pool = dinnerPool.filter((r) => (needsBatch ? r.batch : true) && r.id !== block.id);
    if (needsBatch && !pool.length) pool = DINNERS.filter((r) => r.batch && r.id !== block.id);
    const unused = pool.filter((r) => !usedIds.includes(r.id));
    const list = unused.length ? unused : pool;
    if (!list.length) return;
    const pick = list[Math.floor(Math.random() * list.length)];
    setPlan({ ...plan, blocks: plan.blocks.map((b, i) => (i === idx ? { ...b, id: pick.id } : b)) });
    setChecked({});
    setCopied(false);
  };

  const swapBreakfast = (idx) => {
    const usedIds = plan.breakfasts.map((b) => b.id);
    const options = BREAKFASTS.filter((b) => !usedIds.includes(b.id));
    if (!options.length) return;
    const pick = options[Math.floor(Math.random() * options.length)];
    setPlan({ ...plan, breakfasts: plan.breakfasts.map((b, i) => (i === idx ? { ...b, id: pick.id } : b)) });
    setChecked({});
    setCopied(false);
  };

  const shoppingList = useMemo(() => {
    if (!plan) return null;
    const agg = {};
    const add = (ing, mult) => {
      const key = `${ing.n}__${ing.u}`;
      if (!agg[key]) agg[key] = { ...ing, q: 0 };
      agg[key].q += ing.q * mult;
    };
    plan.blocks.forEach((b) => {
      const r = DINNERS.find((x) => x.id === b.id);
      r.ingredients.forEach((ing) => add(ing, blockMult(b.days)));
    });
    plan.breakfasts.forEach((b) => {
      const r = BREAKFASTS.find((x) => x.id === b.id);
      r.ingredients.forEach((ing) => add(ing, blockMult(b.days)));
    });
    const grouped = {};
    Object.values(agg).forEach((ing) => {
      if (!grouped[ing.c]) grouped[ing.c] = [];
      grouped[ing.c].push(ing);
    });
    Object.values(grouped).forEach((arr) => arr.sort((a, b) => a.n.localeCompare(b.n)));
    return grouped;
  }, [plan, cfg]);

  const totalDinnerPortions = plan ? plan.blocks.reduce((s, b) => s + blockPortions(b.days), 0) : 0;
  const totalBfPortions = plan ? plan.breakfasts.reduce((s, b) => s + blockPortions(b.days), 0) : 0;

  const buildListText = () => {
    const lines = [
      `Rimi list — ${plan.blocks.reduce((s, b) => s + b.days.length, 0)} dinner days (${plan.blocks.length} cooking sessions, ${totalDinnerPortions} portions)` +
        (plan.breakfasts.length ? `, ${plan.breakfasts.reduce((s, b) => s + b.days.length, 0)} breakfast days (${totalBfPortions} portions)` : ""),
      "Portions vary by day — quantities already account for it.",
      "",
    ];
    CAT_ORDER.filter((c) => shoppingList[c]).forEach((c) => {
      lines.push(c.toUpperCase());
      shoppingList[c].forEach((i) => lines.push(`• ${i.n} — ${fmtQty(i.q)} ${i.u}`));
      lines.push("");
    });
    lines.push("Staples like salt, pepper and oil are assumed at home.");
    return lines.join("\n");
  };

  const exportList = () => {
    if (!shoppingList) return;
    const blob = new Blob([buildListText()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rimi-list.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExported("list");
    setTimeout(() => setExported(null), 2000);
  };

  const copyList = async () => {
    if (!shoppingList) return;
    const text = buildListText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const exportRecipe = async (r, mult, label, key) => {
    const lines = [r.name, `${r.time} min · ${label}`, "", "INGREDIENTS"];
    r.ingredients.forEach((i) => lines.push(`• ${i.n} — ${fmtQty(i.q * mult)} ${i.u}`));
    lines.push("", "METHOD");
    r.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    const text = lines.join("\n");
    try {
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${r.id}-recipe.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExported(key);
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setExported(key);
      } catch {}
    }
    setTimeout(() => setExported(null), 2000);
  };

  // ---------- styles ----------
  const chip = (active) => ({
    padding: "8px 14px", borderRadius: 999,
    border: `1px solid ${active ? T.accent : T.border}`,
    background: active ? T.accentSoft : T.card,
    color: active ? T.accent : T.muted,
    fontFamily: T.sans, fontSize: 13, fontWeight: 500, cursor: "pointer",
    transition: "all .15s ease",
  });
  const miniChip = (active) => ({
    padding: "5px 11px", borderRadius: 999,
    border: `1px solid ${active ? T.accent : T.border}`,
    background: active ? T.accentSoft : "transparent",
    color: active ? T.accent : T.faint,
    fontFamily: T.sans, fontSize: 12, fontWeight: 500, cursor: "pointer",
    transition: "all .15s ease",
  });
  const ghostBtn = {
    padding: "6px 12px", borderRadius: 8, border: `1px solid ${T.border}`,
    background: "transparent", color: T.muted, fontFamily: T.sans, fontSize: 12.5, cursor: "pointer",
  };
  const stepBtn = {
    width: 24, height: 24, borderRadius: 6, border: `1px solid ${T.border}`,
    background: "transparent", color: T.muted, fontSize: 13, cursor: "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
  };
  const eyebrow = {
    fontSize: 11.5, letterSpacing: "0.08em", textTransform: "uppercase",
    color: T.faint, fontWeight: 600,
  };

  return (
    <div style={{ minHeight: "100vh", background: T.bg, color: T.ink, fontFamily: T.sans }}>
      <div style={{ maxWidth: 680, margin: "0 auto", padding: "40px 20px 80px" }}>

        <header style={{ marginBottom: 36 }}>
          <h1 style={{ fontFamily: T.serif, fontSize: 34, fontWeight: 500, margin: 0, letterSpacing: "-0.01em" }}>Galds</h1>
          <p style={{ color: T.muted, fontSize: 14.5, margin: "6px 0 0", lineHeight: 1.5 }}>
            Set each day to match your schedules. Get meals and one Rimi list.
          </p>
        </header>

        {/* Per-day controls */}
        <section style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "22px 22px 24px", marginBottom: 16 }}>
          <div style={{ ...eyebrow, marginBottom: 14 }}>This week</div>

          <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 18 }}>
            {DAYS.map((d) => {
              const c = cfg[d];
              const active = c.dinner || c.breakfast;
              return (
                <div key={d} style={{
                  display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                  padding: "9px 12px", borderRadius: 10,
                  background: active ? T.bg : "transparent",
                }}>
                  <span style={{
                    width: 38, fontSize: 13.5, fontWeight: 600,
                    color: active ? T.ink : T.faint,
                  }}>{d}</span>
                  <button style={miniChip(c.dinner)} onClick={() => setDay(d, { dinner: !c.dinner })}>Dinner</button>
                  <button style={miniChip(c.breakfast)} onClick={() => setDay(d, { breakfast: !c.breakfast })}>Breakfast</button>
                  <div style={{
                    display: "flex", alignItems: "center", gap: 6, marginLeft: "auto",
                    opacity: active ? 1 : 0.35,
                  }}>
                    <button style={stepBtn} disabled={!active} onClick={() => setDay(d, { people: Math.max(1, c.people - 1) })}>−</button>
                    <span style={{ fontSize: 13, fontWeight: 600, minWidth: 14, textAlign: "center" }}>{c.people}</span>
                    <button style={stepBtn} disabled={!active} onClick={() => setDay(d, { people: Math.min(8, c.people + 1) })}>+</button>
                    <span style={{ fontSize: 11.5, color: T.faint, marginLeft: 2 }}>ppl</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 20 }}>
            <button onClick={() => setVegOnly((v) => !v)} style={chip(vegOnly)}>Vegetarian</button>
            <button onClick={() => setQuickOnly((v) => !v)} style={chip(quickOnly)}>Under 30 min</button>
            <button onClick={() => setMealPrep((v) => !v)} style={chip(mealPrep)}>Meal prep</button>
            {mealPrep && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 13, color: T.muted }}>cook once for</span>
                {[2, 3].map((n) => (
                  <button key={n} onClick={() => setPrepSize(n)} style={{ ...chip(prepSize === n), padding: "6px 12px" }}>
                    {n} days
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={generate}
            disabled={!anySelected}
            style={{
              width: "100%", padding: "12px 0", borderRadius: 10, border: "none",
              background: anySelected ? T.accent : T.border,
              color: anySelected ? "#fff" : T.faint,
              fontFamily: T.sans, fontSize: 14.5, fontWeight: 600,
              cursor: anySelected ? "pointer" : "default",
            }}
          >
            {plan ? "Plan again" : "Plan the week"}
          </button>
        </section>

        {/* Dinner blocks */}
        {plan && plan.blocks.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            {plan.blocks.map((block, idx) => {
              const r = DINNERS.find((x) => x.id === block.id);
              const open = expanded === `d${idx}`;
              const multi = block.days.length > 1;
              const dayLabel = multi ? `${block.days[0]} – ${block.days[block.days.length - 1]}` : block.days[0];
              const portions = blockPortions(block.days);
              const mult = blockMult(block.days);
              const perDay = block.days.map((d) => `${d} ×${cfg[d].people}`).join(" · ");
              return (
                <div key={idx} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "18px 22px", marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                    <div>
                      <div style={{ ...eyebrow, color: T.accent, marginBottom: 4 }}>
                        {dayLabel}
                        {multi && (
                          <span style={{ marginLeft: 8, background: T.accentSoft, color: T.accent, borderRadius: 6, padding: "2px 7px", fontSize: 10.5, letterSpacing: "0.04em" }}>
                            cook {block.days[0]} · {portions} portions
                          </span>
                        )}
                      </div>
                      <div style={{ fontFamily: T.serif, fontSize: 19, fontWeight: 500, lineHeight: 1.3 }}>{r.name}</div>
                      <div style={{ fontSize: 12.5, color: T.faint, marginTop: 5 }}>
                        {r.time} min · {perDay}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button style={ghostBtn}
                        onClick={() => exportRecipe(r, mult, `${portions} portions${multi ? ` over ${block.days.length} days` : ""}`, `d${idx}`)}>
                        {exported === `d${idx}` ? "Saved" : "Export"}
                      </button>
                      <button style={ghostBtn} onClick={() => swapBlock(idx)}>Swap</button>
                      <button style={{ ...ghostBtn, color: open ? T.accent : T.muted, borderColor: open ? T.accent : T.border }}
                        onClick={() => setExpanded(open ? null : `d${idx}`)}>
                        {open ? "Close" : "Recipe"}
                      </button>
                    </div>
                  </div>

                  {open && (
                    <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${T.border}` }}>
                      <div style={{ ...eyebrow, marginBottom: 8 }}>Ingredients · {portions} portions</div>
                      <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.9, marginBottom: 14 }}>
                        {r.ingredients.map((i) => (
                          <div key={i.n}>{i.n} — {fmtQty(i.q * mult)} {i.u}</div>
                        ))}
                      </div>
                      <div style={{ ...eyebrow, marginBottom: 8 }}>Method</div>
                      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: T.ink, lineHeight: 1.7 }}>
                        {r.steps.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
                        {multi && <li style={{ color: T.muted }}>Cool leftovers quickly, refrigerate, and reheat thoroughly on the following day{block.days.length > 2 ? "s" : ""}.</li>}
                      </ol>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* Breakfasts */}
        {plan && plan.breakfasts.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            <div style={{ ...eyebrow, margin: "4px 0 10px 4px" }}>Breakfasts</div>
            {plan.breakfasts.map((b, idx) => {
              const r = BREAKFASTS.find((x) => x.id === b.id);
              const open = expanded === `b${idx}`;
              const portions = blockPortions(b.days);
              const mult = blockMult(b.days);
              const perDay = b.days.map((d) => `${d} ×${cfg[d].people}`).join(" · ");
              return (
                <div key={idx} style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "16px 22px", marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                    <div>
                      <div style={{ fontFamily: T.serif, fontSize: 17, fontWeight: 500, lineHeight: 1.3 }}>{r.name}</div>
                      <div style={{ fontSize: 12.5, color: T.faint, marginTop: 4 }}>
                        {perDay} · {r.time} min · {r.protein} protein per serving
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button style={ghostBtn}
                        onClick={() => exportRecipe(r, mult, `${portions} portions`, `b${idx}`)}>
                        {exported === `b${idx}` ? "Saved" : "Export"}
                      </button>
                      <button style={ghostBtn} onClick={() => swapBreakfast(idx)}>Swap</button>
                      <button style={{ ...ghostBtn, color: open ? T.accent : T.muted, borderColor: open ? T.accent : T.border }}
                        onClick={() => setExpanded(open ? null : `b${idx}`)}>
                        {open ? "Close" : "Recipe"}
                      </button>
                    </div>
                  </div>
                  {open && (
                    <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${T.border}` }}>
                      <div style={{ ...eyebrow, marginBottom: 8 }}>Ingredients · {portions} portions</div>
                      <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.9, marginBottom: 12 }}>
                        {r.ingredients.map((i) => (
                          <div key={i.n}>{i.n} — {fmtQty(i.q * mult)} {i.u}</div>
                        ))}
                      </div>
                      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: T.ink, lineHeight: 1.7 }}>
                        {r.steps.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
                      </ol>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* Shopping list */}
        {plan && shoppingList && (
          <section style={{ background: T.card, border: `1px solid ${T.border}`, borderRadius: 14, padding: "22px 22px 26px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, flexWrap: "wrap", gap: 8 }}>
              <div style={eyebrow}>Rimi list</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={exportList}
                  style={{
                    padding: "7px 14px", borderRadius: 8,
                    border: `1px solid ${exported === "list" ? T.green : T.border}`,
                    background: "transparent", color: exported === "list" ? T.green : T.muted,
                    fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                  }}>
                  {exported === "list" ? "Saved" : "Export .txt"}
                </button>
                <button onClick={copyList}
                  style={{
                    padding: "7px 14px", borderRadius: 8,
                    border: `1px solid ${copied ? T.green : T.accent}`,
                    background: "transparent", color: copied ? T.green : T.accent,
                    fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                  }}>
                  {copied ? "Copied" : "Copy list"}
                </button>
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: T.faint, marginBottom: 18 }}>
              {plan.blocks.reduce((s, b) => s + b.days.length, 0)} dinner days · {plan.blocks.length} cooking session{plan.blocks.length !== 1 ? "s" : ""} · {totalDinnerPortions} portions
              {plan.breakfasts.length > 0 && ` · ${totalBfPortions} breakfast portions`}
            </div>

            {CAT_ORDER.filter((c) => shoppingList[c]).map((cat) => (
              <div key={cat} style={{ marginBottom: 18 }}>
                <div style={{ fontFamily: T.serif, fontSize: 15.5, fontWeight: 500, marginBottom: 8 }}>{cat}</div>
                {shoppingList[cat].map((ing) => {
                  const key = `${ing.n}__${ing.u}`;
                  const done = !!checked[key];
                  return (
                    <label key={key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", cursor: "pointer" }}>
                      <input type="checkbox" checked={done}
                        onChange={() => setChecked({ ...checked, [key]: !done })}
                        style={{ accentColor: T.accent, width: 15, height: 15 }} />
                      <span style={{ fontSize: 14, color: done ? T.faint : T.ink, textDecoration: done ? "line-through" : "none" }}>{ing.n}</span>
                      <span style={{ marginLeft: "auto", fontSize: 13, color: T.faint }}>{fmtQty(ing.q)} {ing.u}</span>
                    </label>
                  );
                })}
              </div>
            ))}

            <p style={{ fontSize: 12, color: T.faint, margin: "6px 0 0", lineHeight: 1.5 }}>
              Export as rimi-list.txt for your Cowork Groceries folder, or copy and paste into Rimi Drive search. Staples like salt, pepper and oil are assumed at home.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
