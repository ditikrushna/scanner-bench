import {
  atom,
  Button,
  Callout,
  EmptyState,
  Heading,
  on,
  plugin,
  read,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Table,
  Text,
  type PanelContext,
  type TableRow
} from 'orca'
import type { ScanSelection, ScanSnapshot } from './protocol'

const snapshot = atom<ScanSnapshot | null>(null)
const selection = atom<ScanSelection>('auto')
const actionError = atom<string | null>(null)
const busy = atom(false)

async function probe(): Promise<void> {
  try {
    set(snapshot, await plugin.request('scan.probe'))
    set(actionError, null)
  } catch (error) {
    set(actionError, error instanceof Error ? error.message : 'Could not read scanner status.')
  }
}

async function start(next: ScanSelection): Promise<void> {
  set(busy, true)
  set(selection, next)
  try {
    set(snapshot, await plugin.request('scan.start', { selection: next }))
    set(actionError, null)
  } catch (error) {
    set(actionError, error instanceof Error ? error.message : 'Scan failed.')
  } finally {
    set(busy, false)
  }
}

async function openFinding(id: string): Promise<void> {
  try {
    await plugin.request('finding.open', { id })
    set(actionError, null)
  } catch (error) {
    set(actionError, error instanceof Error ? error.message : 'Could not open that file.')
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('scan.changed', (payload) => {
      set(snapshot, payload)
      if (payload.status !== 'running') set(busy, false)
    }),
    on('workspace.changed', () => {
      if (read(snapshot)?.status !== 'running') void probe()
    })
  )
  void probe()
}

export default function Panel() {
  const current = read(snapshot)
  const error = read(actionError) ?? current?.error ?? null
  const running = current?.status === 'running' || read(busy)
  const findings = current?.findings ?? []
  const missing = current?.tools.filter((tool) => !tool.installed) ?? []
  const scannerErrors = current?.scanners.filter((item) => item.status === 'error') ?? []
  const scannerWarnings = current?.scanners.filter((item) => item.warning) ?? []
  const incomplete = scannerErrors.length > 0 || scannerWarnings.length > 0
  const omitted = (current?.scanners ?? [])
    .map((item) => ({
      id: item.id,
      count: item.findingCount - findings.filter((finding) => finding.scanner === item.id).length
    }))
    .filter((item) => item.count > 0)
  const omittedDetail =
    omitted.length > 0
      ? ` (${omitted.map((item) => `${item.id}: ${item.count}`).join(', ')})`
      : ''
  const omittedHint =
    new Set(findings.map((finding) => finding.scanner)).size > 1
      ? ' Select one scanner to see more of its findings.'
      : ''

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading>Scanner bench</Heading>
        <Row gap="xs">
          <Button disabled={running} onPress={() => void start(read(selection))}>
            Scan
          </Button>
          <Button
            variant="ghost"
            icon="refresh"
            disabled={running}
            onPress={() => void start(current?.selection ?? read(selection))}
          >
            Refresh
          </Button>
        </Row>
      </Row>
      <Text muted size="sm">
        Scan the focused worktree with the scanners installed on this machine, then open the file
        that failed.
      </Text>
      {current?.worktree ? (
        <Text muted size="xs">
          {current.worktree.name}
          {current.worktree.branch ? ` · ${current.worktree.branch}` : ''}
        </Text>
      ) : null}
      <Select
        label="Scanner"
        value={read(selection)}
        disabled={running}
        options={[
          { value: 'auto', label: 'Auto' },
          { value: 'all', label: 'All installed' },
          { value: 'detect-secrets', label: 'detect-secrets' },
          { value: 'gitleaks', label: 'Gitleaks' },
          { value: 'bandit', label: 'Bandit' },
          { value: 'checkov', label: 'Checkov' }
        ]}
        onChange={(value) => set(selection, value as ScanSelection)}
      />
      {current ? (
        <Text muted size="xs">
          {current.tools
            .map((tool) => `${tool.label}${tool.installed ? '' : ' missing'}`)
            .join(' · ')}
        </Text>
      ) : (
        <Text muted>Checking installed scanners…</Text>
      )}
      {missing.length > 0 ? (
        <Callout tone="warning" title="Missing scanner">
          {missing.map((tool) => `${tool.label} is not installed.`).join(' ')}
        </Callout>
      ) : null}
      {error ? (
        <Callout tone="danger" title="Scan failed">
          {error}
        </Callout>
      ) : null}
      {scannerErrors.map((item) => (
        <Callout key={item.id} tone="danger" title={`${item.id} failed`}>
          {item.error ?? 'The scanner failed.'}
        </Callout>
      ))}
      {scannerWarnings.map((item) => (
        <Callout key={`${item.id}-warning`} tone="warning" title={`${item.id} scan is incomplete`}>
          {item.warning}
        </Callout>
      ))}
      {running ? <Spinner label="Scanning the focused worktree" /> : null}
      {current?.status === 'done' && findings.length === 0 && !error ? (
        <EmptyState
          icon={incomplete ? 'info' : 'check'}
          title={incomplete ? 'No findings in the completed scans' : 'No findings'}
          description={
            incomplete
              ? 'Part of this scan did not finish, so issues may be missing.'
              : 'The scanners that ran did not report issues in this worktree.'
          }
        />
      ) : null}
      {current?.status === 'idle' && findings.length === 0 && !running ? (
        <EmptyState
          icon="search"
          title="Ready to scan"
          description="Run Scan after an agent changes this branch, before commit or pull request."
        />
      ) : null}
      {findings.length > 0 ? (
        <Table
          label="Findings"
          maxHeight="lg"
          columns={[
            { key: 'scanner', label: 'Scanner', width: 'sm' },
            { key: 'severity', label: 'Severity', width: 'xs' },
            { key: 'rule', label: 'Rule', width: 'sm' },
            { key: 'file', label: 'File', minWidth: 'md' },
            { key: 'line', label: 'Line', width: 'xs', align: 'end' },
            { key: 'message', label: 'Message', hideBelow: 'md' }
          ]}
          rows={findings.map(
            (finding): TableRow => ({
              key: finding.id,
              cells: {
                scanner: finding.scanner,
                severity: finding.severity,
                rule: finding.rule,
                file: finding.file,
                line: finding.line ?? '—',
                message: finding.message
              }
            })
          )}
          onRowAction={(row) => void openFinding(row.key)}
        />
      ) : null}
      {current && current.truncated > 0 ? (
        <Text muted size="xs">
          {current.truncated} more findings omitted{omittedDetail}.{omittedHint}
        </Text>
      ) : null}
    </Stack>
  )
}
