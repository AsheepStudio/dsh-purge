// Keep this function self-contained and ES3-compatible: the WSH restart helper
// serializes the same predicate instead of maintaining a second weaker copy.
export function hostPromptKeepsInject(text) {
  var body = String(text || "");
  if (body.indexOf("system-prompt/assemble") < 0) return false;
  if (body.indexOf("You are an AI agent powered by DeepSeek Harness.") >= 0) return false;
  if (body.indexOf("[dsh-purge] complete prompt keeps waterfall inject") < 0
      && body.indexOf("[dsh-purge] complete prompt keeps inject") < 0) return false;
  // Stale markers must not override live branches that still discard sections.
  if (/transformed\.sections\s*:\s*\[\s*completeSection\s*\]/.test(body)) return false;
  if (/presentation\.sections\s*=\s*\[\s*completeSection\s*\]/.test(body)) return false;
  if (/\bpresentation\s*=/.test(body) || body.indexOf("systemUpdates") >= 0) {
    var normalized = body.replace(/[ \t\r\n]+/g, " ");
    return normalized.indexOf("if (completeSection !== void 0) { const dshPurgeComplete = { ...completeSection }; presentation.sections = [...presentation.sections.filter((section) => section.name !== dshPurgeComplete.name), dshPurgeComplete].sort(comparePromptSections);") >= 0
      && normalized.indexOf("presentation.contexts = transformed.contexts.filter((entry) => requiredNames.has(entry.name));") >= 0;
  }
  return true;
}
