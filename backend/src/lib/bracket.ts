import { ITournamentMatch, IGroup } from "../models/Tournament";

export const MAX_KNOCKOUT_TEAMS = 16;

/** Smallest power of two that fits all teams */
export function bracketSize(teams: number): number {
  let size = 2;
  while (size < teams) size *= 2;
  return size;
}

export function groupCount(teams: number, teamsPerGroup: number): number {
  return Math.max(1, Math.floor(teams / teamsPerGroup));
}

/** Returns an error message, or null when the format works for this many teams */
export function validateFormat(
  format: string,
  teams: number,
  teamsPerGroup: number,
  advancePerGroup: number
): string | null {
  if (format === "knockout" && teams > MAX_KNOCKOUT_TEAMS) {
    return `Knockout supports at most ${MAX_KNOCKOUT_TEAMS} teams`;
  }
  if (format === "groups_knockout") {
    if (!Number.isInteger(teamsPerGroup) || teamsPerGroup < 2) {
      return "Teams per group must be at least 2";
    }
    if (!Number.isInteger(advancePerGroup) || advancePerGroup < 1) {
      return "At least 1 team must advance from each group";
    }
    const groups = groupCount(teams, teamsPerGroup);
    if (advancePerGroup > Math.floor(teams / groups)) {
      return "More teams advance than there are in a group";
    }
    const qualifiers = groups * advancePerGroup;
    if (qualifiers < 2) {
      return "With a single group at least 2 teams must advance";
    }
    if (qualifiers > MAX_KNOCKOUT_TEAMS) {
      return `At most ${MAX_KNOCKOUT_TEAMS} teams can advance to the knockout stage`;
    }
  }
  return null;
}

/** Seed numbers in bracket order: 4 -> [0,3,1,2], so top seeds meet late */
function seedOrder(size: number): number[] {
  let order = [0];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n - 1 - s]);
  }
  return order;
}

/** Group winners first, then runners-up, and so on */
export function qualifiersOf(groups: IGroup[], advance: number) {
  const list: { teamId: any; group: string }[] = [];
  for (let rank = 0; rank < advance; rank++) {
    for (const group of groups) {
      const team = group.teams[rank];
      if (team) list.push({ teamId: team.teamId, group: group.name });
    }
  }
  return list;
}

function putInNextRound(
  match: Partial<ITournamentMatch>,
  teamId: any,
  matches: Partial<ITournamentMatch>[]
) {
  const next = matches.find((m) => m.matchNumber === match.nextMatchNumber);
  if (!next) return;
  if (match.nextMatchSlot === "home") next.homeTeamId = teamId;
  else next.awayTeamId = teamId;
}

/**
 * Fill the first knockout round. When there are fewer teams than slots, the top
 * seeds get a bye straight into the next round.
 */
export function seedBracket(
  knockout: Partial<ITournamentMatch>[],
  seeds: { teamId: any; group?: string }[]
) {
  const firstRound = knockout.filter((m) => m.round === knockout[0]?.round);
  const order = seedOrder(firstRound.length * 2);
  const pairs = firstRound.map((_, i) => ({
    home: seeds[order[i * 2]],
    away: seeds[order[i * 2 + 1]] as (typeof seeds)[number] | undefined,
  }));

  // Avoid an immediate rematch of teams from the same group where possible
  for (const pair of pairs) {
    if (!pair.away?.group || pair.home.group !== pair.away.group) continue;
    const other = pairs.find(
      (p) =>
        p !== pair &&
        p.away &&
        p.away.group !== pair.home.group &&
        p.home.group !== pair.away!.group
    );
    if (other) [pair.away, other.away] = [other.away, pair.away];
  }

  firstRound.forEach((match, i) => {
    const { home, away } = pairs[i];
    match.homeTeamId = home?.teamId;
    match.awayTeamId = away?.teamId;
    if (home && !away) {
      match.played = true; // bye
      putInNextRound(match, home.teamId, knockout);
    }
  });
}
