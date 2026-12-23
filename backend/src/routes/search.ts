import { Router, Response } from "express";
import { Team } from "../models/Team";
import { Player } from "../models/Player";
import { User } from "../models/User";
import { authMiddleware, AuthRequest } from "../middleware/auth";

const router = Router();
router.use(authMiddleware as any);

const LIMIT = 8;

/* ─── GET /api/search?q=... — teams and players visible to the user ─── */
router.get("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const q = String(req.query.q ?? "").trim().slice(0, 100);
    if (!q) {
      res.json({ teams: [], players: [] });
      return;
    }

    const { userId, role } = req.user!;
    const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

    const memberTeamIds = await Player.distinct("teamId", { userId });
    const visibleTeams = await Team.find(
      role === "admin"
        ? {}
        : { $or: [{ coachId: userId }, { _id: { $in: memberTeamIds } }] }
    )
      .select("name sport")
      .sort({ name: 1 })
      .lean();
    const teamIds = visibleTeams.map((t) => t._id);

    const userIds = await Player.distinct("userId", { teamId: { $in: teamIds } });
    const matchedUsers = await User.find({
      _id: { $in: userIds },
      $or: [{ name: pattern }, { email: pattern }],
    })
      .select("_id")
      .lean();

    const players = await Player.find({
      teamId: { $in: teamIds },
      $or: [
        { userId: { $in: matchedUsers.map((u) => u._id) } },
        { position: pattern },
      ],
    })
      .populate("userId", "name")
      .populate("teamId", "name")
      .limit(LIMIT)
      .lean();

    res.json({
      teams: visibleTeams.filter((t) => pattern.test(t.name)).slice(0, LIMIT),
      players: players
        .filter((p) => p.userId && p.teamId)
        .map((p) => ({
          _id: p._id,
          name: (p.userId as any).name,
          position: p.position,
          jerseyNumber: p.jerseyNumber,
          team: p.teamId,
        })),
    });
  } catch (err) {
    console.error("Search error:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

export default router;
