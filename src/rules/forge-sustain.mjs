const ROUND_SECONDS = 6;

export function sustainLimit(record) {
  const duration = record?.duration?.match(/^Sustained, up to (\d+) (rounds?|minutes?)$/i)
    ?? (record?.effect ?? record?.rulesMarkdown)?.match(/Sustain with a Maneuver and 0 SP, for up to (\d+) (rounds?|minutes?)/i);
  if (!duration) return null;
  return Number(duration[1]) * (duration[2].toLowerCase().startsWith("minute") ? 60 / ROUND_SECONDS : 1);
}

export function activeForgeSustain(play, spell, incapacitated = false) {
  const current = play?.sustain;
  const limit = sustainLimit(spell);
  const turn = play?.workshopTurn ?? 0;
  if (!current || current.spellId !== spell?.id || !limit || incapacitated ||
      turn >= current.castTurn + limit || turn > current.maintainedTurn + 1)
    return null;
  return current;
}

export function beginForgeSustain(play, spell) {
  if (!sustainLimit(spell)) return play;
  const turn = play.workshopTurn ?? 0;
  return { ...play, sustain: { spellId: spell.id, castTurn: turn, maintainedTurn: turn } };
}

export function maintainForgeSustain(play, spell, incapacitated = false) {
  const active = activeForgeSustain(play, spell, incapacitated);
  if (!active) throw new Error("There is no active sustained spell.");
  const turn = play.workshopTurn ?? 0;
  if (active.maintainedTurn === turn) return play;
  return { ...play, sustain: { ...active, maintainedTurn: turn } };
}

export function endForgeSustain(play) {
  const next = { ...play };
  delete next.sustain;
  return next;
}

export function nextForgeTurn(play, spell, incapacitated = false) {
  const next = { ...play, workshopTurn: (play.workshopTurn ?? 0) + 1 };
  if (activeForgeSustain(next, spell, incapacitated)) return next;
  return endForgeSustain(next);
}
