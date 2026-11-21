import { useId, useMemo, useState, type ReactNode } from 'react'
import { format, parseISO } from 'date-fns'
import { Bell, Download, ExternalLink, Info, List, Tag, TextCursorInput, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { AlertBanner } from '@/components/shared/alert-banner'
import { AddCardSlot, Shell, SkeletonHeader, SkeletonMetricCell } from '@/components/shared/card-skeletons'
import { PinnedPanel } from '@/components/shared/chart-panels'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { DateField, DateRangeField } from '@/components/shared/date-fields'
import {
  BUTTON_CANCEL,
  BUTTON_SAVE,
  FIELD_INPUT,
  FIELD_INVALID_INPUT,
  FormSection,
  ReadOnlyValue,
  SelectField,
} from '@/components/shared/dialog-form'
import { DocumentsField } from '@/components/shared/documents-field'
import { DocumentStatusChip } from '@/components/shared/document-status-chip'
import { EmptyState } from '@/components/shared/empty-state'
import { CardHeaderButton, EntityCard } from '@/components/shared/entity-card'
import { FieldRow } from '@/components/shared/field-row'
import { FilterField, FilterSelect } from '@/components/shared/filter-drawer'
import { MetricsBand, MetricsBandCell } from '@/components/shared/metrics-band'
import { PhoneField } from '@/components/shared/phone-field'
import { RequiredMark } from '@/components/shared/required-mark'
import { StatBar } from '@/components/shared/stat-bar'
import { StatusDot } from '@/components/shared/status-dot'
import { TABLE_EMPTY, TABLE_TD, TABLE_TH, TABLE_TR } from '@/components/shared/table-chrome'
import { Ribbon, RibbonButton, RibbonGroup } from '@/components/shared/ribbon'
import { TickSelect } from '@/components/shared/tick-select'
import { ToggleRow } from '@/components/shared/toggle-row'
import { PageTrail } from '@/components/shared/page-trail'
import { buildCardFilter, FilterMultiSelect } from '@/components/reports/chart-scaffolding'
import { AreaChartTemplate } from '@/components/charts/templates/area-chart'
import { DonutChartTemplate } from '@/components/charts/templates/donut-chart'
import { FunnelChartTemplate, type FunnelStage } from '@/components/charts/templates/funnel-chart'
import { HorizontalBarChartTemplate } from '@/components/charts/templates/horizontal-bar-chart'
import { LineChartTemplate } from '@/components/charts/templates/line-chart'
import { LineReferenceChartTemplate } from '@/components/charts/templates/line-reference-chart'
import { StackedAreaChartTemplate } from '@/components/charts/templates/stacked-area-chart'
import { StackedBarChartTemplate } from '@/components/charts/templates/stacked-bar-chart'
import { TimelineChartTemplate, type TimelineNode } from '@/components/charts/templates/timeline-chart'
import { SERIES } from '@/lib/chart-palette'
import { endToEndRate } from '@/lib/chart-math'
import { DOCUMENT_STATUSES } from '@/lib/document-types'
import { formatCurrencyCompact } from '@/lib/format'
import { CARD_GAP, CHIP, CHIP_TONE, PANEL_BUTTON } from '@/lib/ui-classes'
import { cn } from '@/lib/utils'

// Dev-only showcase: every shared field, card piece and chart template on
// sample data, so the design can be checked by eye in both themes. Every value
// here is made up.

// ── Sample data ─────────────────────────────────────────────────────────────
// Module constants, so the charts' pinned points (which close whenever their
// data changes identity) survive a re-render.

type DemandPoint = { month: string; region: string; required: number; fulfilled: number }
const DEMAND: DemandPoint[] = ['North', 'South'].flatMap((region, r) =>
  ['Jan 26', 'Feb 26', 'Mar 26', 'Apr 26', 'May 26', 'Jun 26', 'Jul 26', 'Aug 26'].map((month, i) => ({
    month,
    region,
    required: 8 + r * 3 + Math.round(4 * Math.sin(i / 2)) + i,
    fulfilled: 6 + r * 2 + Math.round(3 * Math.sin(i / 2)) + Math.floor(i * 0.7),
  })),
)

type BurnPoint = { month: string; incurred: number | null; planned: number | null }
const BURN_COSTS = [80, 95, 110, 120, 130, 140, 150, 160, 170, 160]
const BURN_NOW = 4
const BURN: BurnPoint[] = BURN_COSTS.map((_, i) => {
  const running = BURN_COSTS.slice(0, i + 1).reduce((sum, v) => sum + v, 0) * 1000
  // The current month sits in both halves so solid meets dashed.
  return {
    month: format(new Date(2026, i, 1), 'MMM yy'),
    incurred: i <= BURN_NOW ? running : null,
    planned: i >= BURN_NOW ? running : null,
  }
})

type CapacityPoint = { week: string; booked: number; free: number; over: number }
const CAPACITY: CapacityPoint[] = Array.from({ length: 14 }, (_, i) => {
  const booked = 6 + Math.round(3 * Math.sin(i / 3)) + (i > 9 ? 3 : 0)
  return {
    week: format(new Date(2026, 2, 2 + i * 7), 'd MMM yy'),
    booked: Math.min(booked, 10),
    free: Math.max(0, 10 - booked),
    over: Math.max(0, booked - 10),
  }
})

const HOURS_BY_WEEK = Array.from({ length: 10 }, (_, i) => ({
  weekStart: format(new Date(2026, 6, 6 + i * 7), 'yyyy-MM-dd'),
  billable: 120 + Math.round(30 * Math.sin(i / 2)),
  nonBillable: 30 + (i % 3) * 8,
}))

const HOURS_BY_PERSON = [
  { label: 'Thandi Mokoena', hours: 164 },
  { label: 'Pieter van Wyk', hours: 151 },
  { label: 'Aisha Patel', hours: 138 },
  { label: 'Sipho Ndlovu', hours: 120 },
  { label: 'Grace Okafor', hours: 96 },
  { label: 'Liam Botha', hours: 72 },
]

const WIN_LOSS = [
  { label: 'Cloud', won: 12, lost: 4 },
  { label: 'Security', won: 7, lost: 6 },
  { label: 'Data', won: 9, lost: 2 },
  { label: 'Network', won: 5, lost: 5 },
]

const FUNNEL: FunnelStage[] = [
  { label: 'Lead', value: 48, conversion: 62, details: [{ label: 'Value', value: formatCurrencyCompact(9_400_000, 'ZAR') }] },
  { label: 'Qualified', value: 30, conversion: 57, details: [{ label: 'Value', value: formatCurrencyCompact(6_100_000, 'ZAR') }] },
  { label: 'Proposal', value: 17, conversion: 53, details: [{ label: 'Value', value: formatCurrencyCompact(3_800_000, 'ZAR') }] },
  { label: 'Negotiation', value: 9, conversion: 67, details: [{ label: 'Value', value: formatCurrencyCompact(2_200_000, 'ZAR') }] },
  { label: 'Won', value: 6, details: [{ label: 'Value', value: formatCurrencyCompact(1_500_000, 'ZAR') }] },
]

// Ten slices, so the fold into "Other" past eight shows.
const INDUSTRY_MIX = [
  { label: 'Banking', value: 14 },
  { label: 'Mining', value: 9 },
  { label: 'Retail', value: 8 },
  { label: 'Telecoms', value: 7 },
  { label: 'Insurance', value: 6 },
  { label: 'Public Sector', value: 5 },
  { label: 'Healthcare', value: 4 },
  { label: 'Energy', value: 2 },
  { label: 'Logistics', value: 2 },
  { label: 'Education', value: 1 },
]

const TIMELINE: TimelineNode[] = [
  {
    id: 'g1',
    label: 'Northwind Bank',
    from: '2026-01-12',
    to: '2026-11-30',
    colorIndex: 0,
    cells: { role: '', sold: formatCurrencyCompact(2_400_000, 'ZAR') },
    children: [
      {
        id: 'g1-a',
        label: 'Thandi Mokoena',
        from: '2026-01-12',
        to: '2026-06-30',
        colorIndex: 0,
        details: [{ label: 'Progress', value: '100%' }],
        cells: { role: 'Senior Developer', sold: formatCurrencyCompact(1_100_000, 'ZAR') },
      },
      {
        id: 'g1-b',
        label: 'Pieter van Wyk',
        from: '2026-04-01',
        to: '2026-11-30',
        colorIndex: 0,
        tone: 'warning',
        details: [{ label: 'Progress', value: '50%' }],
        cells: { role: 'Architect', sold: formatCurrencyCompact(900_000, 'ZAR') },
      },
      {
        id: 'g1-c',
        label: 'Unassigned Item',
        from: '2026-07-01',
        to: '2026-10-31',
        tone: 'negative',
        cells: { role: 'Analyst', sold: formatCurrencyCompact(400_000, 'ZAR') },
      },
    ],
  },
  {
    id: 'g2',
    label: 'Contoso Mining',
    from: '2025-10-01',
    to: '2026-08-15',
    colorIndex: 1,
    cells: { role: '', sold: formatCurrencyCompact(1_300_000, 'ZAR') },
    children: [
      {
        id: 'g2-a',
        label: 'Aisha Patel',
        from: '2025-10-01',
        to: '2026-03-31',
        colorIndex: 1,
        tone: 'muted',
        details: [{ label: 'Progress', value: '80%' }],
        cells: { role: 'Project Manager', sold: formatCurrencyCompact(700_000, 'ZAR') },
      },
      {
        id: 'g2-b',
        label: 'Sipho Ndlovu',
        from: '2026-02-01',
        to: '2026-08-15',
        colorIndex: 1,
        details: [{ label: 'Progress', value: '100%' }],
        cells: { role: 'Developer', sold: formatCurrencyCompact(600_000, 'ZAR') },
      },
    ],
  },
]

const SHOWCASE_PAGES = [
  { page: 'one', label: 'User Details' },
  { page: 'two', label: 'Teams and Access' },
] as const
const REGION_OPTIONS = [
  { value: 'North', label: 'North' },
  { value: 'South', label: 'South' },
]
const SEVERITIES = ['Low', 'Medium', 'High', 'Critical']

// ── Layout ──────────────────────────────────────────────────────────────────

// A captioned group, in the app's eyebrow voice with the rule running out.
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h2 className="text-eyebrow leading-none tracking-wide text-muted-foreground uppercase">{title}</h2>
        <span className="h-px flex-1 bg-border" />
      </div>
      {children}
    </section>
  )
}

