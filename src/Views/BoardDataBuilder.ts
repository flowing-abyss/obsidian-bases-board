import Services from 'Base/Services';
import {
	BasesEntry,
	BasesPropertyId,
	BasesQueryResult,
	BasesSortConfig,
	BasesViewConfig,
} from 'obsidian';
import { findFrontmatterKey, getPropertyKeyFromId, isWritablePropertyId } from 'Utils';
import { compareEntries } from './BasesSort';
import { EMPTY_GROUP_ID, EMPTY_GROUP_LABEL } from './BoardConstants';
import { BoardColumn, BoardItem, BoardRow, BoardViewData } from './BoardView';
import { BoardOptions } from './OptionsExtractor';

interface DropSort {
	keys: BasesSortConfig[]; // the view's sort without group keys
	resort: boolean; // whether ranks must be recomputed from `keys`
}

// Group names come from notes and may be keys such as "constructor" or "__proto__".
function groupRecord<T>(): Record<string, T> {
	return Object.create(null) as Record<string, T>;
}

export class BoardViewDataBuilder {
	constructor(
		private data: BasesQueryResult,
		private config: BasesViewConfig,
	) {}

	build(options: BoardOptions): BoardViewData {
		const columns: BoardColumn[] = [];
		const rows: BoardRow[] = [];
		const groupPropertyId = options.groupProperty;
		const subGroupPropertyId = options.subGroupProperty;
		const hiddenGroups = new Set(options.hiddenGroups || []);
		const hiddenSubGroups = new Set(options.hiddenSubGroups || []);
		const entries = this.data?.data || [];
		if (!groupPropertyId) hiddenGroups.delete(EMPTY_GROUP_ID);
		const dropSort = this.getDropSort(groupPropertyId, subGroupPropertyId);
		const { groupValues, subGroupValues, items } = this.collectItems(
			this.getRankedEntries(entries, dropSort),
			groupPropertyId,
			subGroupPropertyId,
			hiddenGroups,
			hiddenSubGroups,
		);

		this.addEmptyValues(
			groupValues,
			groupPropertyId,
			options.hideEmptyGroups,
			options.columnOrder,
		);
		if (subGroupPropertyId) {
			this.addEmptyValues(
				subGroupValues,
				subGroupPropertyId,
				options.hideEmptySubGroups,
				options.rowOrder,
			);
		}
		this.createColumns(groupValues, hiddenGroups, options, columns, items);
		this.createRows(subGroupValues, hiddenSubGroups, options, rows);
		this.calculateCounts(columns, rows, items);
		const cardProperties = this.config.getOrder();

		return {
			groupPropertyId: groupPropertyId || '',
			subGroupPropertyId,
			columns,
			rows,
			items,
			cardOptions: options,
			cardProperties,
			cardPropertyLabels: Object.fromEntries(
				cardProperties.map((id) => [id, this.getPropertyLabel(id)]),
			),
			columnColors: Services.settings.columnColors || {},
			collapsedSubGroups: [],
			dropPlacement: this.getDropPlacement(dropSort),
			orderPropertyId: this.getManualOrderProperty(options.orderProperty, dropSort),
		};
	}

	private getPropertyLabel(id: BasesPropertyId): string {
		const key = getPropertyKeyFromId(id);
		const name = this.config.getDisplayName(id) || key;
		// A Bases display name can be a bare emoji, so keep the property recognizable
		return name.toLowerCase().includes(key.toLowerCase()) ? name : `${name} (${key})`;
	}

	// All cards of a cell share its group values, so those keys never order a drop
	private getDropSort(
		groupPropertyId: BasesPropertyId | null | undefined,
		subGroupPropertyId: BasesPropertyId | null | undefined,
	): DropSort {
		const sort = this.config.getSort();
		const isGroupKey = ({ property }: BasesSortConfig) =>
			property === groupPropertyId || property === subGroupPropertyId;
		const keys = sort.filter((key) => !isGroupKey(key));
		const firstGroupKey = sort.findIndex(isGroupKey);
		// Bases order still ranks cards across cells unless a group key decides first
		return { keys, resort: firstGroupKey !== -1 && keys.length > firstGroupKey };
	}

	// Pairs entries with their rank in the order that places a dropped card
	private getRankedEntries(
		entries: BasesEntry[],
		dropSort: DropSort,
	): Iterable<[number, BasesEntry]> {
		if (!dropSort.resort) return entries.entries();
		const ranked = [...entries.entries()];
		const order = [...ranked]
			.sort(([i, a], [j, b]) => compareEntries(a, b, dropSort.keys) || i - j)
			.map(([index]) => index);
		const ranks = new Map(order.map((index, rank) => [index, rank]));
		return ranked.map(([index, entry]) => [ranks.get(index) ?? index, entry]);
	}

	// The view's sort decides the order shown, so dragging sets the order property only
	// while that property, ascending, is the sort's first key within a cell. Only a note
	// property can be written, so a formula or file property never enables manual mode
	private getManualOrderProperty(
		orderProperty: BasesPropertyId | null | undefined,
		dropSort: DropSort,
	): BasesPropertyId | null {
		const [primary] = dropSort.keys;
		if (!isWritablePropertyId(orderProperty) || primary?.property !== orderProperty)
			return null;
		return primary.direction === 'ASC' ? orderProperty : null;
	}

