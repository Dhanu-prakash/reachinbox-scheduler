"use client";

import { FormEvent, useEffect, useState } from "react";

type User = {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
};

type Stats = {
  campaigns: number;
  scheduledEmails: number;
  sentEmails: number;
  failedEmails: number;
};

type SlackConnectionStatus = {
  connected: boolean;
  teamName: string | null;
  notificationChannelId: string | null;
};

type CampaignEmail = {
  id: string;
  recipient: string;
  status: "SCHEDULED" | "PROCESSING" | "SENT" | "FAILED";
  scheduledAt: string;
  sentAt?: string | null;
  error?: string | null;
};

type EmailRow = {
  id: string;
  recipient: string;
  subject: string;
  scheduledAt: string;
  sentAt: string | null;
  status: "SCHEDULED" | "PROCESSING" | "SENT" | "FAILED";
};

type Campaign = {
  id: string;
  subject: string;
  body: string;
  startTime: string;
  createdAt: string;
  delayMs: number;
  hourlyLimit: number;
  emails: CampaignEmail[];
};

type SearchResult = {
  _id: string;
  _source?: {
    recipient?: string;
    subject?: string;
    body?: string;
    status?: string;
    sentAt?: string | null;
    scheduledAt?: string;
  };
};

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function Dashboard() {
  const [user, setUser] = useState<User | null>(null);

  const [stats, setStats] = useState<Stats>({
    campaigns: 0,
    scheduledEmails: 0,
    sentEmails: 0,
    failedEmails: 0,
  });

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scheduledEmails, setScheduledEmails] = useState<EmailRow[]>([]);
  const [sentEmails, setSentEmails] = useState<EmailRow[]>([]);
  const [emailTablesLoading, setEmailTablesLoading] = useState(true);
  const [slackStatus, setSlackStatus] =
    useState<SlackConnectionStatus | null>(null);
  const [slackChannelId, setSlackChannelId] = useState("");
  const [slackBusy, setSlackBusy] = useState(false);
  const [slackMessage, setSlackMessage] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>(
    []
  );
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboard() {
      try {
        console.log("Starting dashboard requests");

        // -------------------------
        // Current user
        // -------------------------
        const userResponse = await fetch(
          `${API_URL}/api/auth/me`,
          {
            credentials: "include",
          }
        );

        console.log(
          "User request finished:",
          userResponse.status
        );

        // -------------------------
        // Dashboard statistics
        // -------------------------
        const statsResponse = await fetch(
          `${API_URL}/api/dashboard/stats`,
          {
            credentials: "include",
          }
        );

        console.log(
          "Stats request finished:",
          statsResponse.status
        );

        // -------------------------
        // Campaigns
        // -------------------------
        const campaignsResponse = await fetch(
          `${API_URL}/api/campaigns`,
          {
            credentials: "include",
          }
        );

        console.log(
          "Campaigns request finished:",
          campaignsResponse.status
        );

        // Authentication and stats are required
        if (!userResponse.ok || !statsResponse.ok) {
          console.error(
            "Authentication or stats request failed"
          );

          window.location.href = "/";
          return;
        }

        // -------------------------
        // Parse user and stats
        // -------------------------
        const userData = await userResponse.json();
        const statsData = await statsResponse.json();

        console.log("User data:", userData);
        console.log("Dashboard stats:", statsData);

        setUser(userData.user);
        setStats(statsData.stats);

        // -------------------------
        // Parse campaigns
        // -------------------------
        if (campaignsResponse.ok) {
          const campaignsData =
            await campaignsResponse.json();

          console.log(
            "Campaigns data:",
            campaignsData
          );

          setCampaigns(
            campaignsData.campaigns || []
          );
        } else {
          console.error(
            "Campaigns request failed:",
            campaignsResponse.status
          );

          setCampaigns([]);
        }

        try {
          const slackResponse = await fetch(
            `${API_URL}/api/slack/connection`,
            { credentials: "include" }
          );
          if (slackResponse.ok) {
            const data = await slackResponse.json();
            const status: SlackConnectionStatus = {
              connected: Boolean(data.connected),
              teamName: data.teamName ?? null,
              notificationChannelId: data.notificationChannelId ?? null,
            };
            setSlackStatus(status);
            setSlackChannelId(status.notificationChannelId || "");
          }
        } catch {
          // Slack status is optional; it must not block the dashboard.
        }

        try {
          const [scheduledResponse, sentResponse] = await Promise.all([
            fetch(`${API_URL}/api/emails?view=scheduled`, {
              credentials: "include",
            }),
            fetch(`${API_URL}/api/emails?view=sent`, {
              credentials: "include",
            }),
          ]);
          if (!scheduledResponse.ok || !sentResponse.ok) {
            throw new Error("Failed to load email tables");
          }
          const [scheduledData, sentData] = await Promise.all([
            scheduledResponse.json(),
            sentResponse.json(),
          ]);
          setScheduledEmails(scheduledData.emails || []);
          setSentEmails(sentData.emails || []);
        } catch {
          setScheduledEmails([]);
          setSentEmails([]);
        } finally {
          setEmailTablesLoading(false);
        }
      } catch (error) {
        console.error(
          "Failed to load dashboard:",
          error
        );

        window.location.href = "/";
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, []);

  async function handleConnectSlack() {
    setSlackBusy(true);
    setSlackMessage("");
    try {
      const response = await fetch(`${API_URL}/api/slack/oauth`, {
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok || !data.url) {
        throw new Error(data.error || "Could not start Slack connection");
      }
      window.location.href = data.url;
    } catch (error) {
      setSlackMessage(
        error instanceof Error ? error.message : "Could not connect Slack"
      );
      setSlackBusy(false);
    }
  }

  async function handleSaveSlackChannel(event: FormEvent) {
    event.preventDefault();
    setSlackBusy(true);
    setSlackMessage("");
    try {
      const response = await fetch(`${API_URL}/api/slack/connection/channel`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: slackChannelId.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save channel");
      setSlackMessage("Slack notification channel saved.");
      setSlackStatus((current) =>
        current ? { ...current, notificationChannelId: slackChannelId.trim() } : current
      );
    } catch (error) {
      setSlackMessage(
        error instanceof Error ? error.message : "Could not save channel"
      );
    } finally {
      setSlackBusy(false);
    }
  }

  async function handleDisconnectSlack() {
    setSlackBusy(true);
    setSlackMessage("");
    try {
      const response = await fetch(`${API_URL}/api/slack/connection`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not disconnect Slack");
      setSlackStatus({
        connected: false,
        teamName: null,
        notificationChannelId: null,
      });
      setSlackChannelId("");
      setSlackMessage("Slack disconnected.");
    } catch (error) {
      setSlackMessage(
        error instanceof Error ? error.message : "Could not disconnect Slack"
      );
    } finally {
      setSlackBusy(false);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError("");
    try {
      const response = await fetch(`${API_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Logout failed. Please try again.");

      setUser(null);
      setStats({ campaigns: 0, scheduledEmails: 0, sentEmails: 0, failedEmails: 0 });
      setCampaigns([]);
      setScheduledEmails([]);
      setSentEmails([]);
      setSearchResults([]);
      setSlackStatus(null);
      setSlackChannelId("");
      window.location.href = "/";
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Logout failed");
      setLoggingOut(false);
    }
  }

  // -------------------------
  // Elasticsearch search
  // -------------------------
  async function handleSearch() {
    const query = searchQuery.trim();

    if (!query) {
      setSearchResults([]);
      setSearchError("");
      return;
    }

    setSearching(true);
    setSearchError("");

    try {
      const response = await fetch(
        `${API_URL}/api/emails/search?q=${encodeURIComponent(
          query
        )}`,
        {
          credentials: "include",
        }
      );

      const data = await response.json();

      console.log("Email search response:", data);

      if (!response.ok) {
        throw new Error(
          data.error || "Email search failed"
        );
      }

      setSearchResults(data.results || []);
    } catch (error) {
      console.error(
        "Email search failed:",
        error
      );

      setSearchError(
        error instanceof Error
          ? error.message
          : "Email search failed"
      );

      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  // -------------------------
  // Loading
  // -------------------------
  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black text-white">
        Loading...
      </main>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <main className="min-h-screen bg-black text-white">
      {process.env.NEXT_PUBLIC_DEMO_MODE === "true" && (
        <p className="border-b border-amber-500/20 bg-amber-500/10 px-6 py-2 text-center text-sm text-amber-300">
          Demo mode: emails are queued and processed, but not delivered.
        </p>
      )}

      {/* Header */}
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <h1 className="text-xl font-bold">
            ReachInbox
          </h1>

          <div className="flex items-center gap-3">
            {user.avatarUrl && (
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="h-9 w-9 rounded-full"
              />
            )}

            <div>
              <p className="text-sm font-medium">
                {user.name}
              </p>

              <p className="text-xs text-gray-400">
                {user.email}
              </p>
            </div>
            <button
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-gray-300 transition hover:bg-white/10 disabled:opacity-50"
            >
              {loggingOut ? "Logging out..." : "Logout"}
            </button>
          </div>
        </div>
        {logoutError && (
          <p className="mx-auto max-w-7xl px-6 pt-3 text-sm text-red-400">
            {logoutError}
          </p>
        )}
      </header>

      {/* Main */}
      <section className="mx-auto max-w-7xl px-6 py-12">
        {/* Welcome */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-3xl font-bold">
              Welcome back,{" "}
              {user.name.split(" ")[0]}
            </h2>

            <p className="mt-2 text-gray-400">
              Manage your email campaigns and
              scheduled messages.
            </p>
          </div>

          <a
            href="/campaigns/new"
            className="w-fit rounded-xl bg-white px-5 py-3 text-sm font-medium text-black transition hover:bg-gray-200"
          >
            + New Campaign
          </a>
        </div>

        {/* Stats */}
        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Campaigns"
            value={stats.campaigns}
          />

          <StatCard
            label="Scheduled Emails"
            value={stats.scheduledEmails}
          />

          <StatCard
            label="Emails Sent"
            value={stats.sentEmails}
          />

          <StatCard
            label="Failed Emails"
            value={stats.failedEmails}
          />
        </div>

        {/* Slack notifications */}
        <section className="mt-10 rounded-2xl border border-white/10 bg-white/[0.04] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-xl font-semibold">Slack notifications</h3>
              <p className="mt-1 text-sm text-gray-400">
                {slackStatus?.connected
                  ? `Connected${slackStatus.teamName ? ` to ${slackStatus.teamName}` : ""}.`
                  : "Connect Slack to receive hourly email limit alerts."}
              </p>
            </div>
            {slackStatus?.connected ? (
              <button
                onClick={handleDisconnectSlack}
                disabled={slackBusy}
                className="rounded-xl border border-white/15 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50"
              >
                {slackBusy ? "Please wait..." : "Disconnect Slack"}
              </button>
            ) : (
              <button
                onClick={handleConnectSlack}
                disabled={slackBusy}
                className="rounded-xl bg-white px-4 py-2 text-sm font-medium text-black hover:bg-gray-200 disabled:opacity-50"
              >
                {slackBusy ? "Connecting..." : "Connect Slack"}
              </button>
            )}
          </div>

          {slackStatus?.connected && (
            <form
              onSubmit={handleSaveSlackChannel}
              className="mt-5 flex flex-col gap-3 sm:flex-row"
            >
              <input
                value={slackChannelId}
                onChange={(event) => setSlackChannelId(event.target.value)}
                placeholder="Slack channel ID (for example, C012ABCDEF)"
                aria-label="Slack notification channel ID"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={slackBusy || !slackChannelId.trim()}
                className="rounded-xl border border-white/15 px-4 py-3 text-sm hover:bg-white/10 disabled:opacity-50"
              >
                Save channel
              </button>
            </form>
          )}
          <p className="mt-3 text-xs text-gray-500">
            Invite the ReachInbox Slack app to this channel before saving its ID.
          </p>
          {slackMessage && (
            <p className="mt-3 text-sm text-gray-300">{slackMessage}</p>
          )}
        </section>

        <EmailTable
          title="Scheduled Emails"
          emails={scheduledEmails}
          loading={emailTablesLoading}
          emptyMessage="No scheduled emails."
          timeLabel="Scheduled time"
          timeFor={(email) => email.scheduledAt}
        />

        <EmailTable
          title="Sent Emails"
          emails={sentEmails}
          loading={emailTablesLoading}
          emptyMessage="No sent or failed emails yet."
          timeLabel="Sent time"
          timeFor={(email) => email.sentAt}
        />

        {/* Email Search */}
        <div className="mt-12">
          <div className="mb-5">
            <h3 className="text-xl font-semibold">
              Search Emails
            </h3>

            <p className="mt-1 text-sm text-gray-500">
              Search recipients, subjects, and email
              content using Elasticsearch.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              type="text"
              value={searchQuery}
              onChange={(event) =>
                setSearchQuery(event.target.value)
              }
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  handleSearch();
                }
              }}
              placeholder="Search recipient, subject or message..."
              className="flex-1 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-sm text-white placeholder:text-gray-600 outline-none focus:border-white/30"
            />

            <button
              onClick={handleSearch}
              disabled={searching}
              className="rounded-xl bg-white px-6 py-3 text-sm font-medium text-black transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {searching
                ? "Searching..."
                : "Search"}
            </button>
          </div>

          {/* Search error */}
          {searchError && (
            <div className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">
              {searchError}
            </div>
          )}

          {/* Search results */}
          {searchResults.length > 0 && (
            <div className="mt-5 overflow-hidden rounded-2xl border border-white/10">
              <div className="divide-y divide-white/10">
                {searchResults.map((result) => {
                  const email = result._source;

                  return (
                    <div
                      key={result._id}
                      className="bg-white/[0.02] p-5 transition hover:bg-white/[0.04]"
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <p className="font-medium">
                            {email?.subject ||
                              "No subject"}
                          </p>

                          <StatusBadge
                            status={
                              email?.status ||
                              "UNKNOWN"
                            }
                          />
                        </div>

                        <p className="text-sm text-gray-400">
                          {email?.recipient ||
                            "Unknown recipient"}
                        </p>

                        {email?.body && (
                          <p className="line-clamp-2 text-sm text-gray-500">
                            {email.body}
                          </p>
                        )}

                        {email?.sentAt && (
                          <p className="text-xs text-gray-600">
                            Sent{" "}
                            {formatDate(email.sentAt)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* No results */}
          {searchQuery.trim() &&
            !searching &&
            !searchError &&
            searchResults.length === 0 && (
              <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
                <p className="text-sm text-gray-500">
                  No matching emails found.
                </p>
              </div>
            )}
        </div>

        {/* Recent Campaigns */}
        <div className="mt-12">
          <div className="mb-5">
            <h3 className="text-xl font-semibold">
              Recent Campaigns
            </h3>

            <p className="mt-1 text-sm text-gray-500">
              Your latest email campaigns
            </p>
          </div>

          {campaigns.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-10 text-center">
              <p className="text-gray-400">
                No campaigns found.
              </p>

              <a
                href="/campaigns/new"
                className="mt-4 inline-block text-sm text-white underline"
              >
                Create your first campaign
              </a>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/10">
              <div className="divide-y divide-white/10">
                {campaigns.map((campaign) => {
                  const emails =
                    campaign.emails || [];

                  const total = emails.length;

                  const sent = emails.filter(
                    (email) =>
                      email.status === "SENT"
                  ).length;

                  const failed = emails.filter(
                    (email) =>
                      email.status === "FAILED"
                  ).length;

                  const scheduled =
                    emails.filter(
                      (email) =>
                        email.status ===
                          "SCHEDULED" ||
                        email.status ===
                          "PROCESSING"
                    ).length;

                  return (
                    <div
                      key={campaign.id}
                      className="bg-white/[0.02] p-6 transition hover:bg-white/[0.04]"
                    >
                      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                        {/* Campaign details */}
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate text-base font-semibold">
                            {campaign.subject}
                          </h4>

                          <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                            {campaign.body}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-4 text-xs text-gray-500">
                            <span>
                              Created{" "}
                              {formatDate(
                                campaign.createdAt
                              )}
                            </span>

                            <span>
                              Start{" "}
                              {formatDate(
                                campaign.startTime
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Campaign statistics */}
                        <div className="grid grid-cols-4 gap-6 text-center">
                          <CampaignStat
                            label="Recipients"
                            value={total}
                          />

                          <CampaignStat
                            label="Sent"
                            value={sent}
                          />

                          <CampaignStat
                            label="Scheduled"
                            value={scheduled}
                          />

                          <CampaignStat
                            label="Failed"
                            value={failed}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function EmailTable({
  title,
  emails,
  loading,
  emptyMessage,
  timeLabel,
  timeFor,
}: {
  title: string;
  emails: EmailRow[];
  loading: boolean;
  emptyMessage: string;
  timeLabel: string;
  timeFor: (email: EmailRow) => string | null;
}) {
  return (
    <section className="mt-12">
      <h3 className="mb-4 text-xl font-semibold">{title}</h3>
      {loading ? (
        <div className="rounded-xl border border-white/10 p-6 text-sm text-gray-400">
          Loading {title.toLowerCase()}...
        </div>
      ) : emails.length === 0 ? (
        <div className="rounded-xl border border-white/10 p-6 text-sm text-gray-400">
          {emptyMessage}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-white/[0.04] text-gray-400">
              <tr>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">{timeLabel}</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {emails.map((email) => {
                const timestamp = timeFor(email);
                return (
                  <tr key={email.id}>
                    <td className="px-4 py-3">{email.recipient}</td>
                    <td className="max-w-sm truncate px-4 py-3">{email.subject}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {timestamp ? formatDate(timestamp) : "—"}
                    </td>
                    <td className="px-4 py-3">{email.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// -------------------------
// Dashboard stat card
// -------------------------
function StatCard({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
      <p className="text-sm text-gray-400">
        {label}
      </p>

      <p className="mt-2 text-3xl font-bold">
        {value}
      </p>
    </div>
  );
}

// -------------------------
// Campaign stat
// -------------------------
function CampaignStat({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div>
      <p className="text-xs text-gray-500">
        {label}
      </p>

      <p className="mt-1 text-lg font-semibold">
        {value}
      </p>
    </div>
  );
}

// -------------------------
// Search status badge
// -------------------------
function StatusBadge({
  status,
}: {
  status: string;
}) {
  return (
    <span className="w-fit rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs text-gray-300">
      {status}
    </span>
  );
}

// -------------------------
// Date formatter
// -------------------------
function formatDate(date: string) {
  return new Date(date).toLocaleString();
}
