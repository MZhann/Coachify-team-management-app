import { Router, Response } from "express";
import { Player } from "../models/Player";
import { Event } from "../models/Event";
import { Note } from "../models/Note";
import { Attendance } from "../models/Attendance";
import { authMiddleware, AuthRequest } from "../middleware/auth";
import { findUserTeams } from "../lib/access";
import { fromOurSide, ourScore } from "../lib/matches";

const router = Router();

router.use(authMiddleware as any);

/* ─── GET /api/dashboard ─── */
/* Returns all data needed for the main dashboard in one request */
router.get("/", async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.userId;
    const role = req.user!.role;
    const isCoach = role === "coach" || role === "admin";

    // 1-2. Teams the user coaches or plays in, with player counts
    const teams = await findUserTeams(userId);
    const teamIds = teams.map((t) => t._id);

    // 3. Total players across all teams
    const totalPlayers = teams.reduce(
      (sum, t) => sum + t.playerCount,
      0
    );

    // 4. Upcoming events (next 30 days)
    const now = new Date();
    const thirtyDaysLater = new Date();
    thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 30);

    const teamFilter = {
      $or: [{ teamId: { $in: teamIds } }, { awayTeamId: { $in: teamIds } }],
    };

    const upcomingEvents = await Event.find({
      ...teamFilter,
      date: { $gte: now, $lte: thirtyDaysLater },
      status: "scheduled",
    })
      .populate("createdBy", "name")
      .populate("teamId", "name sport")
      .populate("awayTeamId", "name sport")
      .sort({ date: 1 })
      .limit(15)
      .lean();

    // Everything around today, for the month calendar
    const calendarFrom = new Date(now);
    calendarFrom.setMonth(calendarFrom.getMonth() - 6);
    const calendarTo = new Date(now);
    calendarTo.setMonth(calendarTo.getMonth() + 6);
    const calendarEvents = await Event.find({
      ...teamFilter,
      date: { $gte: calendarFrom, $lte: calendarTo },
      status: { $ne: "cancelled" },
    })
      .select("type title date")
      .sort({ date: 1 })
      .lean();

    // 5. Recent completed matches (last 10)
    const recentMatches = await Event.find({
      ...teamFilter,
      type: "match",
      status: "completed",
    })
      .populate("teamId", "name sport")
      .populate("awayTeamId", "name sport")
      .sort({ date: -1 })
      .limit(10)
      .lean();

    // 6. Match record (W/D/L)
    const allCompletedMatches = await Event.find({
      ...teamFilter,
      type: "match",
      status: "completed",
    }).lean();

    let wins = 0;
    let draws = 0;
    let losses = 0;
    const teamIdSet = new Set(teamIds.map((id: any) => id.toString()));
    for (const m of allCompletedMatches) {
      const score = ourScore(m, teamIdSet);
      if (!score) continue;
      if (score.our > score.their) wins++;
      else if (score.our === score.their) draws++;
      else losses++;
    }

    // 7. Coach notes (latest across all teams)
    const notes = await Note.find({ teamId: { $in: teamIds } })
      .populate("authorId", "name avatar")
      .populate("teamId", "name")
      .sort({ pinned: -1, createdAt: -1 })
      .limit(10)
      .lean();

    // 8. Next event (the closest upcoming one)
    const nextEvent = upcomingEvents.length > 0 ? upcomingEvents[0] : null;

    // 9. Attendance rate (for coach: across all teams; for player: personal)
    let attendanceRate = 0;
    if (!isCoach) {
      // Player's personal attendance
      const playerIds = await Player.distinct("_id", { userId });
      if (playerIds.length > 0) {
        const totalRecords = await Attendance.countDocuments({
          playerId: { $in: playerIds },
        });
        const presentRecords = await Attendance.countDocuments({
          playerId: { $in: playerIds },
          status: { $in: ["present", "late"] },
        });
        attendanceRate =
          totalRecords > 0
            ? +((presentRecords / totalRecords) * 100).toFixed(1)
            : 100;
      }
    } else {
      // Coach: average across all teams
      const allAttendance = await Attendance.find({
        teamId: { $in: teamIds },
      }).lean();
      if (allAttendance.length > 0) {
        const present = allAttendance.filter(
          (a) => a.status === "present" || a.status === "late"
        ).length;
        attendanceRate = +((present / allAttendance.length) * 100).toFixed(1);
      }
    }

    res.json({
      user: {
        name: req.user!.name,
        role: req.user!.role,
        isCoach,
      },
      teams,
      stats: {
        totalTeams: teams.length,
        totalPlayers,
        matchRecord: {
          played: allCompletedMatches.length,
          wins,
          draws,
          losses,
        },
        attendanceRate,
      },
      nextEvent: nextEvent && fromOurSide(nextEvent, teamIdSet),
      upcomingEvents: upcomingEvents.map((e) => fromOurSide(e, teamIdSet)),
      calendarEvents,
      recentMatches: recentMatches.map((e) => fromOurSide(e, teamIdSet)),
      notes,
    });
  } catch (err) {
    console.error("Dashboard error:", err);
    res.status(500).json({ error: "Failed to load dashboard" });
  }
});

export default router;

