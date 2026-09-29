"use client";

import { useState } from "react";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function Home() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleGoogleLogin() {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(`${API_URL}/api/auth/google`, {
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok || !data.authUrl) {
        throw new Error(data.error || "Failed to start Google login");
      }

      window.location.href = data.authUrl;
    } catch (error) {
      console.error("Google login failed:", error);

      setError(
        error instanceof Error
          ? error.message
          : "Failed to start Google login"
      );

      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.04] p-8">
        <div className="text-center">
          <h1 className="text-3xl font-bold">ReachInbox</h1>

          <p className="mt-3 text-gray-400">
            Email campaign scheduling made simple.
          </p>
        </div>

        <button
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-8 flex w-full items-center justify-center rounded-xl bg-white px-5 py-3 font-medium text-black transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Connecting..." : "Continue with Google"}
        </button>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">
            {error}
          </div>
        )}
      </div>
    </main>
  );
}
