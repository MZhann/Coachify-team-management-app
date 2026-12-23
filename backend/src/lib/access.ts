import { Team } from "../models/Team";
import { Player } from "../models/Player";
import { JWTPayload } from "../middleware/auth";

export interface TeamAccess {
  /** May view the team */
  ok: boolean;
  /** Owns the team, so may change it */
  isCoach: boolean;
}

export async function checkTeamAccess(
  teamId: string,
  user: JWTPayload
): Promise<TeamAccess> {
  const team = await Team.findById(teamId).select("coachId").lean();
  if (!team) return { ok: false, isCoach: false };
  const isCoach = team.coachId.toString() === user.userId;
  const ok =
    isCoach ||
    user.role === "admin" ||
    !!(await Player.exists({ userId: user.userId, teamId: team._id }));
  return { ok, isCoach };
}

/**
 * Teams the user coaches plus teams they play in. A user can be both, so this
 * depends on the actual relations and not on the account role.
 */
export async function findUserTeams(userId: string): Promise<any[]> {
  const memberTeamIds = await Player.distinct("teamId", { userId });
  const teams = await Team.find({
    $or: [{ coachId: userId }, { _id: { $in: memberTeamIds } }],
  })
    .populate("coachId", "name email")
    .sort({ createdAt: -1 })
    .lean();

  return Promise.all(
    teams.map(async (team) => ({
      ...team,
      isCoach: (team.coachId as any)?._id?.toString() === userId,
      playerCount: await Player.countDocuments({ teamId: team._id }),
    }))
  );
}

/** For a match between two platform teams, the side this user manages/plays on. */
export async function resolveEventSide(
  event: { teamId: any; awayTeamId?: any },
  user: JWTPayload
): Promise<TeamAccess & { teamId: string }> {
  const homeId = event.teamId.toString();
  const home = await checkTeamAccess(homeId, user);
  if (home.isCoach || !event.awayTeamId) return { ...home, teamId: homeId };

  const awayId = event.awayTeamId.toString();
  const away = await checkTeamAccess(awayId, user);
  if (away.isCoach) return { ...away, teamId: awayId };

  const homeMember = await Player.exists({ userId: user.userId, teamId: homeId });
  if (away.ok && !homeMember) return { ...away, teamId: awayId };
  return home.ok ? { ...home, teamId: homeId } : { ...away, teamId: awayId };
}
