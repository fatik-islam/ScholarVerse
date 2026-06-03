import { createClient } from "@insforge/sdk";

import { publicEnv } from "@/lib/env";

export function createBrowserInsforgeClient() {
  if (!publicEnv.insforgeUrl || !publicEnv.insforgeAnonKey) {
    return null;
  }

  return createClient({
    anonKey: publicEnv.insforgeAnonKey,
    baseUrl: publicEnv.insforgeUrl,
  });
}

export function createServerInsforgeClient() {
  if (!publicEnv.insforgeUrl || !publicEnv.insforgeAnonKey) {
    return null;
  }

  return createClient({
    anonKey: publicEnv.insforgeAnonKey,
    baseUrl: publicEnv.insforgeUrl,
    isServerMode: true,
  });
}
