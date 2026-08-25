import "server-only";

type LogFields = Record<string, boolean | number | string | null | undefined>;

export function logEvent(level: "error" | "info" | "warn", event: string, fields: LogFields = {}) {
  const payload = JSON.stringify({
    event,
    level,
    service: "scholarverse-web",
    timestamp: new Date().toISOString(),
    ...fields,
  });

  if (level === "error") {
    console.error(payload);
  } else if (level === "warn") {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}
