/* Recipe preparation helpers. Recipe data stays in data/recipes/<id>.json. */
"use strict";

function formatDuration(seconds) {
    const n = Math.max(0, Math.round(seconds));
    const hours = Math.floor(n / 3600);
    const minutes = Math.floor((n % 3600) / 60);
    const remaining = n % 60;
    return [
        hours ? hours + " hr" : "",
        minutes ? minutes + " min" : "",
        remaining ? remaining + " sec" : ""
    ].filter(Boolean).join(" ") || "0 sec";
}

function ingredientTotals(recipe) {
    const totals = new Map();
    for (const stage of recipe.steps) {
        for (const ingredient of stage.ingredients || []) {
            const key = ingredient.kind + ":" + ingredient.key;
            if (totals.has(key)) {
                totals.get(key).quantity += ingredient.quantity;
            } else {
                totals.set(key, { ...ingredient });
            }
        }
    }
    return [...totals.values()];
}

function stageSeconds(stage, timing) {
    if (stage.type === "age") {
        return stage.years * timing.yearTicks / timing.tps;
    }
    if (stage.type === "cook" || stage.type === "mix") {
        return stage.time * timing.minuteTicks / timing.tps;
    }
    return 0;
}

function recipeEquipment(recipe, barrelName) {
    const steps = recipe.steps;
    const cauldronStages = steps.filter(s => s.type === "cook" || s.type === "mix");
    const equipment = [];
    if (cauldronStages.length) {
        equipment.push("Cauldron", "Clock", "Empty glass bottles");
    }
    if (steps.some(s => s.type === "cook")) {
        equipment.push("Valid heat source (e.g. lit campfire)");
    }
    if (cauldronStages.some(s => s.cauldron === "water" || s.cauldron === "default")) {
        equipment.push("Water bucket");
    }
    if (cauldronStages.some(s => s.cauldron === "snow")) {
        equipment.push("Powder snow bucket");
    }
    if (cauldronStages.some(s => s.cauldron === "lava")) {
        equipment.push("Lava bucket");
    }
    if (steps.some(s => s.type === "distill")) {
        equipment.push("Bamboo distillery");
    }
    for (const barrel of new Set(steps.filter(s => s.type === "age").map(s => s.barrel))) {
        equipment.push(barrelName(barrel) + " (registered)");
    }
    return equipment;
}

function recipeDirections(recipe, index, timing, barrelName) {
    const stage = recipe.steps[index];
    const last = index === recipe.steps.length - 1;
    const elapsed = formatDuration(stageSeconds(stage, timing));
    const complete = last
        ? "Your drink is ready. Check its quality before drinking or sealing it."
        : "Keep this same brew unsealed for the next stage.";

    if (stage.type === "cook" || stage.type === "mix") {
        const cooking = stage.type === "cook";
        const actions = [];
        actions.push(cooking
            ? "Set a cauldron above a valid heat source, such as a lit campfire."
            : "Use a cauldron with no heat source beneath it.");
        const bases = {
            water: "Fill the cauldron with water.",
            snow: "Fill the cauldron with powder snow using a powder snow bucket.",
            lava: "Fill the cauldron with lava.",
            brew: "Pour the same unfinished brew from the previous stage into an empty cauldron. Do not add fresh water or a separate finished drink.",
            default: "Fill the cauldron with water (this recipe uses the plugin’s default cauldron type)."
        };
        actions.push(bases[stage.cauldron]);
        actions.push("Right-click the cauldron with the items listed below, adding the exact quantities.");
        actions.push("After the final ingredient is added, " + (cooking ? "cook" : "mix") +
            " for " + elapsed + ". Right-click with a clock to check the time.");
        actions.push("When the time is reached, right-click with empty glass bottles to collect the brew. " + complete);
        return {
            title: cooking ? "Cook the ingredients" : stage.cauldron === "brew" ? "Mix the unfinished brew" : "Mix the ingredients",
            duration: elapsed,
            units: stage.time + " brewing " + (stage.time === 1 ? "minute" : "minutes"),
            build: "cauldrons",
            buildLabel: "Cauldron setup",
            actions,
            ingredientAfter: 2,
            ingredients: stage.ingredients
        };
    }

    if (stage.type === "distill") {
        const runs = stage.runs;
        return {
            title: "Distill the brew",
            duration: runs + (runs === 1 ? " run" : " runs"),
            units: "Distillery passes",
            build: "bamboo_distillery",
            buildLabel: "Distillery setup",
            actions: [
                "Right-click an intake pot on a completed bamboo distillery. Put the brew from the previous stage into an available slot.",
                "Wait for processing to finish, then right-click the output pot and collect the same brew.",
                runs === 1
                    ? "One pass is enough. " + complete
                    : "Return the resulting brew to the intake and repeat until you have completed " + runs + " passes in total. " + complete
            ]
        };
    }

    if (stage.type === "age") {
        const barrel = stage.barrel === "any"
            ? "any registered aging barrel"
            : "a registered " + barrelName(stage.barrel);
        return {
            title: "Age the brew",
            duration: elapsed,
            units: stage.years + " brewing " + (stage.years === 1 ? "year" : "years"),
            build: "small_barrel",
            buildLabel: "Barrel setup",
            actions: [
                "Use " + barrel + ". A small or large barrel is suitable.",
                "Right-click the barrel and place the brew from the previous stage into an available slot.",
                "Leave the brew inside for " + stage.years + " brewing " + (stage.years === 1 ? "year" : "years") + " (" + elapsed + " at the selected tick rate).",
                "Remove the brew when the required age is reached. " + complete
            ]
        };
    }

    throw new Error("Unsupported brewing stage: " + stage.type);
}
