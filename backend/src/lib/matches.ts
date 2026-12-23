const idOf = (ref: any): string => (ref?._id ?? ref)?.toString() ?? "";

/** Whether "our" score is the away score, given the teams that count as ours. */
export function isAwaySide(event: any, ourTeamIds: Set<string>): boolean {
  if (event.awayTeamId) {
    return (
      !ourTeamIds.has(idOf(event.teamId)) &&
      ourTeamIds.has(idOf(event.awayTeamId))
    );
  }
  // Regular match: teamId is always our team, homeAway says where we play
  return event.homeAway === "away";
}

export function ourScore(
  event: any,
  ourTeamIds: Set<string>
): { our: number; their: number } | null {
  if (event.scoreHome == null || event.scoreAway == null) return null;
  return isAwaySide(event, ourTeamIds)
    ? { our: event.scoreAway, their: event.scoreHome }
    : { our: event.scoreHome, their: event.scoreAway };
}

/**
 * Tournament matches are stored once, from the home team's point of view.
 * Show the right opponent and side to members of the away team.
 */
export function fromOurSide<T>(event: T, ourTeamIds: Set<string>): T {
  const e = event as any;
  if (!e.awayTeamId || !isAwaySide(e, ourTeamIds)) return event;
  return {
    ...e,
    homeAway: "away",
    opponent: e.teamId?.name ?? e.opponent,
  };
}
