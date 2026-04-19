// ─── Cost Estimator ───
// Model pricing + heuristic token/time estimates for orchestrator strategy review.

import type {
  ExecutionStrategy,
  CostEstimate,
  CostRange,
  TimeEstimate,
  CostBreakdownEntry,
  RecoveryStrategy,
  StrategyPhase,
  AgentManifest,
} from '../../../shared/orchestrator-types'

// Pricing per million tokens (USD) — input / output
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'claude-opus-4-6': { input: 15, output: 75 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-4-5-20251001': { input: 0.80, output: 4 },
}

export function getPrice(model: string): { input: number; output: number } {
  // Match by prefix if exact key not found
  if (MODEL_PRICING[model]) return MODEL_PRICING[model]
  if (model.includes('opus')) return MODEL_PRICING['claude-opus-4-6']
  if (model.includes('sonnet')) return MODEL_PRICING['claude-sonnet-4-6']
  if (model.includes('haiku')) return MODEL_PRICING['claude-haiku-4-5-20251001']
  return MODEL_PRICING['claude-sonnet-4-6'] // default
}

export function tokenCost(model: string, inputTokens: number, outputTokens: number): number {
  const price = getPrice(model)
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000
}

// Heuristic: brain uses ~3 turns of ~4k input + ~2k output each
const BRAIN_TURNS = 3
const BRAIN_INPUT_PER_TURN = 4000
const BRAIN_OUTPUT_PER_TURN = 2000

// Heuristic: reviewer uses ~1 turn of ~8k input + ~1k output
const REVIEWER_INPUT = 8000
const REVIEWER_OUTPUT = 1000

// Heuristic: dev output is ~40% of total estimated tokens
const DEV_OUTPUT_RATIO = 0.4

// Rough per-phase time: 2-5 minutes for dev + 1 min for review
const MIN_PHASE_MINUTES = 2
const MAX_PHASE_MINUTES = 5
const REVIEW_MINUTES = 1

// Low multiplier: optimistic first-try success
const COST_LOW_MULTIPLIER = 0.8
// High multiplier: pessimistic with retries
const COST_HIGH_MULTIPLIER = 1.3
// Extra overhead per retry attempt (context duplication, fix instructions)
const RETRY_OVERHEAD_RATIO = 0.15

export function costRange(baseCost: number, maxRetries = 2): CostRange {
  return {
    low: baseCost * COST_LOW_MULTIPLIER,
    high: baseCost * COST_HIGH_MULTIPLIER + baseCost * RETRY_OVERHEAD_RATIO * maxRetries,
  }
}

export function sumCostRanges(...ranges: CostRange[]): CostRange {
  return ranges.reduce((acc, r) => ({ low: acc.low + r.low, high: acc.high + r.high }), { low: 0, high: 0 })
}

export function estimateCost(strategy: ExecutionStrategy): CostEstimate {
  return estimatePhaseCost(strategy.phases, strategy.agentManifest)
}

