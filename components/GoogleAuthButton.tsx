"use client";

import { useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import { FaSpinner } from "react-icons/fa";

interface GoogleAuthButtonProps {
  callbackUrl?: string;
  label?: string;
}

export default function GoogleAuthButton({
  callbackUrl = "/",
  label = "Continue with Google",
}: GoogleAuthButtonProps) {
  const [loading, setLoading] = useState(false);
  const [configError, setConfigError] = useState("");

  const handleGoogleSignIn = async () => {
    if (loading) return;
    setLoading(true);
    setConfigError("");

    try {
      const providers = await getProviders();
      if (!providers?.google) {
        setConfigError(
          "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your .env file and restart the dev server."
        );
        setLoading(false);
        return;
      }

      await signIn("google", { callbackUrl });
    } catch {
      setConfigError("Could not start Google Sign-In. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading}
        aria-label={label}
        className="w-full py-3 px-4 bg-white dark:bg-[#15221a] border border-gray-300 dark:border-emerald-800/70 rounded-xl font-semibold text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-[#1c2d22] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary transition-all shadow-sm hover:shadow flex items-center justify-center gap-3 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {loading ? (
          <FaSpinner className="w-4 h-4 animate-spin text-brand-secondary" aria-hidden="true" />
        ) : (
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            />
          </svg>
        )}
        <span>{loading ? "Connecting to Google..." : label}</span>
      </button>

      {configError && (
        <p
          role="alert"
          className="mt-2.5 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs text-center leading-relaxed"
        >
          {configError}
        </p>
      )}
    </div>
  );
}
