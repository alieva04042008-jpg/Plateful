export function planningError(error) {
  const message = error?.message || ""
  if (["AbortError", "TimeoutError"].includes(error?.name))
    return "This is taking longer than expected. Please try again."
  if (/key.*(?:invalid|not enabled)|valid Gemini|Paste your Gemini/i.test(message))
    return "Meal planning is temporarily unavailable. Please try again later."
  if (/model|Gemini could not/i.test(message))
    return "Meal planning is temporarily unavailable. Please try again later."
  if (/limit.*reached|wait before generating/i.test(message))
    return "Please try again later, or browse our recipes."
  if (/cannot reach the spending target/i.test(message))
    return "This budget is too high for your choices. Lower it or add more cooking nights."
  if (/AI menu/i.test(message))
    return message.replace(/AI menu/gi, "meal plan").replace(/ Couldn’t match.+$/, " Try changing your budget or preferences.")
  if (/\bAI\b|replanning|oversized serving/i.test(message))
    return "We couldn’t create a plan with those choices. Adjust your preferences and try again."
  if (/\b(?:API|Gemini|JSON)\b/i.test(message) || error?.name === "SyntaxError")
    return "We couldn’t load your plan. Please try again."
  return message || "We couldn’t create your plan. Please try again."
}
