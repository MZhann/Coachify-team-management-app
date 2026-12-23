"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AddResult {
  added: string[];
  alreadyMembers: string[];
  notFound: string[];
}

interface Props {
  teamId: string;
  onAdded: () => void;
}

export function AddPlayersForm({ teamId, onAdded }: Props) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<AddResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/teams/${teamId}/players`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails: value.split(/[\s,;]+/).filter(Boolean) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to add players");
        return;
      }
      setResult(data);
      // Keep only the emails that still need attention
      setValue(data.notFound.join("\n"));
      if (data.added.length > 0) onAdded();
    } catch {
      setError("Failed to add players");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <label
        htmlFor="player-emails"
        className="block text-sm font-medium text-gray-700"
      >
        Or add registered players by email
      </label>
      <textarea
        id="player-emails"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={2}
        placeholder="alex@example.com, sam@example.com"
        className="flex w-full rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {result && (
        <div className="space-y-1 text-sm" role="status">
          {result.added.length > 0 && (
            <p className="text-green-700">Added: {result.added.join(", ")}</p>
          )}
          {result.alreadyMembers.length > 0 && (
            <p className="text-gray-500">
              Already in the team: {result.alreadyMembers.join(", ")}
            </p>
          )}
          {result.notFound.length > 0 && (
            <p className="text-amber-700">
              Not registered yet: {result.notFound.join(", ")}. Ask them to sign
              up first, or share the invite code.
            </p>
          )}
        </div>
      )}
      <Button
        type="submit"
        disabled={loading || !value.trim()}
        className="gap-2"
      >
        <UserPlus className="h-4 w-4" />
        {loading ? "Adding..." : "Add players"}
      </Button>
    </form>
  );
}
