import { Router, Response } from "express";
import crypto from "crypto";
import { Team } from "../models/Team";
import { Player } from "../models/Player";
import { User } from "../models/User";
import { authMiddleware, AuthRequest } from "../middleware/auth";
import { checkTeamAccess, findUserTeams } from "../lib/access";

const router = Router();

// All team routes require authentication
router.use(authMiddleware as any);

// GET /api/teams — returns teams for the current user (coach or player)
router.get("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await findUserTeams(req.user!.userId));
  } catch (err) {
    console.error("Teams list error:", err);
    res.status(500).json({ error: "Failed to fetch teams" });
  }
});

// POST /api/teams — create a new team (coach only)
router.post("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (req.user!.role !== "coach" && req.user!.role !== "admin") {
      res.status(403).json({ error: "Only coaches can create teams" });
      return;
    }

    const { name, sport } = req.body;

    if (!name || !sport) {
      res.status(400).json({ error: "Team name and sport are required" });
      return;
    }

    const validSports = [
      "football",
      "basketball",
      "volleyball",
      "american_football",
    ];
    if (!validSports.includes(sport)) {
      res.status(400).json({
        error:
          "Invalid sport. Use: football, basketball, volleyball, american_football",
      });
      return;
    }

    const team = await Team.create({
      name,
      sport,
      coachId: req.user!.userId,
    });

    res.json(team);
  } catch (err) {
    console.error("Team create error:", err);
    res.status(500).json({ error: "Failed to create team" });
  }
});

// GET /api/teams/:id — get team details
router.get("/:id", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const team = await Team.findById(req.params.id)
      .populate("coachId", "name email")
      .lean();

    if (!team) {
      res.status(404).json({ error: "Team not found" });
      return;
    }

    const { ok, isCoach } = await checkTeamAccess(req.params.id, req.user!);

    if (!ok) {
      res.status(403).json({ error: "You don't have access to this team" });
      return;
    }

    const playerCount = await Player.countDocuments({ teamId: team._id });

    res.json({ ...team, playerCount, isCoach });
  } catch (err) {
    console.error("Team detail error:", err);
    res.status(500).json({ error: "Failed to fetch team" });
  }
});

// GET /api/teams/:id/players — get players of a team
router.get(
  "/:id/players",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const team = await Team.findById(req.params.id).lean();
      if (!team) {
        res.status(404).json({ error: "Team not found" });
        return;
      }

      // Check access
      const { ok } = await checkTeamAccess(req.params.id, req.user!);

      if (!ok) {
        res.status(403).json({ error: "You don't have access to this team" });
        return;
      }

      const players = await Player.find({ teamId: req.params.id })
        .populate("userId", "name email avatar")
        .sort({ joinedAt: -1 })
        .lean();

      // Skip memberships whose user account no longer exists
      res.json(players.filter((p) => p.userId));
    } catch (err) {
      console.error("Team players error:", err);
      res.status(500).json({ error: "Failed to fetch players" });
    }
  }
);

// POST /api/teams/join — join a team by invite code (player only)
router.post("/join", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { inviteCode } = req.body;

    if (typeof inviteCode !== "string" || !inviteCode.trim()) {
      res.status(400).json({ error: "Invite code is required" });
      return;
    }

    const team = await Team.findOne({
      inviteCode: inviteCode.toUpperCase().trim(),
    }).lean();

    if (!team) {
      res.status(404).json({ error: "Invalid invite code. Team not found." });
      return;
    }

    const userId = req.user!.userId;

    // Check if already a member
    const existing = await Player.findOne({ userId, teamId: team._id });
    if (existing) {
      res.status(409).json({ error: "You are already a member of this team" });
      return;
    }

    // Check if user is the coach of this team
    if (team.coachId.toString() === userId) {
      res.status(400).json({ error: "You are the coach of this team" });
      return;
    }

    const player = await Player.create({
      userId,
      teamId: team._id,
    });

    res.json({
      message: `Successfully joined team "${team.name}"`,
      team: { _id: team._id, name: team.name, sport: team.sport },
      player,
    });
  } catch (err) {
    if ((err as any)?.code === 11000) {
      console.error("Join team duplicate key:", (err as Error).message);
      res.status(409).json({ error: "You are already a member of this team" });
      return;
    }
    console.error("Join team error:", err);
    res.status(500).json({ error: "Failed to join team" });
  }
});

// POST /api/teams/:id/regenerate-code — regenerate invite code (coach only)
router.post(
  "/:id/regenerate-code",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const team = await Team.findById(req.params.id);
      if (!team) {
        res.status(404).json({ error: "Team not found" });
        return;
      }

      if (team.coachId.toString() !== req.user!.userId) {
        res.status(403).json({ error: "Only the coach can regenerate the invite code" });
        return;
      }

      team.inviteCode = crypto
        .randomBytes(4)
        .toString("hex")
        .toUpperCase()
        .slice(0, 7);
      await team.save();

      res.json({ inviteCode: team.inviteCode });
    } catch (err) {
      console.error("Regenerate code error:", err);
      res.status(500).json({ error: "Failed to regenerate invite code" });
    }
  }
);

