const publicInsforgeUrl = process.env.NEXT_PUBLIC_INSFORGE_URL ?? "";
const publicInsforgeAnonKey = process.env.NEXT_PUBLIC_INSFORGE_ANON_KEY ?? "";
export const canonicalAppUrl = "https://scholarverse.syedfatikislam.com";
const publicAppUrl =
  process.env.NEXT_PUBLIC_APP_URL ??
  (process.env.NODE_ENV === "production"
    ? canonicalAppUrl
    : "http://localhost:3000");

export const publicEnv = {
  insforgeUrl: publicInsforgeUrl,
  insforgeAnonKey: publicInsforgeAnonKey,
  appUrl: publicAppUrl,
};

export const featureFlags = {
  demoMode: !(publicInsforgeUrl && publicInsforgeAnonKey),
  appUrl: publicAppUrl,
};
