"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { EyeIcon, EyeOffIcon, LoaderCircleIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

import { BrandLockup } from "@/components/scholarverse/brand-lockup";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/scholarverse/theme-toggle";

type ScreenMode =
  | "signin"
  | "signup"
  | "verify"
  | "requestReset"
  | "resetCode"
  | "reset";

type AuthResponse = {
  error?: string;
  message?: string;
  passwordReset?: boolean;
  requiresVerification?: boolean;
  resetToken?: string;
};

export function AuthScreen({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<ScreenMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [manualResetToken, setManualResetToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const resetStatus = searchParams.get("insforge_status");
  const resetType = searchParams.get("insforge_type");
  const resetError = searchParams.get("insforge_error");
  const returnedResetToken = searchParams.get("token");
  const resetLinkReady =
    resetType === "reset_password" &&
    resetStatus === "ready" &&
    Boolean(returnedResetToken);
  const resetLinkError =
    resetType === "reset_password" && resetStatus === "error";
  const activeMode: ScreenMode = resetLinkReady
    ? "reset"
    : resetLinkError
      ? "signin"
      : mode;
  const activeResetToken = resetLinkReady
    ? (returnedResetToken ?? "")
    : manualResetToken;
  const activeNotice = resetLinkReady
    ? "Set a new password for your ScholarVerse account."
    : notice;
  const activeError =
    error ??
    (resetLinkError
      ? resetError ?? "This password reset link is invalid or expired."
      : null);

  const resetPasswordsMismatch = useMemo(
    () =>
      activeMode === "reset" &&
      Boolean(password && confirmPassword && password !== confirmPassword),
    [activeMode, confirmPassword, password],
  );

  async function submit(path: string, payload: Record<string, string>) {
    setIsSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as AuthResponse;

      if (!response.ok) {
        throw new Error(result.error || "Authentication failed.");
      }

      if (result.requiresVerification) {
        setMode("verify");
        setNotice("Check your email for the verification code.");
        return;
      }

      if (result.passwordReset) {
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
        setVerificationCode("");
        setManualResetToken("");
        setNotice(result.message ?? "Password updated. Sign in with your new password.");
        router.replace("/");
        return;
      }

      if (result.resetToken) {
        setManualResetToken(result.resetToken);
        setMode("reset");
        setVerificationCode("");
        setNotice(result.message ?? "Set your new password.");
        return;
      }

      if (result.message) {
        setNotice(result.message);
      }

      if (path === "/api/auth/forgot-password") {
        setMode("resetCode");
        return;
      }

      router.replace("/");
      router.refresh();
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Authentication failed.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-3 py-4 sm:px-5 sm:py-5 lg:px-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(77,168,218,0.12),transparent_32%),radial-gradient(circle_at_80%_20%,rgba(167,216,208,0.1),transparent_28%),linear-gradient(180deg,rgba(255,255,255,0.01),transparent_25%)]" />
      <div className="app-shell relative w-full max-w-[84rem] overflow-hidden rounded-[1.6rem] sm:rounded-[2rem]">
        <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[48%] border-r border-white/5 bg-[linear-gradient(180deg,rgba(167,216,208,0.06),rgba(13,17,23,0.04)_22%,transparent_55%)] xl:block" />
        <div className="absolute right-4 top-4 z-10 sm:right-5 sm:top-5">
          <ThemeToggle />
        </div>
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1.04fr)_minmax(25rem,0.96fr)]">
          <section className="relative border-b border-border/70 px-5 py-6 sm:px-7 sm:py-7 xl:border-r xl:border-b-0 xl:px-10 xl:py-10 2xl:px-12">
            <div className="max-w-[38rem] space-y-6 sm:space-y-7">
              <div className="space-y-4 sm:space-y-5">
                <div className="flex items-center gap-3">
                  <BrandLockup variant="auth" priority />
                  <span className="inline-flex rounded-full border border-border/80 bg-background/55 px-3 py-1 text-[0.58rem] font-medium uppercase tracking-[0.22em] text-muted-foreground sm:text-[0.64rem] sm:tracking-[0.24em]">
                    Research workspace
                  </span>
                </div>
                <div className="space-y-4">
                  <h1 className="font-[family:var(--font-heading)] text-[1.9rem] leading-[1.04] tracking-[-0.045em] text-foreground sm:text-[2.35rem] xl:text-[2.75rem]">
                    Serious research software for evidence-backed academic work.
                  </h1>
                  <p className="max-w-[34rem] text-[0.94rem] leading-7 text-muted-foreground sm:text-[0.98rem] sm:leading-8">
                    ScholarVerse keeps source retrieval, close reading, notes, and citation export inside one calm workspace built for researchers, not generic chat.
                  </p>
                </div>
              </div>

              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="subtle-panel hidden overflow-hidden rounded-[1.7rem] md:block"
              >
                <div className="border-b border-border/70 px-5 py-4">
                  <div className="label-muted">Research flow</div>
                  <p className="mt-2 max-w-[30rem] text-sm leading-7 text-muted-foreground">
                    Move from a question to grounded evidence, then into notes, annotations, and exportable research output.
                  </p>
                </div>
                <div className="grid gap-px bg-border/70 md:grid-cols-3">
                  {[
                    {
                      body: "Ask a focused question against the indexed corpus.",
                      step: "01",
                      title: "Frame the question",
                    },
                    {
                      body: "Inspect quotations, pages, and matched evidence before writing.",
                      step: "02",
                      title: "Trace the evidence",
                    },
                    {
                      body: "Store notes, annotations, and citations as a reusable research trail.",
                      step: "03",
                      title: "Build the output",
                    },
                  ].map((item) => (
                    <div key={item.step} className="bg-card px-5 py-5">
                      <div className="citation-face text-[0.68rem] uppercase tracking-[0.22em] text-secondary">
                        {item.step}
                      </div>
                      <div className="mt-3 font-medium text-foreground">{item.title}</div>
                      <p className="mt-2 text-sm leading-7 text-muted-foreground">
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>
              </motion.div>

              <div className="hidden gap-3 sm:grid-cols-3 lg:grid">
                {[
                  {
                    body: "Answers stay tied to actual indexed sources.",
                    title: "Grounded answers",
                  },
                  {
                    body: "One shared library, with admin-fed source control.",
                    title: "Shared corpus",
                  },
                  {
                    body: "Notes, annotations, and exports stay connected.",
                    title: "Research trail",
                  },
                ].map((item) => (
                  <div key={item.title} className="section-card rounded-[1.35rem] px-4 py-4 shadow-none">
                    <div className="label-muted">{item.title}</div>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="px-5 py-6 sm:px-7 sm:py-7 xl:px-10 xl:py-10 2xl:px-12">
            {!enabled ? (
              <p className="text-sm text-muted-foreground">
                InsForge is not configured in this environment yet.
              </p>
            ) : null}

            {enabled ? (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: 0.04 }}
                className="mx-auto max-w-[35rem] rounded-[1.7rem] border border-border/80 bg-card/82 p-4 shadow-[0_34px_80px_-54px_rgba(0,0,0,0.7)] backdrop-blur-xl sm:rounded-[1.9rem] sm:p-6 lg:p-7"
              >
                <div className="space-y-6">
                  <div className="space-y-2">
                    <div className="label-muted">Account access</div>
                    <div className="font-[family:var(--font-heading)] text-[1.7rem] leading-[1.04] tracking-[-0.04em] text-foreground sm:text-[1.9rem]">
                      Enter your research workspace
                    </div>
                    <p className="text-sm leading-7 text-muted-foreground">
                      Sign in to continue with ScholarVerse, or create a new account for the shared academic workspace.
                    </p>
                  </div>

                  <div className="subtle-panel flex gap-2 rounded-full p-1">
                    <Button
                      type="button"
                      variant={
                        activeMode === "signin" ||
                        activeMode === "verify" ||
                        activeMode === "requestReset" ||
                        activeMode === "resetCode" ||
                        activeMode === "reset"
                          ? "default"
                          : "ghost"
                      }
                      className="h-11 flex-1 rounded-full"
                      onClick={() => {
                        setMode("signin");
                        setError(null);
                        setNotice(null);
                      }}
                    >
                      Sign in
                    </Button>
                    <Button
                      type="button"
                      variant={activeMode === "signup" ? "default" : "ghost"}
                      className="h-11 flex-1 rounded-full"
                      onClick={() => {
                        setMode("signup");
                        setError(null);
                        setNotice(null);
                      }}
                    >
                      Sign up
                    </Button>
                  </div>

                  <FieldGroup className="space-y-5">
                  {activeMode === "signup" ? (
                    <Field>
                      <FieldLabel htmlFor="auth-name">Name</FieldLabel>
                      <FieldContent>
                        <Input
                          id="auth-name"
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                        />
                      </FieldContent>
                    </Field>
                  ) : null}

                  <Field>
                    <FieldLabel htmlFor="auth-email">Email</FieldLabel>
                    <FieldContent>
                      <Input
                        id="auth-email"
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                      />
                    </FieldContent>
                  </Field>

                  {activeMode === "verify" || activeMode === "resetCode" ? (
                    <Field>
                      <FieldLabel htmlFor="auth-code">
                        {activeMode === "resetCode" ? "Reset code" : "Verification code"}
                      </FieldLabel>
                      <FieldContent>
                        <Input
                          id="auth-code"
                          inputMode="numeric"
                          value={verificationCode}
                          onChange={(event) => setVerificationCode(event.target.value)}
                        />
                      </FieldContent>
                    </Field>
                  ) : activeMode === "requestReset" ? null : (
                    <Field>
                      <FieldLabel htmlFor="auth-password">
                        {activeMode === "reset" ? "New password" : "Password"}
                      </FieldLabel>
                      <FieldContent>
                        <div className="relative">
                          <Input
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            value={password}
                            className="pr-11"
                            onChange={(event) => setPassword(event.target.value)}
                          />
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full"
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            onClick={() => setShowPassword((current) => !current)}
                          >
                            {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                          </Button>
                        </div>
                      </FieldContent>
                    </Field>
                  )}

                  {activeMode === "reset" ? (
                    <Field>
                      <FieldLabel htmlFor="auth-confirm-password">
                        Confirm new password
                      </FieldLabel>
                      <FieldContent>
                        <div className="relative">
                          <Input
                            id="auth-confirm-password"
                            type={showConfirmPassword ? "text" : "password"}
                            value={confirmPassword}
                            className="pr-11"
                            onChange={(event) => setConfirmPassword(event.target.value)}
                          />
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full"
                            aria-label={
                              showConfirmPassword
                                ? "Hide password confirmation"
                                : "Show password confirmation"
                            }
                            onClick={() =>
                              setShowConfirmPassword((current) => !current)
                            }
                          >
                            {showConfirmPassword ? <EyeOffIcon /> : <EyeIcon />}
                          </Button>
                        </div>
                      </FieldContent>
                    </Field>
                  ) : null}
                  </FieldGroup>

                  {activeNotice ? (
                    <p className="rounded-2xl border border-cyan-400/15 bg-cyan-400/8 px-4 py-3 text-sm text-cyan-300/90">
                      {activeNotice}
                    </p>
                  ) : null}
                  {activeError ? (
                    <p className="rounded-2xl border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive">
                      {activeError}
                    </p>
                  ) : null}
                  {resetPasswordsMismatch ? (
                    <p className="rounded-2xl border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive">
                      The new password and confirmation do not match.
                    </p>
                  ) : null}

                  {activeMode === "verify" ? (
                    <Button
                      className="h-12 w-full rounded-full"
                      disabled={isSubmitting || !email || !password || !verificationCode}
                      onClick={() =>
                        void submit("/api/auth/verify-email", {
                          email,
                          otp: verificationCode,
                          password,
                        })
                      }
                    >
                      {isSubmitting ? (
                        <LoaderCircleIcon
                          data-icon="inline-start"
                          className="animate-spin"
                        />
                      ) : null}
                      Verify email
                    </Button>
                  ) : activeMode === "resetCode" ? (
                    <div className="space-y-3">
                      <Button
                        className="h-12 w-full rounded-full"
                        disabled={isSubmitting || !email || !verificationCode}
                        onClick={() =>
                          void submit("/api/auth/exchange-reset-password-token", {
                            code: verificationCode,
                            email,
                          })
                        }
                      >
                        {isSubmitting ? (
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : null}
                        Verify reset code
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full rounded-full"
                        onClick={() => {
                          setMode("requestReset");
                          setError(null);
                          setNotice("Need another code? I can send a fresh one.");
                          setVerificationCode("");
                        }}
                      >
                        Send another code
                      </Button>
                    </div>
                  ) : activeMode === "requestReset" ? (
                    <div className="space-y-3">
                      <Button
                        className="h-12 w-full rounded-full"
                        disabled={isSubmitting || !email}
                        onClick={() =>
                          void submit("/api/auth/forgot-password", {
                            email,
                          })
                        }
                      >
                        {isSubmitting ? (
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : null}
                        Send reset code
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full rounded-full"
                        onClick={() => {
                          setMode("signin");
                          setError(null);
                          setNotice(null);
                          setVerificationCode("");
                        }}
                      >
                        Back to sign in
                      </Button>
                    </div>
                  ) : activeMode === "reset" ? (
                    <div className="space-y-3">
                      <Button
                        className="h-12 w-full rounded-full"
                        disabled={
                          isSubmitting ||
                          !password ||
                          !confirmPassword ||
                          !activeResetToken ||
                          resetPasswordsMismatch
                        }
                        onClick={() =>
                          void submit("/api/auth/reset-password", {
                            newPassword: password,
                            token: activeResetToken,
                          })
                        }
                      >
                        {isSubmitting ? (
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : null}
                        Save new password
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full rounded-full"
                        onClick={() => {
                          setMode("signin");
                          setPassword("");
                          setConfirmPassword("");
                          setError(null);
                          setNotice(null);
                          router.replace("/");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <Button
                        className="h-12 w-full rounded-full"
                        disabled={
                          isSubmitting ||
                          !email ||
                          !password ||
                          (activeMode === "signup" && !name.trim())
                        }
                        onClick={() =>
                          void submit(
                            activeMode === "signin"
                              ? "/api/auth/sign-in"
                              : "/api/auth/sign-up",
                            {
                              email,
                              name,
                              password,
                            },
                          )
                        }
                      >
                        {isSubmitting ? (
                          <LoaderCircleIcon
                            data-icon="inline-start"
                            className="animate-spin"
                          />
                        ) : null}
                        {activeMode === "signin" ? "Sign in" : "Create account"}
                      </Button>
                      {activeMode === "signin" ? (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-auto rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              setMode("requestReset");
                              setError(null);
                              setNotice(
                                "Enter your email and I will send a password reset code.",
                              );
                            }}
                          >
                            Forgot password?
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </motion.div>
            ) : null}
          </section>
        </div>
      </div>
    </main>
  );
}