	// A drop writes to the note, which makes it the most recently modified one
	private getDropPlacement(dropSort: DropSort): BoardViewData['dropPlacement'] {
		const [primary] = dropSort.keys;
		if (primary?.property !== 'file.mtime') return 'sorted';
		return primary.direction === 'DESC' ? 'first' : 'last';
	}

	// Only the first card in each group supplies the raw value for drops and new notes.
	private collectGroupValue(
		entry: BasesEntry,
		propertyId: BasesPropertyId | null | undefined,
		values: Map<string, unknown>,
	): string {
		if (!propertyId) return EMPTY_GROUP_ID;
		const value = entry.getValue(propertyId);
		if (!value?.isTruthy()) {
			if (!values.has(EMPTY_GROUP_ID)) values.set(EMPTY_GROUP_ID, null);
			return EMPTY_GROUP_ID;
		}
		const id = value.toString();
		if (!values.has(id)) values.set(id, this.getRawNoteValue(entry, propertyId) ?? id);
		return id;
	}

	private getRawNoteValue(entry: BasesEntry, propertyId: BasesPropertyId): unknown {
		if (!propertyId.startsWith('note.')) return undefined;
		const frontmatter = Services.app.metadataCache.getFileCache(entry.file)?.frontmatter;
		return frontmatter?.[findFrontmatterKey(frontmatter, getPropertyKeyFromId(propertyId))];
	}

	private addEmptyValues(
		values: Map<string, unknown>,
		propertyId: BasesPropertyId | null | undefined,
		hideEmpty: boolean | undefined,
		order: string[] | undefined,
	): void {
		if (propertyId && hideEmpty) return;
		// Dropping into the empty group must clear the property, even for an ordered group.
		values.set(EMPTY_GROUP_ID, null);
		if (!propertyId) return;
		for (const value of order ?? []) {
			if (!values.has(value)) values.set(value, value);
		}
	}

	private createColumns(
		values: Map<string, unknown>,
		hiddenGroups: Set<string>,
		options: BoardOptions,
		columns: BoardColumn[],
		items: Record<string, Record<string, BoardItem[]>>,
	): void {
		for (const key of this.sortGroups([...values.keys()], options.columnOrder)) {
			if (!hiddenGroups.has(key)) {
				columns.push({
					id: key,
					title:
						options.groupLabels?.[key] ||
						(key === EMPTY_GROUP_ID ? EMPTY_GROUP_LABEL : key),
					rawValue: values.get(key),
					count: 0,
				});
				items[key] ??= groupRecord<BoardItem[]>();
			}
		}
	}

	private createRows(
		values: Map<string, unknown>,
		hiddenGroups: Set<string>,
		options: BoardOptions,
		rows: BoardRow[],
	): void {
		for (const key of this.sortGroups([...values.keys()], options.rowOrder)) {
			if (!hiddenGroups.has(key)) {
				rows.push({
					id: key,
					title:
						options.subGroupLabels?.[key] ||
						(key === EMPTY_GROUP_ID ? EMPTY_GROUP_LABEL : key),
					rawValue: values.get(key),
					count: 0,
				});
			}
		}
	}

	private collectItems(
		entries: Iterable<[number, BasesEntry]>,
		groupPropertyId: BasesPropertyId | null | undefined,
		subGroupPropertyId: BasesPropertyId | null | undefined,
		hiddenGroups: Set<string>,
		hiddenSubGroups: Set<string>,
	) {
		const items = groupRecord<Record<string, BoardItem[]>>();
		const groupValues = new Map<string, unknown>();
		const subGroupValues = new Map<string, unknown>();
		for (const [rank, entry] of entries) {
			// A hidden column can still contribute a visible row, and vice versa.
			const groupId = this.collectGroupValue(entry, groupPropertyId, groupValues);
			const subGroupId = subGroupPropertyId
				? this.collectGroupValue(entry, subGroupPropertyId, subGroupValues)
				: 'default';
			if (hiddenGroups.has(groupId)) continue;
			if (subGroupPropertyId && hiddenSubGroups.has(subGroupId)) continue;
			const groupItems = (items[groupId] ??= groupRecord<BoardItem[]>());
			groupItems[subGroupId] ??= [];
			groupItems[subGroupId].push({
				id: entry.file.path,
				groupId,
				subGroupId: subGroupId === 'default' ? undefined : subGroupId,
				rank,
				data: entry,
			});
		}
		return { groupValues, subGroupValues, items };
	}

	private calculateCounts(
		columns: BoardColumn[],
		rows: BoardRow[],
		items: Record<string, Record<string, BoardItem[]>>,
	): void {
		for (const column of columns) {
			column.count = Object.values(items[column.id] ?? {}).reduce(
				(count, groupItems) => count + groupItems.length,
				0,
			);
		}
		for (const row of rows) {
			row.count = columns.reduce(
				(count, column) => count + (items[column.id]?.[row.id]?.length ?? 0),
				0,
			);
		}
	}

	private sortGroups(groups: string[], orderList: string[] | undefined): string[] {
		if (!orderList || orderList.length === 0) {
			return groups.sort((a, b) => a.localeCompare(b));
		}
		const groupSet = new Set(groups);
		const orderSet = new Set(orderList);
		const ordered = [...orderSet].filter((group) => groupSet.has(group));
		const remaining = groups
			.filter((group) => !orderSet.has(group))
			.sort((a, b) => a.localeCompare(b));
		return [...ordered, ...remaining];
	}
}
