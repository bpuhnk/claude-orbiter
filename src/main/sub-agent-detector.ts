import { EventEmitter } from 'events'
import type {
  CLIEvent,
  CLIAssistantEvent,
  CLITaskStartedEvent,
  CLITaskNotificationEvent,
  SubAgentInfo,
  ToolUseBlock
} from '../shared/types'

export class SubAgentDetector extends EventEmitter {
  // Track pending Agent tool_use IDs that haven't been matched to task_started yet
  private pendingAgentToolUses = new Map<string, { description: string; prompt: string }>()
  // Track active sub-agents by task_id
  private activeSubAgents = new Map<string, { toolUseId: string; taskId: string }>()

  processEvent(processId: string, event: CLIEvent): void {
    if (event.type === 'assistant') {
      this.handleAssistantEvent(event)
    } else if (event.type === 'system' && 'subtype' in event) {
      const subtype = (event as { subtype: string }).subtype
      console.log(`[SubAgentDetector] system event subtype: ${subtype}`)
      if (subtype === 'task_started') {
        this.handleTaskStarted(processId, event as CLITaskStartedEvent)
      } else if (subtype === 'task_notification') {
        console.log(`[SubAgentDetector] task_notification:`, JSON.stringify(event).substring(0, 200))
        this.handleTaskNotification(event as CLITaskNotificationEvent)
      }
    }
  }

  private handleAssistantEvent(event: CLIAssistantEvent): void {
    // Only look at root-level assistant messages for Agent tool_use
    if (event.parent_tool_use_id !== null) return

    for (const block of event.message.content) {
      if (block.type === 'tool_use' && block.name === 'Agent') {
        const toolUse = block as ToolUseBlock
        this.pendingAgentToolUses.set(toolUse.id, {
          description: (toolUse.input.description as string) || 'Sub-agent',
          prompt: (toolUse.input.prompt as string) || ''
        })
      }
    }
  }

  private handleTaskStarted(processId: string, event: CLITaskStartedEvent): void {
    const pending = this.pendingAgentToolUses.get(event.tool_use_id)
    if (pending) {
      this.pendingAgentToolUses.delete(event.tool_use_id)
    }

    this.activeSubAgents.set(event.task_id, {
      toolUseId: event.tool_use_id,
      taskId: event.task_id
    })

    const info: SubAgentInfo = {
      taskId: event.task_id,
      toolUseId: event.tool_use_id,
      description: pending?.description || event.description,
      prompt: pending?.prompt || event.prompt,
      parentProcessId: processId
    }

    this.emit('sub-agent-spawned', info)
  }

  private handleTaskNotification(event: CLITaskNotificationEvent): void {
    console.log(`[SubAgentDetector] Looking for task_id=${event.task_id} in activeSubAgents: [${Array.from(this.activeSubAgents.keys()).join(', ')}]`)
    const subAgent = this.activeSubAgents.get(event.task_id)
    if (subAgent) {
      console.log(`[SubAgentDetector] Found! Emitting sub-agent-completed for toolUseId=${subAgent.toolUseId}`)
      this.emit('sub-agent-completed', {
        taskId: event.task_id,
        toolUseId: event.tool_use_id,
        status: event.status,
        summary: event.summary
      })
      this.activeSubAgents.delete(event.task_id)
    }
  }

  isSubAgentEvent(event: CLIEvent): boolean {
    if ('parent_tool_use_id' in event && event.parent_tool_use_id !== null) {
      return true
    }
    return false
  }

  getSubAgentToolUseId(event: CLIEvent): string | null {
    if ('parent_tool_use_id' in event) {
      return (event as { parent_tool_use_id: string | null }).parent_tool_use_id
    }
    return null
  }
}