function estimatePhaseCost(phases: StrategyPhase[], agentManifest: AgentManifest): CostEstimate {
  const breakdown: CostBreakdownEntry[] = []

  // Brain cost (deterministic single invocation — no range)
  const brainInput = BRAIN_TURNS * BRAIN_INPUT_PER_TURN
  const brainOutput = BRAIN_TURNS * BRAIN_OUTPUT_PER_TURN
  const brainCost = tokenCost(agentManifest.brainModel, brainInput, brainOutput)
  breakdown.push({
    label: `Brain (${agentManifest.brainCount}x ${shortModel(agentManifest.brainModel)})`,
    model: agentManifest.brainModel,
    estimatedInputTokens: brainInput,
    estimatedOutputTokens: brainOutput,
    costRange: { low: brainCost, high: brainCost },
  })

  // Dev costs per phase (with sub-agent fan-out support)
  const devRanges: CostRange[] = []
  for (const phase of phases) {
    const maxRetries = phase.maxRetries ?? 2
    const subAgentCount = phase.subAgents?.length ?? 0
    if (subAgentCount > 0) {
      const perAgentTokens = Math.round((phase.estimatedTokens / subAgentCount) * 1.1)
      const outputTokens = Math.round(perAgentTokens * DEV_OUTPUT_RATIO)
      const inputTokens = perAgentTokens - outputTokens
      const perAgentCost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      const totalPhaseCost = perAgentCost * subAgentCount
      const range = costRange(totalPhaseCost, maxRetries)
      devRanges.push(range)
      breakdown.push({
        label: `Dev: ${phase.title} (${subAgentCount} agents)`,
        model: phase.agentModel,
        estimatedInputTokens: inputTokens * subAgentCount,
        estimatedOutputTokens: outputTokens * subAgentCount,
        costRange: range,
      })
    } else {
      const outputTokens = Math.round(phase.estimatedTokens * DEV_OUTPUT_RATIO)
      const inputTokens = phase.estimatedTokens - outputTokens
      const baseCost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      const range = costRange(baseCost, maxRetries)
      devRanges.push(range)
      breakdown.push({
        label: `Dev: ${phase.title}`,
        model: phase.agentModel,
        estimatedInputTokens: inputTokens,
        estimatedOutputTokens: outputTokens,
        costRange: range,
      })
    }
  }

  // Reviewer costs
  const baseReviewCost = phases.length * tokenCost(agentManifest.reviewModel, REVIEWER_INPUT, REVIEWER_OUTPUT)
  const reviewRange = costRange(baseReviewCost, 2)
  breakdown.push({
    label: `Reviewers (${agentManifest.reviewCount}x ${shortModel(agentManifest.reviewModel)})`,
    model: agentManifest.reviewModel,
    estimatedInputTokens: REVIEWER_INPUT * phases.length,
    estimatedOutputTokens: REVIEWER_OUTPUT * phases.length,
    costRange: reviewRange,
  })

  const devCostRange = sumCostRanges(...devRanges)
  const totalCostRange = sumCostRanges({ low: brainCost, high: brainCost }, devCostRange, reviewRange)

  return {
    brainCostUsd: brainCost,
    devCostRange,
    reviewCostRange: reviewRange,
    totalCostRange,
    breakdown,
  }
}

export function estimateTime(strategy: ExecutionStrategy): TimeEstimate {
  const { parallelGroups, phases } = strategy

  const groupEstimates = parallelGroups.map((group) => {
    const groupPhases = group.phaseIds.map((id) => phases.find((p) => p.id === id)).filter(Boolean)
    // Time is the max within a parallel group (they run concurrently)
    const maxPhaseMinutes = groupPhases.reduce((max, p) => {
      const complexity = (p!.estimatedTokens / 50000) // normalize to ~1 for typical phase
      const devTime = MIN_PHASE_MINUTES + complexity * (MAX_PHASE_MINUTES - MIN_PHASE_MINUTES)
      return Math.max(max, devTime + REVIEW_MINUTES)
    }, 0)
    return { groupIndex: group.groupIndex, estimatedMinutes: Math.round(maxPhaseMinutes) }
  })

  // Total time is sum of sequential groups
  const totalMinutes = groupEstimates.reduce((sum, g) => sum + g.estimatedMinutes, 0)

  return { estimatedMinutes: totalMinutes, parallelGroupEstimates: groupEstimates }
}

