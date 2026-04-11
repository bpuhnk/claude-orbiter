// ─── Cost Estimator ───
// Model pricing + heuristic token/time estimates for orchestrator strategy review.

import type { ExecutionStrategy, CostEstimate, TimeEstimate, CostBreakdownEntry } from '../../../shared/orchestrator-types'

// Pricing per million tokens (USD) — input / output
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'claude-opus-4-6': { input: 15, output: 75 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-haiku-4-5-20251001': { input: 0.80, output: 4 },
}

function getPrice(model: string): { input: number; output: number } {
  // Match by prefix if exact key not found
  if (MODEL_PRICING[model]) return MODEL_PRICING[model]
  if (model.includes('opus')) return MODEL_PRICING['claude-opus-4-6']
  if (model.includes('sonnet')) return MODEL_PRICING['claude-sonnet-4-6']
  if (model.includes('haiku')) return MODEL_PRICING['claude-haiku-4-5-20251001']
  return MODEL_PRICING['claude-sonnet-4-6'] // default
}

function tokenCost(model: string, inputTokens: number, outputTokens: number): number {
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

export function estimateCost(strategy: ExecutionStrategy): CostEstimate {
  const breakdown: CostBreakdownEntry[] = []
  const { agentManifest, phases } = strategy

  // Brain cost
  const brainInput = BRAIN_TURNS * BRAIN_INPUT_PER_TURN
  const brainOutput = BRAIN_TURNS * BRAIN_OUTPUT_PER_TURN
  const brainCost = tokenCost(agentManifest.brainModel, brainInput, brainOutput)
  breakdown.push({
    label: `Brain (${agentManifest.brainCount}x ${shortModel(agentManifest.brainModel)})`,
    model: agentManifest.brainModel,
    estimatedInputTokens: brainInput,
    estimatedOutputTokens: brainOutput,
    costUsd: brainCost,
  })

  // Dev costs per phase (with sub-agent fan-out support)
  let totalDevCost = 0
  for (const phase of phases) {
    const subAgentCount = phase.subAgents?.length ?? 0
    if (subAgentCount > 0) {
      // Fan-out: distribute tokens across sub-agents with 1.1x overhead for context duplication
      const perAgentTokens = Math.round((phase.estimatedTokens / subAgentCount) * 1.1)
      const outputTokens = Math.round(perAgentTokens * DEV_OUTPUT_RATIO)
      const inputTokens = perAgentTokens - outputTokens
      const perAgentCost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      const totalPhaseCost = perAgentCost * subAgentCount
      totalDevCost += totalPhaseCost
      breakdown.push({
        label: `Dev: ${phase.title} (${subAgentCount} agents)`,
        model: phase.agentModel,
        estimatedInputTokens: inputTokens * subAgentCount,
        estimatedOutputTokens: outputTokens * subAgentCount,
        costUsd: totalPhaseCost,
      })
    } else {
      const outputTokens = Math.round(phase.estimatedTokens * DEV_OUTPUT_RATIO)
      const inputTokens = phase.estimatedTokens - outputTokens
      const cost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      totalDevCost += cost
      breakdown.push({
        label: `Dev: ${phase.title}`,
        model: phase.agentModel,
        estimatedInputTokens: inputTokens,
        estimatedOutputTokens: outputTokens,
        costUsd: cost,
      })
    }
  }

  // Reviewer costs
  const reviewCost = phases.length * tokenCost(agentManifest.reviewModel, REVIEWER_INPUT, REVIEWER_OUTPUT)
  breakdown.push({
    label: `Reviewers (${agentManifest.reviewCount}x ${shortModel(agentManifest.reviewModel)})`,
    model: agentManifest.reviewModel,
    estimatedInputTokens: REVIEWER_INPUT * phases.length,
    estimatedOutputTokens: REVIEWER_OUTPUT * phases.length,
    costUsd: reviewCost,
  })

  return {
    brainCostUsd: brainCost,
    devCostUsd: totalDevCost,
    reviewCostUsd: reviewCost,
    totalCostUsd: brainCost + totalDevCost + reviewCost,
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
    costUsd: brainCost,
  })

  let totalDevCost = 0
  let totalReviewCost = 0

  for (const subPlan of strategy.subPlans) {
    for (const phase of subPlan.phases) {
      const outputTokens = Math.round(phase.estimatedTokens * DEV_OUTPUT_RATIO)
      const inputTokens = phase.estimatedTokens - outputTokens
      const cost = tokenCost(phase.agentModel, inputTokens, outputTokens)
      totalDevCost += cost
    }
    const reviewCost = subPlan.phases.length * tokenCost(agentManifest.reviewModel, REVIEWER_INPUT, REVIEWER_OUTPUT)
    totalReviewCost += reviewCost

    breakdown.push({
      label: `Sub-plan: ${subPlan.title} (${subPlan.phases.length} phases)`,
      model: agentManifest.devModel,
      estimatedInputTokens: subPlan.phases.reduce((sum, p) => sum + Math.round(p.estimatedTokens * (1 - DEV_OUTPUT_RATIO)), 0),
      estimatedOutputTokens: subPlan.phases.reduce((sum, p) => sum + Math.round(p.estimatedTokens * DEV_OUTPUT_RATIO), 0),
      costUsd: subPlan.phases.reduce((sum, p) => {
        const out = Math.round(p.estimatedTokens * DEV_OUTPUT_RATIO)
        return sum + tokenCost(p.agentModel, p.estimatedTokens - out, out)
      }, 0) + reviewCost,
    })
  }

  return {
    brainCostUsd: brainCost,
    devCostUsd: totalDevCost,
    reviewCostUsd: totalReviewCost,
    totalCostUsd: brainCost + totalDevCost + totalReviewCost,
    breakdown,
  }
}

function shortModel(model: string): string {
  if (model.includes('opus')) return 'Opus'
  if (model.includes('sonnet')) return 'Sonnet'
  if (model.includes('haiku')) return 'Haiku'
  return model
}