// A chart needs a box with a height: the dashboard grid gives its cards one.
function ChartSlot({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return <div className={cn('h-80', wide && 'h-96 lg:col-span-2')}>{children}</div>
}

const CHART_GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-2'

export default function DevShowcaseRoute() {
  return (
    <div className="flex flex-col gap-10 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-page-heading font-normal">Design Showcase</h1>
        <p className="text-body text-muted-foreground">
          Every retained field, card and chart template with sample data. Development builds only.
        </p>
      </div>
      <ChartsSection />
      <FieldsSection />
      <CardsSection />
      <TableSection />
      <RibbonSection />
      <ButtonsSection />
      <FeedbackSection />
    </div>
  )
}

// ── Charts ──────────────────────────────────────────────────────────────────

function ChartsSection() {
  // A card filter wired the way a real chart wires one: a draft in the popover,
  // committed on Apply, reset by the lit icon.
  const [region, setRegion] = useState('')
  const demandFilter = buildCardFilter({
    active: region !== '',
    value: { region },
    dims: ['region'],
    dimFields: { region: ['region'] },
    empty: { region: '' },
    render: (draft, setDraft) => (
      <FilterSelect
        label="Region"
        value={draft.region}
        onValueChange={(next) => setDraft({ region: next })}
        options={REGION_OPTIONS}
        allLabel="All Regions"
      />
    ),
    onApply: (draft) => setRegion(draft.region),
    onReset: () => setRegion(''),
  })
  const demand = useMemo(() => {
    const rows = region ? DEMAND.filter((d) => d.region === region) : DEMAND
    const byMonth = new Map<string, { month: string; required: number; fulfilled: number }>()
    for (const row of rows) {
      const point = byMonth.get(row.month) ?? { month: row.month, required: 0, fulfilled: 0 }
      point.required += row.required
      point.fulfilled += row.fulfilled
      byMonth.set(row.month, point)
    }
    return [...byMonth.values()]
  }, [region])

  const leadToWon = endToEndRate(FUNNEL.flatMap((s) => (s.conversion != null ? [s.conversion] : [])))

  return (
    <Section title="Chart Templates">
      <div className={CHART_GRID}>
        <ChartSlot>
          <LineChartTemplate
            title="Line"
            subtitle="Two series over months. Click a point to pin it; the filter icon narrows by region."
            filter={demandFilter}
            data={demand}
            xKey="month"
            series={[
              { key: 'required', label: 'Required', color: SERIES.primary },
              { key: 'fulfilled', label: 'Fulfilled', color: SERIES.success },
            ]}
            tooltipFooter={(p) => (
              <div className="flex items-baseline justify-between gap-6">
                <span className="text-muted-foreground">Gap</span>
                <span className={cn('tabular-nums', p.required > p.fulfilled && 'text-chart-negative')}>
                  {p.required - p.fulfilled}
                </span>
              </div>
            )}
            renderPinned={(p, close) => (
              <PinnedPanel
                className="w-[260px]"
                onClose={close}
                title={
                  <>
                    {p.month}
                    <span className="ml-2 text-muted-foreground">{p.required - p.fulfilled} open</span>
                  </>
                }
              >
                <div className="text-muted-foreground">A pinned panel stays put so its rows can be read and scrolled.</div>
              </PinnedPanel>
            )}
          />
        </ChartSlot>
        <ChartSlot>
          <LineReferenceChartTemplate
            title="Line with Reference"
            subtitle="A cumulative curve against two thresholds, the dashed section not yet incurred."
            data={BURN}
            xKey="month"
            series={[
              { key: 'incurred', label: 'Cost to Date', color: SERIES.negative },
              { key: 'planned', label: 'Committed', color: SERIES.negative, dashed: true },
            ]}
            references={[
              { value: 900_000, label: 'Budget' },
              { value: 1_200_000, label: 'Sell', color: SERIES.primary, position: 'insideTopRight' },
            ]}
            formatValue={(v) => formatCurrencyCompact(v, 'ZAR')}
          />
        </ChartSlot>
        <ChartSlot>
          <StackedAreaChartTemplate
            title="Stacked Area"
            subtitle="Booked against capacity each week, the empty space is free capacity."
            data={CAPACITY}
            xKey="week"
            bands={[
              { key: 'booked', label: 'Booked', color: SERIES.primary },
              { key: 'free', label: 'Free', color: SERIES.muted, fillOpacity: 0.18, strokeWidth: 1 },
              { key: 'over', label: 'Over-booked', color: SERIES.negative, fillOpacity: 0.5 },
            ]}
            formatValue={(v) => `${v} FTE`}
            renderPinned={(p, close) => (
              <PinnedPanel className="w-[240px]" onClose={close} title={`Week of ${p.week}`}>
                <div className="text-muted-foreground">{p.free} FTE free this week.</div>
              </PinnedPanel>
            )}
          />
        </ChartSlot>
        <ChartSlot>
          <AreaChartTemplate
            title="Area"
            subtitle="Hours each week, split by whether they bill."
            data={HOURS_BY_WEEK}
            xKey="weekStart"
            series={[
              { key: 'billable', label: 'Billable' },
              { key: 'nonBillable', label: 'Non-billable' },
            ]}
            formatTick={(v) => format(parseISO(v), 'd MMM')}
          />
        </ChartSlot>
        <ChartSlot>
          <HorizontalBarChartTemplate
            title="Horizontal Bar"
            subtitle="A ranked list, one bar per row."
            data={HOURS_BY_PERSON}
            categoryKey="label"
            valueKey="hours"
            valueLabel="Hours"
          />
        </ChartSlot>
        <ChartSlot>
          <StackedBarChartTemplate
            title="Stacked Bar"
            subtitle="Won against lost, by business line."
            data={WIN_LOSS}
            xKey="label"
            series={[
              { key: 'won', label: 'Won', color: SERIES.success },
              { key: 'lost', label: 'Lost', color: SERIES.negative },
            ]}
            tooltipFooter={(p) => (
              <div className="flex items-baseline justify-between gap-6">
                <span className="text-muted-foreground">Win rate</span>
                <span className="tabular-nums">{Math.round((p.won / (p.won + p.lost)) * 100)}%</span>
              </div>
            )}
          />
        </ChartSlot>
        <ChartSlot>
          <FunnelChartTemplate
            title="Funnel"
            subtitle={`Items per stage. About ${Math.round(leadToWon)}% of leads reach Won.`}
            stages={FUNNEL}
            valueLabel="Items"
          />
        </ChartSlot>
        <ChartSlot>
          <DonutChartTemplate
            title="Donut"
            subtitle="Shares of a whole, past eight slices the smallest fold into Other."
            data={INDUSTRY_MIX}
            valueLabel="Clients"
            centerLabel="Active Clients"
          />
        </ChartSlot>
        <ChartSlot wide>
          <TimelineChartTemplate
            title="Timeline"
            subtitle="A collapsible tree of dated rows on one month axis, today marked."
            nodes={TIMELINE}
            labelHeader="Engagements"
            columns={[
              { key: 'role', label: 'Role', width: 150 },
              { key: 'sold', label: 'Sold', width: 92, align: 'end' },
            ]}
          />
        </ChartSlot>
        <ChartSlot>
          <LineChartTemplate
            title="Empty"
            subtitle="A settled empty result leaves the silhouette of what would be there."
            data={[]}
            xKey="month"
            series={[]}
            emptyMessage="Nothing to chart for this sample."
          />
        </ChartSlot>
        <ChartSlot>
          <HorizontalBarChartTemplate
            title="Loading"
            subtitle="While data is on its way, the plain spinner."
            loading
            data={[]}
            categoryKey="label"
            valueKey="value"
            valueLabel="Value"
          />
        </ChartSlot>
      </div>
    </Section>
  )
}

// ── Fields ──────────────────────────────────────────────────────────────────

function FieldsSection() {
  const ids = { name: useId(), notes: useId(), date: useId(), range: useId() }
  const [name, setName] = useState('Northwind Bank')
  const [severity, setSeverity] = useState('Medium')
  const [location, setLocation] = useState('')
  const [date, setDate] = useState('2026-11-02')
  const [range, setRange] = useState({ from: '2026-11-02', to: '2026-12-18' })
  const [phone, setPhone] = useState('+27821234567')
  const [region, setRegion] = useState('')
  const [teams, setTeams] = useState<string[]>(['North'])
  const [notify, setNotify] = useState(true)
  const [trailPage, setTrailPage] = useState<'one' | 'two'>('one')
  const [ticked, setTicked] = useState(true)

  return (
    <Section title="Form Fields">
      <div className="grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
        <FormSection label="Text and Choice" />
        <FilterField label="Name" required htmlFor={ids.name}>
          <Input id={ids.name} className={FIELD_INPUT} value={name} onChange={(e) => setName(e.target.value)} />
        </FilterField>
        <FilterField label="Reference" htmlFor={`${ids.name}-invalid`}>
          <Input
            id={`${ids.name}-invalid`}
            aria-invalid
            className={cn(FIELD_INPUT, FIELD_INVALID_INPUT)}
            placeholder="Required after a blocked save"
          />
        </FilterField>
        <SelectField
          label="Severity"
          value={severity}
          options={SEVERITIES}
          onChange={setSeverity}
          tones={{ Low: 'info', Medium: 'neutral', High: 'warning', Critical: 'error' }}
        />
        <SelectField
          label="Location"
          required
          invalid={location === ''}
          placeholder="Select Location"
          value={location || undefined}
          options={['Johannesburg', 'Cape Town', 'Durban']}
          onChange={setLocation}
          searchable
        />
        <FilterField label="Notes" className="md:col-span-2" htmlFor={ids.notes}>
          <Textarea id={ids.notes} className={FIELD_INPUT} placeholder="Free text, capped on both sides" />
        </FilterField>
        <FilterField label="Rate Card">
          <ReadOnlyValue>Standard 2026, effective 1 Jan 2026</ReadOnlyValue>
        </FilterField>
        <FilterField label="Telephone">
          <PhoneField value={phone} onChange={setPhone} />
        </FilterField>

        <FormSection label="Dates" />
        <FilterField label="Start Date">
          <DateField id={ids.date} value={date} onChange={setDate} placeholder="Select Date" />
        </FilterField>
        <FilterField label="Date Range">
          <DateRangeField
            id={ids.range}
            from={range.from}
            to={range.to}
            onChange={(from, to) => setRange({ from, to })}
            placeholder="Select Date Range"
          />
        </FilterField>

        <FormSection label="Filter Controls" />
        <FilterSelect
          label="Region"
          value={region}
          onValueChange={setRegion}
          options={REGION_OPTIONS}
          allLabel="All Regions"
        />
        <FilterMultiSelect
          label="Teams"
          values={teams}
          onChange={setTeams}
          options={REGION_OPTIONS}
          allLabel="All Teams"
        />

        <FormSection label="Paged Form Trail" />
        <div className="md:col-span-2">
          <PageTrail pages={SHOWCASE_PAGES} page={trailPage} onPage={setTrailPage} />
        </div>


        <FormSection label="Toggles and Selection" />
        <ToggleRow
          className="md:col-span-2"
          icon={Bell}
          label="Email Notifications"
          description="Switching this off stops the daily summary email."
          checked={notify}
          onCheckedChange={setNotify}
        />
        <div className="flex items-center gap-6 text-body">
          <span className="inline-flex items-center gap-2">
            <TickSelect checked={ticked} onSelect={() => setTicked(!ticked)} label="Ticked" />
            Tick Select
          </span>
          <span className="inline-flex items-center gap-2">
            <TickSelect checked={false} onSelect={() => {}} label="Disabled" disabled />
            Disabled
          </span>
          <span>
            Required Mark
            <RequiredMark />
          </span>
        </div>
      </div>

      <div className="max-w-3xl">
        <DocumentsField
          documents={[]}
          pending={[]}
          onRemovePending={() => {}}
          onFilesChosen={() => {}}
          onDetails={() => {}}
          onDownload={async () => {}}
        />
      </div>
    </Section>
  )
}

// ── Cards ───────────────────────────────────────────────────────────────────

function SampleCard({ selected = false, dimmed = false }: { selected?: boolean; dimmed?: boolean }) {
  const [checked, setChecked] = useState(selected)
  return (
    <EntityCard selected={checked} dimmed={dimmed}>
      <EntityCard.Header
        title="Northwind Bank"
        subtitle="Managed Services"
        checked={checked}
        onCheckedChange={setChecked}
        trailing={
          <>
            <CardHeaderButton icon={TextCursorInput} label="Edit" onClick={() => {}} />
            <CardHeaderButton icon={Trash2} label="Delete" danger onClick={() => {}} />
          </>
        }
      />
      <MetricsBand>
        <MetricsBandCell value="82%" label="Coverage" percent={82} kind="coverage" />
        <MetricsBandCell value="12%" label="Margin" percent={12} kind="margin" />
        <MetricsBandCell value="R 1,450" label="Per Hour" />
      </MetricsBand>
      <div className="-mx-4 flex flex-col divide-y divide-border border-b border-border text-label">
        <FieldRow label="Industry">Banking</FieldRow>
        <FieldRow label="Status">
          <StatusDot tone={dimmed ? 'neutral' : 'success'} label={dimmed ? 'Completed' : 'Active'} />
        </FieldRow>
      </div>
      <EntityCard.Footer>
        <span>Updated 2 days ago</span>
        <span className={cn(CHIP, CHIP_TONE.neutral)}>Fixed Price</span>
      </EntityCard.Footer>
    </EntityCard>
  )
}

function SampleSkeleton() {
  return (
    <Shell>
      <SkeletonHeader actions={2} subtitle />
      <MetricsBand>
        <SkeletonMetricCell label="Coverage" />
        <SkeletonMetricCell label="Margin" />
        <SkeletonMetricCell label="Per Hour" bar={false} />
      </MetricsBand>
    </Shell>
  )
}

function CardsSection() {
  return (
    <Section title="Cards">
      <div className={cn('grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4', CARD_GAP)}>
        <SampleCard />
        <SampleCard selected />
        <SampleCard dimmed />
        <SampleSkeleton />
        <AddCardSlot label="Add Client" onClick={() => {}} render={() => <SampleSkeleton />} />
      </div>

      <div className="grid max-w-3xl grid-cols-1 gap-6 md:grid-cols-3">
        {(['coverage', 'margin', 'utilisation'] as const).map((kind) => (
          <div key={kind} className="flex flex-col gap-2 text-helper text-muted-foreground">
            <span className="capitalize">{kind}</span>
            {[30, 60, 90, 120].map((value) => (
              <div key={value} className="flex items-center gap-3">
                <StatBar value={value} kind={kind} limit={kind === 'utilisation' ? 100 : undefined} />
                <span className="tabular-nums">{value}%</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-4">
        {(['success', 'warning', 'error', 'info', 'neutral'] as const).map((tone) => (
          <StatusDot key={tone} tone={tone} label={tone[0].toUpperCase() + tone.slice(1)} />
        ))}
        {DOCUMENT_STATUSES.map((status) => (
          <DocumentStatusChip key={status} status={status} />
        ))}
        {(Object.keys(CHIP_TONE) as (keyof typeof CHIP_TONE)[]).map((tone) => (
          <span key={tone} className={cn(CHIP, CHIP_TONE[tone])}>
            {tone === 'neutral' ? 'Invite Pending' : tone[0].toUpperCase() + tone.slice(1)}
          </span>
        ))}
      </div>
    </Section>
  )
}

// ── Table ───────────────────────────────────────────────────────────────────

const TABLE_ROWS = [
  { name: 'Thandi Mokoena', role: 'Senior Developer', hours: 164, status: 'Active' },
  { name: 'Pieter van Wyk', role: 'Architect', hours: 151, status: 'Active' },
  { name: 'Aisha Patel', role: 'Project Manager', hours: 138, status: 'Disabled' },
]

function TableSection() {
  return (
    <Section title="Table">
      <div className="grid max-w-3xl grid-cols-1 gap-4">
        <div className="scrollbar-slim overflow-auto rounded-card border border-border">
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th className={TABLE_TH}>Name</th>
                <th className={TABLE_TH}>Role</th>
                <th className={cn(TABLE_TH, 'text-right')}>Hours</th>
                <th className={TABLE_TH}>Status</th>
              </tr>
            </thead>
            <tbody>
              {TABLE_ROWS.map((row) => (
                <tr key={row.name} className={TABLE_TR}>
                  <td className={cn(TABLE_TD, 'py-1.5')}>{row.name}</td>
                  <td className={cn(TABLE_TD, 'py-1.5')}>{row.role}</td>
                  <td className={cn(TABLE_TD, 'py-1.5 text-right')}>{row.hours}</td>
                  <td className={cn(TABLE_TD, 'py-1.5')}>
                    <StatusDot tone={row.status === 'Active' ? 'success' : 'neutral'} label={row.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-hidden rounded-card border border-border">
          <table className="w-full border-separate border-spacing-0">
            <thead>
              <tr>
                <th className={TABLE_TH}>Name</th>
                <th className={TABLE_TH}>Role</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={2} className={TABLE_EMPTY}>
                  No people yet.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  )
}

function RibbonSection() {
  return (
    <Section title="Ribbon">
      <Ribbon label="Sample commands">
        <RibbonGroup label="Open">
          <RibbonButton icon={ExternalLink} label="Open" />
          <RibbonButton icon={Download} label="Download" />
        </RibbonGroup>
        <RibbonGroup label="Details">
          <RibbonButton icon={Info} label="Properties" disabled />
          <RibbonButton icon={Tag} label="Change Status" menu />
        </RibbonGroup>
        <RibbonGroup label="View">
          <RibbonButton icon={List} label="List" active />
        </RibbonGroup>
      </Ribbon>
    </Section>
  )
}

// ── Buttons and badges ──────────────────────────────────────────────────────

function ButtonsSection() {
  return (
    <Section title="Buttons and Badges">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button">Default</Button>
        <Button type="button" variant="outline">Outline</Button>
        <Button type="button" variant="secondary">Secondary</Button>
        <Button type="button" variant="ghost">Ghost</Button>
        <Button type="button" variant="destructive">Destructive</Button>
        <Button type="button" variant="link">Link</Button>
        <Button type="button" disabled>Disabled</Button>
        <button type="button" className={PANEL_BUTTON}>Panel Button</button>
      </div>
      <div className="flex flex-wrap items-center gap-5 rounded-card border border-border bg-footer p-5">
        <Button type="button" variant="outline" className={BUTTON_CANCEL}>
          Cancel
        </Button>
        <Button type="button" className={BUTTON_SAVE}>
          Save
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="destructive">Destructive</Badge>
        <Badge variant="ghost">Ghost</Badge>
      </div>
    </Section>
  )
}

// ── Feedback ────────────────────────────────────────────────────────────────

function FeedbackSection() {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [alertShown, setAlertShown] = useState(true)

  return (
    <Section title="Feedback and Empty States">
      <div className="grid max-w-3xl grid-cols-1 gap-4">
        {alertShown ? (
          <AlertBanner
            title="Something needs attention"
            action={{ label: 'Try Again', onClick: () => {} }}
            onDismiss={() => setAlertShown(false)}
          >
            The save did not go through. Check the highlighted fields and try again.
          </AlertBanner>
        ) : (
          <Button type="button" variant="outline" className="self-start" onClick={() => setAlertShown(true)}>
            Show Alert Banner
          </Button>
        )}
        <div className="rounded-card border border-border">
          <EmptyState
            title="No clients yet."
            hint="Add the first one to start building the book."
            action={
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(true)}>
                Open Confirm Dialog
              </Button>
            }
          />
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete Client"
        message="This removes the client and everything under it. It cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => setConfirmOpen(false)}
      />
    </Section>
  )
}