/** Estimate cost for a monolith strategy by summing sub-plan costs. Shares parent brain. */
export function estimateMonolithCost(strategy: ExecutionStrategy): CostEstimate {
  if (!strategy.subPlans || strategy.subPlans.length === 0) {
    return estimateCost(strategy)
  }

  const breakdown: CostBreakdownEntry[] = []
  const { agentManifest } = strategy

  // Single shared brain cost (not per sub-plan)
  const brainInput = BRAIN_TURNS * BRAIN_INPUT_PER_TURN
  const brainOutput = BRAIN_TURNS * BRAIN_OUTPUT_PER_TURN
  const brainCost = tokenCost(agentManifest.brainModel, brainInput, brainOutput)
  breakdown.push({
    label: `Brain (shared, ${shortModel(agentManifest.brainModel)})`,
    model: agentManifest.brainModel,
    estimatedInputTokens: brainInput,
    estimatedOutputTokens: brainOutput,
    costRange: { low: brainCost, high: brainCost },
  })

  const devRanges: CostRange[] = []
  const reviewRanges: CostRange[] = []

  for (const subPlan of strategy.subPlans) {
    const subDevRanges: CostRange[] = []
    for (const phase of subPlan.phases) {
      const outputTokens = Math.round(phase.estimatedTokens * DEV_OUTPUT_RATIO)
      const inputTokens = phase.estimatedTokens - outputTokens
      const baseCost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      subDevRanges.push(costRange(baseCost, phase.maxRetries ?? 2))
    }
    const baseReviewCost = subPlan.phases.length * tokenCost(agentManifest.reviewModel, REVIEWER_INPUT, REVIEWER_OUTPUT)
    const subReviewRange = costRange(baseReviewCost, 2)
    reviewRanges.push(subReviewRange)

    const subPlanDevRange = sumCostRanges(...subDevRanges)
    devRanges.push(subPlanDevRange)

    breakdown.push({
      label: `Sub-plan: ${subPlan.title} (${subPlan.phases.length} phases)`,
      model: agentManifest.devModel,
      estimatedInputTokens: subPlan.phases.reduce((sum, p) => sum + Math.round(p.estimatedTokens * (1 - DEV_OUTPUT_RATIO)), 0),
      estimatedOutputTokens: subPlan.phases.reduce((sum, p) => sum + Math.round(p.estimatedTokens * DEV_OUTPUT_RATIO), 0),
      costRange: sumCostRanges(subPlanDevRange, subReviewRange),
    })
  }

  const devCostRange = sumCostRanges(...devRanges)
  const reviewCostRange = sumCostRanges(...reviewRanges)
  const totalCostRange = sumCostRanges({ low: brainCost, high: brainCost }, devCostRange, reviewCostRange)

  return {
    brainCostUsd: brainCost,
    devCostRange,
    reviewCostRange,
    totalCostRange,
    breakdown,
  }
}

/** Estimate cost for recovery phases only. Includes brain re-analysis turn. */
export function estimateRecoveryCost(
  recoveryPhases: StrategyPhase[],
  agentManifest: AgentManifest,
): CostEstimate {
  return estimatePhaseCost(recoveryPhases, agentManifest)
}

export function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model
}

// ─── Audit Cost Estimation ───

// Heuristic: ~3 tokens per line of code, ~4k tokens of findings JSON per partition
const TOKENS_PER_LINE = 3
const FINDINGS_OUTPUT_PER_PARTITION = 4000

export function estimateAuditCost(config: {
  scanModel: string
  partitionCount: number
  totalLines: number
}): { totalCostRange: CostRange; breakdown: CostBreakdownEntry[] } {
  const { scanModel, partitionCount, totalLines } = config
  const totalInputTokens = totalLines * TOKENS_PER_LINE
  const totalOutputTokens = partitionCount * FINDINGS_OUTPUT_PER_PARTITION
  const baseCost = tokenCost(scanModel, totalInputTokens, totalOutputTokens)

  const breakdown: CostBreakdownEntry[] = [{
    label: `Scan agents (${partitionCount}x ${shortModel(scanModel)})`,
    model: scanModel,
    estimatedInputTokens: totalInputTokens,
    estimatedOutputTokens: totalOutputTokens,
    costRange: { low: baseCost * 0.7, high: baseCost * 1.3 },
  }]

  return {
    totalCostRange: { low: baseCost * 0.7, high: baseCost * 1.3 },
    breakdown,
  }
}

// Per-finding remediation cost: severity-based heuristic token estimate
const REMEDIATION_TOKENS: Record<string, { low: number; high: number }> = {
  critical: { low: 10000, high: 30000 },
  high:     { low: 5000,  high: 15000 },
  medium:   { low: 3000,  high: 8000 },
  low:      { low: 1000,  high: 3000 },
  info:     { low: 500,   high: 1500 },
}

export function estimateFindingRemediationCost(severity: string, model: string): CostRange {
  const tokens = REMEDIATION_TOKENS[severity] || REMEDIATION_TOKENS.medium
  const price = getPrice(model)
  const inputRatio = 0.6
  return {
    low: tokenCost(model, tokens.low * inputRatio, tokens.low * (1 - inputRatio)),
    high: tokenCost(model, tokens.high * inputRatio, tokens.high * (1 - inputRatio)),
  }
}
