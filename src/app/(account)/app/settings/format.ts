/** A time zone as its place with the stored identifier beside it, "London · Europe/London"; a single-segment one, `UTC`, stands alone. */
export function zoneLabel(zone: string): string {
  const place = zone.slice(zone.lastIndexOf("/") + 1).replaceAll("_", " ");
  return place === zone ? zone : `${place} · ${zone}`;
}
