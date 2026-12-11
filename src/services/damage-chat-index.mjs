const ID = "heroes-of-legend";
let indexedMessages;
const sourceByResult = new Map();
const resultsBySource = new Map();

function removeResult(resultId) {
  const sourceId = sourceByResult.get(resultId);
  if (!sourceId) return;
  sourceByResult.delete(resultId);
  const results = resultsBySource.get(sourceId);
  results.delete(resultId);
  if (!results.size) resultsBySource.delete(sourceId);
}

function indexResult(message) {
  const sourceId = message.getFlag(ID, "explicitDamageResult")?.sourceMessageId;
  if (sourceByResult.get(message.id) === sourceId) return;
  removeResult(message.id);
  if (!sourceId) return;
  if (!resultsBySource.has(sourceId)) resultsBySource.set(sourceId, new Set());
  resultsBySource.get(sourceId).add(message.id);
  sourceByResult.set(message.id, sourceId);
}

export function registerDamageChatIndex() {
  const update = message => {
    if (indexedMessages && indexedMessages === game.messages) indexResult(message);
  };
  Hooks.on("createChatMessage", update);
  Hooks.on("updateChatMessage", update);
  Hooks.on("deleteChatMessage", message => removeResult(message.id));
}

export function appliedChatDamage(sourceId) {
  const messages = game.messages;
  if (!messages) return [];
  // Foundry's chat batches render documents already in the world collection.
  // Seed once, even if the first eligible card renders before the ready hook.
  if (indexedMessages !== messages) {
    indexedMessages = messages;
    sourceByResult.clear();
    resultsBySource.clear();
    for (const message of messages.values()) indexResult(message);
  }
  const applied = [];
  for (const resultId of resultsBySource.get(sourceId) ?? []) {
    const message = messages.get(resultId);
    if (message?.isContentVisible) {
      const receipt = message.getFlag(ID, "explicitDamageResult");
      if (receipt?.sourceMessageId === sourceId) applied.push(...(receipt.applied ?? []));
    }
  }
  return applied;
}
