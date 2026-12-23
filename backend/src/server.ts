import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { connectDB } from "./config/db";
import authRoutes from "./routes/auth";
import teamRoutes from "./routes/teams";
import eventRoutes from "./routes/events";
import matchStatRoutes from "./routes/match-stats";
import attendanceRoutes from "./routes/attendance";
import noteRoutes from "./routes/notes";
import dashboardRoutes from "./routes/dashboard";
import tournamentRoutes from "./routes/tournaments";
import disciplineRoutes from "./routes/discipline";
import badgeRoutes from "./routes/badges";
import chatRoutes from "./routes/chat";
import analyticsRoutes from "./routes/analytics";
import searchRoutes from "./routes/search";
import { Team } from "./models/Team";
import { Player } from "./models/Player";
import { User } from "./models/User";

const app = express();
const PORT = parseInt(process.env.PORT || "5000", 10);

/* ───── CORS ───── */
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:3000")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""));

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      // No CORS headers: the browser blocks real cross-origin calls, while calls
      // proxied by the frontend (also from preview domains) keep working.
      callback(null, false);
    },
    credentials: true,
  })
);

app.use(express.json());
app.use(cookieParser());

/* ───── Routes ───── */
app.use("/api/auth", authRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/match-stats", matchStatRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/tournaments", tournamentRoutes);
app.use("/api/discipline", disciplineRoutes);
app.use("/api/badges", badgeRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/search", searchRoutes);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

/* ───── Migrate existing teams without invite codes ───── */
async function migrateTeamInviteCodes() {
  try {
    const teamsWithoutCode = await Team.find({
      $or: [
        { inviteCode: { $exists: false } },
        { inviteCode: null },
        { inviteCode: "" },
      ],
    });

    for (const team of teamsWithoutCode) {
      team.inviteCode = crypto
        .randomBytes(4)
        .toString("hex")
        .toUpperCase()
        .slice(0, 7);
      await team.save();
      console.log(
        `Migrated invite code for team "${team.name}": ${team.inviteCode}`
      );
    }

    if (teamsWithoutCode.length > 0) {
      console.log(
        `Migrated ${teamsWithoutCode.length} teams with invite codes.`
      );
    }
  } catch (err) {
    console.warn(
      "Team invite code migration skipped:",
      (err as Error).message
    );
  }
}

/* ───── Give coaches back the role they lost by joining another team ───── */
async function restoreCoachRoles() {
  try {
    // Only coaches can create teams, so a "player" who owns one was demoted
    // by the old join logic.
    const ownerIds = await Team.distinct("coachId");
    const result = await User.updateMany(
      { _id: { $in: ownerIds }, role: "player" },
      { role: "coach" }
    );
    if (result.modifiedCount > 0) {
      console.log(`Restored coach role for ${result.modifiedCount} user(s).`);
    }
  } catch (err) {
    console.warn("Coach role restore skipped:", (err as Error).message);
  }
}

/* ───── Fix unique indexes that block adding players ───── */
async function fixPlayerIndexes() {
  try {
    const indexes = await Player.collection.indexes();
    for (const index of indexes) {
      if (!index.unique || !index.name || index.name === "_id_") continue;
      const key = JSON.stringify(index.key);
      if (key === '{"userId":1,"teamId":1}') continue;

      // Left over from an older schema. Players have no "number" field now, so
      // every player counts as number=null and a team could only hold one.
      if (key === '{"teamId":1,"number":1}') {
        await Player.collection.dropIndex(index.name);
        console.log(`Dropped obsolete players index ${index.name}`);
      } else {
        console.warn(`Unexpected unique index on players: ${key}`);
      }
    }
  } catch (err) {
    console.warn("Player index check skipped:", (err as Error).message);
  }
}

/* ───── Seed admin account ───── */
async function seedAdmin() {
  try {
    const adminEmail = "admin@gmail.com";
    const existing = await User.findOne({ email: adminEmail });
    if (!existing) {
      const hashedPassword = await bcrypt.hash("Qwerty1234", 12);
      await User.create({
        email: adminEmail,
        password: hashedPassword,
        name: "Admin",
        role: "admin",
      });
      console.log(`Admin account created: ${adminEmail}`);
    }
  } catch (err) {
    console.warn("Admin seed skipped:", (err as Error).message);
  }
}

/* ───── Start ───── */
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Coachify backend running on port ${PORT}`);
});

connectDB()
  .then(async () => {
    await migrateTeamInviteCodes();
    await restoreCoachRoles();
    await fixPlayerIndexes();
    await seedAdmin();
  })
  .catch((err) => {
    console.warn(
      "Initial MongoDB connection failed. The server is running but DB calls will retry per-request.",
      err.message
    );
  });
