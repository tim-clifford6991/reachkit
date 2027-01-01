// What a Settings Server Function reads out of a form: here, because a `"use server"` module may export only async functions.

/** One field as a string; a missing or file-valued one reads as empty, and the engine refuses it like any other bad value. */
export function typed(form: FormData, field: string): string {
  const value = form.get(field);
  return typeof value === "string" ? value : "";
}

/** Every value posted under one name, trimmed, without the empty ones. */
export function entries(form: FormData, field: string): string[] {
  return form.getAll(field).map((value) => (typeof value === "string" ? value.trim() : "")).filter((value) => value !== "");
}
