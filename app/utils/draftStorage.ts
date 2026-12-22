import type { Resource } from './types'
import type { Change } from '~/composables/useChanges'

// One schema per resource instance. Keep the original field definitions (including
// risk notices) even when a tab is reloaded against a newer version of the service.
interface SavedDrafts {
  resources: Resource[]
  changes: Array<Omit<Change, 'resource'> & { resource: number }>
}

export function packDrafts(changes: Change[]) {
  const resources = [
    ...new Set(changes.map(c => c.resource)),
  ]
  const saved: SavedDrafts = {
    resources,
    changes: changes.map(c => ({
      ...c,
      resource: resources.indexOf(c.resource),
    })),
  }
  return JSON.stringify(saved)
}

export function unpackDrafts(text: string): Change[] {
  const saved: SavedDrafts | Change[] = JSON.parse(text)
  if (Array.isArray(saved)) {
    // In older tabs only merge identical definitions, even for the same resource key.
    const resources = new Map<string, Resource>()
    for (const c of saved) {
      const signature = JSON.stringify(c.resource)
      c.resource = resources.get(signature) ?? c.resource
      resources.set(signature, c.resource)
    }
    return saved
  }
  return saved.changes.map((c) => {
    const resource = saved.resources[c.resource]
    if (!resource)
      throw new Error('Missing settings for the saved draft')
    return { ...c, resource }
  })
}
