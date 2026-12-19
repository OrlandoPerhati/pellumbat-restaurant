import { availabilityForDate, cleanString, errorResponse, isValidIsoDate, jsonResponse } from "../_shared.js";

export async function onRequestGet({ request, env }) {
  const date = cleanString(new URL(request.url).searchParams.get("date"));
  if (!isValidIsoDate(date)) return errorResponse(400, "invalid_date", "A valid date (YYYY-MM-DD) is required.");
  return jsonResponse({ slots: await availabilityForDate(date, env) });
}