// POST /api/teams/:id/players — add registered users by email (coach only)
router.post(
  "/:id/players",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { isCoach } = await checkTeamAccess(req.params.id, req.user!);
      if (!isCoach) {
        res.status(403).json({ error: "Only the coach can add players" });
        return;
      }

      const raw: unknown = req.body.emails;
      const emails = Array.isArray(raw)
        ? [
            ...new Set(
              raw
                .filter((e): e is string => typeof e === "string")
                .map((e) => e.trim().toLowerCase())
                .filter(Boolean)
            ),
          ]
        : [];
      if (emails.length === 0) {
        res.status(400).json({ error: "Enter at least one email" });
        return;
      }
      if (emails.length > 50) {
        res.status(400).json({ error: "Add at most 50 players at a time" });
        return;
      }

      const users = await User.find({ email: { $in: emails } })
        .select("email")
        .lean();
      const byEmail = new Map(users.map((u) => [u.email, u]));

      const added: string[] = [];
      const alreadyMembers: string[] = [];
      const notFound: string[] = [];

      for (const email of emails) {
        const user = byEmail.get(email);
        if (!user) {
          notFound.push(email);
          continue;
        }
        const isSelf = user._id.toString() === req.user!.userId;
        if (
          isSelf ||
          (await Player.exists({ userId: user._id, teamId: req.params.id }))
        ) {
          alreadyMembers.push(email);
          continue;
        }
        await Player.create({ userId: user._id, teamId: req.params.id });
        added.push(email);
      }

      res.json({ added, alreadyMembers, notFound });
    } catch (err) {
      console.error("Add players error:", err);
      res.status(500).json({ error: "Failed to add players" });
    }
  }
);

// PUT /api/teams/:id/players/:playerId — update player details (coach only)
router.put(
  "/:id/players/:playerId",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const team = await Team.findById(req.params.id).lean();
      if (!team) {
        res.status(404).json({ error: "Team not found" });
        return;
      }

      if (team.coachId.toString() !== req.user!.userId) {
        res.status(403).json({ error: "Only the coach can update players" });
        return;
      }

      const { position, jerseyNumber, status, nationality, age, height, weight, preferredFoot, stats } = req.body;
      const update: any = {};
      if (position !== undefined) update.position = position;
      if (jerseyNumber !== undefined) update.jerseyNumber = jerseyNumber;
      if (status !== undefined) update.status = status;
      if (nationality !== undefined) update.nationality = nationality;
      if (age !== undefined) update.age = age;
      if (height !== undefined) update.height = height;
      if (weight !== undefined) update.weight = weight;
      if (preferredFoot !== undefined) update.preferredFoot = preferredFoot;
      // Merge individual stat fields
      if (stats && typeof stats === "object") {
        for (const [key, value] of Object.entries(stats)) {
          if (
            Player.schema.path(`stats.${key}`) &&
            typeof value === "number" &&
            value >= 0 &&
            value <= 99
          ) {
            update[`stats.${key}`] = value;
          }
        }
      }

      const player = await Player.findOneAndUpdate(
        { _id: req.params.playerId, teamId: req.params.id },
        update,
        { new: true, runValidators: true }
      ).populate("userId", "name email avatar");

      if (!player) {
        res.status(404).json({ error: "Player not found in this team" });
        return;
      }

      res.json(player);
    } catch (err) {
      console.error("Update player error:", err);
      res.status(500).json({ error: "Failed to update player" });
    }
  }
);

// GET /api/teams/:id/players/:playerId — get single player profile with stats
router.get(
  "/:id/players/:playerId",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const team = await Team.findById(req.params.id).lean();
      if (!team) {
        res.status(404).json({ error: "Team not found" });
        return;
      }

      // Check access
      const { ok, isCoach } = await checkTeamAccess(req.params.id, req.user!);

      if (!ok) {
        res.status(403).json({ error: "You don't have access to this team" });
        return;
      }

      const player = await Player.findOne({
        _id: req.params.playerId,
        teamId: req.params.id,
      })
        .populate("userId", "name email avatar")
        .lean();

      if (!player?.userId) {
        res.status(404).json({ error: "Player not found in this team" });
        return;
      }

      res.json({ ...player, isCoach });
    } catch (err) {
      console.error("Player profile error:", err);
      res.status(500).json({ error: "Failed to fetch player profile" });
    }
  }
);

// DELETE /api/teams/:id/players/:playerId — remove player (coach only)
router.delete(
  "/:id/players/:playerId",
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const team = await Team.findById(req.params.id).lean();
      if (!team) {
        res.status(404).json({ error: "Team not found" });
        return;
      }

      if (team.coachId.toString() !== req.user!.userId) {
        res.status(403).json({ error: "Only the coach can remove players" });
        return;
      }

      const player = await Player.findOneAndDelete({
        _id: req.params.playerId,
        teamId: req.params.id,
      });

      if (!player) {
        res.status(404).json({ error: "Player not found in this team" });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error("Remove player error:", err);
      res.status(500).json({ error: "Failed to remove player" });
    }
  }
);

export default router;
