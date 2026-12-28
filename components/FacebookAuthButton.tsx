"use client";

import { useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import { FaFacebook, FaSpinner } from "react-icons/fa";

interface FacebookAuthButtonProps {
  callbackUrl?: string;
  label?: string;
}

export default function FacebookAuthButton({
  callbackUrl = "/",
  label = "Continue with Facebook",
}: FacebookAuthButtonProps) {
  const [loading, setLoading] = useState(false);
  const [configError, setConfigError] = useState("");

  const handleFacebookSignIn = async () => {
    if (loading) return;
    setLoading(true);
    setConfigError("");

    try {
      const providers = await getProviders();
      if (!providers?.facebook) {
        setConfigError(
          "Facebook Login is not configured yet. Add FACEBOOK_CLIENT_ID and FACEBOOK_CLIENT_SECRET to your .env file and restart the dev server."
        );
        setLoading(false);
        return;
      }

      await signIn("facebook", { callbackUrl });
    } catch {
      setConfigError("Could not start Facebook Login. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={handleFacebookSignIn}
        disabled={loading}
        aria-label={label}
        className="w-full py-3 px-4 bg-white dark:bg-[#15221a] border border-gray-300 dark:border-emerald-800/70 rounded-xl font-semibold text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-[#1c2d22] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary transition-all shadow-sm hover:shadow flex items-center justify-center gap-3 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {loading ? (
          <FaSpinner className="w-4 h-4 animate-spin text-[#1877F2]" aria-hidden="true" />
        ) : (
          <FaFacebook className="w-5 h-5 shrink-0 text-[#1877F2]" aria-hidden="true" />
        )}
        <span>{loading ? "Connecting to Facebook..." : label}</span>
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
