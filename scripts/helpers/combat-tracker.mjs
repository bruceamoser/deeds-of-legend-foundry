/** Open Foundry's sidebar on a specific disposable encounter. */
export async function showCombatTracker(page, combatId) {
  await page.evaluate(async id => {
    await ui.sidebar.expand();
    await ui.sidebar.changeTab("combat", "primary");
    await ui.combat.render({force: true, combat: game.combats.get(id)});
  }, combatId);
  await page.waitForFunction(id => ui.combat.viewed?.id === id, combatId);
}

export function combatantRow(page, id) {
  return page.locator(`#combat .combatant[data-combatant-id="${id}"]`);
}
