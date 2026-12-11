import { requestCombat } from "../services/combat.mjs";

export async function resolveCombatOpening(combat) {
  if (!game.user.isGM) return requestCombat(combat, "start");
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: "Start combat" },
    content: "<p>Roll unmodified 3d6. Allies start on 12 or higher, and enemies start on 11 or lower. For an ambush, choose which side starts.</p><p>If Shared Vigil warned the group before the attack, use the opening roll. Shared Vigil and Hunt at the Crossroads retain their printed rules.</p>",
    buttons: [
      { action: "opening", label: "Opening roll", default: true },
      { action: "players", label: "Allies start" },
      { action: "opposition", label: "Enemies start" },
    ],
    rejectClose: false,
  });
  if (result === "opening") return requestCombat(combat, "start");
  if (result === "players" || result === "opposition")
    return requestCombat(combat, "ambush", { side: result });
}
