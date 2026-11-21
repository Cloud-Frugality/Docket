import { type FilterOption } from '@/components/shared/filter-drawer'

export const toOptions = (values: readonly string[]): FilterOption[] => values.map((v) => ({ value: v, label: v }))
