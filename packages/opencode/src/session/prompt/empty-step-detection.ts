import type { MessageV2 } from "../message-v2"

/**
 * Empty / no-op tool-call detection.
 *
 * Detects two shapes of invalid assistant output:
 *
 *  (a) The step emitted one or more client (non-providerExecuted) tool parts,
 *      but EVERY such tool part has an empty/invalid input — no keys, or only
 *      keys whose values are null/undefined/empty-string/whitespace. The model
 *      "called a tool" but passed nothing actionable.
 *
 *  (b) The step produced NO client tool part at all AND no substantive text and
 *      no substantive reasoning — a fully empty terminal.
 *
 * A step that emits at least one tool part with real input, or any substantive
 * text/reasoning, is NOT empty — the model is making some kind of progress.
 *
 * Provider-executed tool parts (e.g. server-side web search) are ignored for
 * the "has a tool part" test: they are not client actions and their presence
 * does not mean the model issued an actionable call.
 */

/**
 * Is this assistant step an empty tool call?
 *
 * True iff the step emitted one or more client (non-providerExecuted) tool
 * parts AND every such tool part has an empty/invalid input — no keys, or
 * only keys whose values are null/undefined/empty-string/whitespace.
 *
 * A step with ANY tool part that has real input is NOT empty.
 * A step with no client tool part is NOT empty (empty terminals are allowed).
 * A step with substantive text or reasoning alongside a bad tool call is NOT
 * empty (the model is making some kind of progress).
 *
 *  (b) The step produced NO client tool part at all AND no substantive text and
 *      no substantive reasoning — a fully empty terminal. (This overlaps with
 *      classify's `invalid`/"empty output".)
 *
 * A step that emits at least one tool part with real input, or any substantive
 * text/reasoning, is NOT empty — the model is making some kind of progress.
 *
 * Provider-executed tool parts (e.g. server-side web search) are ignored for
 * the "has a tool part" test: they are not client actions and their presence
 * does not mean the model issued an actionable call.
 */
export function isEmptyStep(parts: readonly MessageV2.Part[]): boolean {
  const clientToolParts = parts.filter(
    (part): part is Extract<MessageV2.Part, { type: "tool" }> =>
      part.type === "tool" && !part.metadata?.providerExecuted,
  )

  // No client tool part → not an empty tool call. Empty terminals fall through
  // to natural turn end; this guard only targets the specific "called a tool
  // with no args" pathology.
  if (clientToolParts.length === 0) return false

  // Substantive text or reasoning alongside a bad tool call → model is making
  // progress, don't flag.
  const hasSubstantiveText = parts.some(
    (part) => part.type === "text" && !part.synthetic && !part.ignored && part.text.trim().length > 0,
  )
  if (hasSubstantiveText) return false
  const hasSubstantiveReasoning = parts.some(
    (part) => part.type === "reasoning" && part.text.trim().length > 0,
  )
  if (hasSubstantiveReasoning) return false

  // Every client tool part must have empty input.
  return clientToolParts.every((part) => isEmptyInput(part.state.input))
}

/**
 * An input object counts as empty when it has no (non-meta) keys, or every
 * value is null/undefined/empty-string/whitespace-only. Keys prefixed with
 * "_" (harness bookkeeping like _meta) are excluded from the check.
 * Nested objects/arrays with any content count as non-empty (the model
 * passed *something*).
 */
export function isEmptyInput(input: Record<string, unknown> | undefined | null): boolean {
  if (input === undefined || input === null) return true
  // Filter out meta/underscore-prefixed fields — they are harness
  // bookkeeping, not actionable tool arguments.
  const keys = Object.keys(input).filter((k) => !k.startsWith("_"))
  if (keys.length === 0) return true
  return keys.every((k) => isEmptyValue(input[k]))
}

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === "string") return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length === 0
  // number / boolean → the model passed a real value.
  return false
}
