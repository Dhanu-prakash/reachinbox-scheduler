"use client";

import { FormEvent, useEffect, useState } from "react";
import {
  mergeRecipientInputs,
  parseCsvEmails,
} from "../../../lib/recipientCsv";

type Sender = {
  id: string;
  email: string;
};

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

export default function NewCampaignPage() {
  const [senders, setSenders] = useState<Sender[]>([]);
  const [senderId, setSenderId] = useState("");

  const [recipients, setRecipients] = useState("");
  const [csvRecipients, setCsvRecipients] = useState<string[]>([]);
  const [csvError, setCsvError] = useState("");
  const [csvLoading, setCsvLoading] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const [startTime, setStartTime] = useState("");
  const [delayMs, setDelayMs] = useState("2000");
  const [hourlyLimit, setHourlyLimit] = useState("200");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const { uniqueValidEmails, invalidEmails } = mergeRecipientInputs(
    recipients,
    csvRecipients
  );

  useEffect(() => {
    async function loadSenders() {
      try {
        const response = await fetch(
          `${API_URL}/api/senders`,
          {
            credentials: "include",
          }
        );

        if (!response.ok) {
          throw new Error("Failed to load senders");
        }

        const data = await response.json();

        setSenders(data.senders || []);

        if (data.senders?.length > 0) {
          setSenderId(data.senders[0].id);
        }
      } catch (error) {
        console.error("Failed to load senders:", error);
        setError("Failed to load sender accounts.");
      } finally {
        setLoading(false);
      }
    }

    loadSenders();
  }, []);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setMessage("");
    setError("");

    if (!senderId) {
      setError("Please select a sender.");
      return;
    }

    if (!subject.trim()) {
      setError("Subject is required.");
      return;
    }

    if (!body.trim()) {
      setError("Message body is required.");
      return;
    }

    if (!startTime) {
      setError("Start time is required.");
      return;
    }

    if (csvError) {
      setError(csvError);
      return;
    }

    if (invalidEmails.length > 0) {
      setError("One or more recipient email addresses are invalid.");
      return;
    }

    const recipientList = uniqueValidEmails;

    if (recipientList.length === 0) {
      setError("Enter at least one recipient.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch(
        `${API_URL}/api/campaigns`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            senderId,
            subject: subject.trim(),
            body: body.trim(),
            recipients: recipientList,
            startTime: new Date(startTime).toISOString(),
            delayMs: Number(delayMs),
            hourlyLimit: Number(hourlyLimit),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Failed to schedule campaign"
        );
      }

      setMessage(
        data.message || "Campaign scheduled successfully."
      );

      // Reset form
      setSubject("");
      setBody("");
      setRecipients("");
      setCsvRecipients([]);
      setCsvError("");
      setStartTime("");
      setDelayMs("2000");
      setHourlyLimit("200");
    } catch (error) {
      console.error("Campaign creation failed:", error);

      setError(
        error instanceof Error
          ? error.message
          : "Failed to schedule campaign."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCsvUpload(file?: File) {
    setCsvRecipients([]);
    setCsvError("");
    if (!file) return;

    setCsvLoading(true);
    try {
      setCsvRecipients(parseCsvEmails(await file.text()));
    } catch (error) {
      setCsvError(
        error instanceof Error ? error.message : "Could not parse this CSV file."
      );
    } finally {
      setCsvLoading(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-black text-white">
        Loading...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-black text-white">
      {/* Header */}
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <a
            href="/dashboard"
            className="text-xl font-bold"
          >
            ReachInbox
          </a>

          <a
            href="/dashboard"
            className="text-sm text-gray-400 transition hover:text-white"
          >
            ← Dashboard
          </a>
        </div>
      </header>

      {/* Form */}
      <section className="mx-auto max-w-3xl px-6 py-12">
        <div className="mb-8">
          <h1 className="text-3xl font-bold">
            Create Campaign
          </h1>

          <p className="mt-2 text-gray-400">
            Schedule emails and control your sending rate.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-6"
        >
          {/* Sender */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Sender
            </label>

            {senders.length === 0 ? (
              <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-yellow-300">
                No sender accounts found. Add a sender
                before creating a campaign.
              </div>
            ) : (
              <select
                value={senderId}
                onChange={(event) =>
                  setSenderId(event.target.value)
                }
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white outline-none focus:border-white/30"
              >
                {senders.map((sender) => (
                  <option
                    key={sender.id}
                    value={sender.id}
                    className="bg-black"
                  >
                    {sender.email}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Recipients */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Recipients
            </label>

            <textarea
              value={recipients}
              onChange={(event) =>
                setRecipients(event.target.value)
              }
              placeholder={`recipient1@example.com
recipient2@example.com`}
              rows={5}
              className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white placeholder:text-gray-600 outline-none focus:border-white/30"
            />

            <p className="mt-2 text-xs text-gray-500">
              Enter one email per line or separate emails
              with commas.
            </p>
            <label className="mt-4 block text-sm font-medium">
              Upload CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => handleCsvUpload(event.target.files?.[0])}
                className="mt-2 block w-full text-sm text-gray-400 file:mr-4 file:rounded-lg file:border-0 file:bg-white file:px-4 file:py-2 file:font-medium file:text-black"
              />
            </label>
            <p className="mt-2 text-xs text-gray-500">
              CSV may contain one email per row or a column named email. The file is parsed in your browser and is not uploaded.
            </p>
            <p className="mt-2 text-sm text-gray-300" aria-live="polite">
              {csvLoading ? "Reading CSV..." : `${uniqueValidEmails.length} unique valid recipient(s)`}
            </p>
            {invalidEmails.length > 0 && (
              <p className="mt-2 text-sm text-red-400">
                {invalidEmails.length} invalid recipient address(es) need correction.
              </p>
            )}
            {csvError && (
              <p className="mt-2 text-sm text-red-400">{csvError}</p>
            )}
          </div>

          {/* Subject */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Subject
            </label>

            <input
              type="text"
              value={subject}
              onChange={(event) =>
                setSubject(event.target.value)
              }
              placeholder="Your email subject"
              className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white placeholder:text-gray-600 outline-none focus:border-white/30"
            />
          </div>

          {/* Body */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Message
            </label>

            <textarea
              value={body}
              onChange={(event) =>
                setBody(event.target.value)
              }
              placeholder="Write your email message..."
              rows={8}
              className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white placeholder:text-gray-600 outline-none focus:border-white/30"
            />
          </div>

          {/* Start time */}
          <div>
            <label className="mb-2 block text-sm font-medium">
              Start Time
            </label>

            <input
              type="datetime-local"
              value={startTime}
              onChange={(event) =>
                setStartTime(event.target.value)
              }
              className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white outline-none focus:border-white/30"
            />
          </div>

          {/* Rate controls */}
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-medium">
                Minimum Delay (ms)
              </label>

              <input
                type="number"
                min="100"
                value={delayMs}
                onChange={(event) =>
                  setDelayMs(event.target.value)
                }
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white outline-none focus:border-white/30"
              />

              <p className="mt-2 text-xs text-gray-500">
                Default: 2000ms between emails.
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">
                Hourly Limit
              </label>

              <input
                type="number"
                min="1"
                value={hourlyLimit}
                onChange={(event) =>
                  setHourlyLimit(event.target.value)
                }
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3 text-white outline-none focus:border-white/30"
              />

              <p className="mt-2 text-xs text-gray-500">
                Maximum emails allowed per hour.
              </p>
            </div>
          </div>

          {/* Messages */}
          {message && (
            <div className="rounded-xl border border-green-500/20 bg-green-500/10 p-4 text-sm text-green-400">
              {message}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">
              {error}
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={
              submitting || csvLoading || senders.length === 0
            }
            className="w-full rounded-xl bg-white px-5 py-3 font-medium text-black transition hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? "Scheduling..."
              : "Schedule Campaign"}
          </button>
        </form>
      </section>
    </main>
  );
}
