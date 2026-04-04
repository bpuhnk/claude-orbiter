import { type NodeProps } from '@xyflow/react'
import { useOrbiterStore } from '../../stores/orbiter-store'

/**
 * Wrapper that prevents a card component from rendering when its store data
 * has been deleted. This avoids React hooks violations — the inner component
 * never mounts with null data, so all its hooks run consistently.
 */
export function createSafeNode(
  Component: React.ComponentType<NodeProps>,
  existsSelector: (state: ReturnType<typeof useOrbiterStore.getState>, id: string) => boolean
): React.ComponentType<NodeProps> {
  function SafeNode(props: NodeProps) {
    const exists = useOrbiterStore((s) => existsSelector(s, props.id))
    if (!exists) return null
    return <Component {...props} />
  }
  SafeNode.displayName = `Safe(${Component.displayName || Component.name || 'Component'})`
  return SafeNode
}
