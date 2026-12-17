// An area as people know it: its letter, and its Area text when it has one ("Area A ·
// Downstairs"). The names are read once (useLinked) and follow a staged rename.

export function useAreaName() {
  const linked = useLinked()
  return (n: number) => {
    const name = linked.value({ resource: 'areas', number: n, field: 'name' })
    return typeof name === 'string' && name.trim()
      ? `Area ${areaLetter(n)} · ${name.trim()}`
      : `Area ${areaLetter(n)}`
  }
}
