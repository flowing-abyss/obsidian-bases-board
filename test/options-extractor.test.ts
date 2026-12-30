import { BasesViewConfig } from 'obsidian-test-mocks/obsidian';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_GROUP_ID } from '../src/Views/BoardConstants';
import { BoardOptionKeys, OptionsExtractor } from '../src/Views/OptionsExtractor';

function createConfig(values: Record<string, unknown> = {}) {
	const config = BasesViewConfig.create__('', 'board-view', 'Tasks');
	for (const [key, value] of Object.entries(values)) config.set(key, value);
	return config.asOriginalType__();
}

describe('OptionsExtractor', () => {
	it('reads column and row order independently of native grouping', () => {
		const config = createConfig({
			columnOrder: ['Done', 'Todo'],
			rowOrder: ['Bob', 'Empty Group'],
			groupOrder: ['Alice'],
		});
		const options = new OptionsExtractor(config).extract();
		expect(options.columnOrder).toEqual(['Done', 'Todo']);
		expect(options.rowOrder).toEqual(['Bob', EMPTY_GROUP_ID]);
	});

	it('ignores obsolete order keys even when board orders are unset', () => {
		const config = createConfig({ groupOrder: ['Todo'], subGroupOrder: ['Bob'] });
		const get = vi.spyOn(config, 'get');
		const options = new OptionsExtractor(config).extract();
		expect(options.columnOrder).toEqual([]);
		expect(options.rowOrder).toEqual([]);
		expect(get).not.toHaveBeenCalledWith('groupOrder');
		expect(get).not.toHaveBeenCalledWith('subGroupOrder');
	});

	it('treats object property names as ordinary labels and icons', () => {
		const options = new OptionsExtractor(
			createConfig({
				subGroupLabels: ['__proto__=Team'],
				iconMapping: ['constructor=hammer'],
			}),
		).extract();
		expect(options.groupLabels?.['constructor']).toBeUndefined();
		expect(options.groupLabels?.['__proto__']).toBeUndefined();
		expect(options.subGroupLabels?.['__proto__']).toBe('Team');
		expect(options.iconMapping?.['constructor']).toBe('hammer');
	});

	it('preserves explicit false values for options that default to true', () => {
		const config = createConfig({
			[BoardOptionKeys.COLOR_HEADERS]: false,
			[BoardOptionKeys.COLOR_CARDS]: false,
			[BoardOptionKeys.HIDE_IMAGE_PLACEHOLDER]: false,
		});

		const options = new OptionsExtractor(config).extract();

		expect(options.colorHeaders).toBe(false);
		expect(options.colorCards).toBe(false);
		expect(options.hideImagePlaceholder).toBe(false);
	});

	it('uses the registered defaults when values are absent', () => {
		const options = new OptionsExtractor(createConfig()).extract();

		expect(options.colorHeaders).toBe(true);
		expect(options.colorCards).toBe(true);
		expect(options.hideImagePlaceholder).toBe(true);
		expect(options.colorCells).toBe(false);
		expect(options.newNoteOpen).toBe(false);
		expect(options.hideEmptyProperties).toBe(false);
	});

	it('reads the hide empty properties toggle', () => {
		const config = createConfig({ [BoardOptionKeys.HIDE_EMPTY_PROPERTIES]: true });

		expect(new OptionsExtractor(config).extract().hideEmptyProperties).toBe(true);
	});

	it('uses the property ID resolved by Bases for unprefixed options', () => {
		const config = createConfig({ orderProperty: 'rank' });
		const resolve = vi
			.spyOn(config, 'getAsPropertyId')
			.mockImplementation((key) =>
				key === BoardOptionKeys.ORDER_PROPERTY ? 'note.rank' : null,
			);
		expect(new OptionsExtractor(config).extract().orderProperty).toBe('note.rank');
		expect(resolve).toHaveBeenCalledWith(BoardOptionKeys.ORDER_PROPERTY);
	});

	it('reads the order property, unset by default', () => {
		expect(new OptionsExtractor(createConfig()).extract().orderProperty).toBeNull();
		const config = createConfig({ [BoardOptionKeys.ORDER_PROPERTY]: 'note.order' });
		expect(new OptionsExtractor(config).extract().orderProperty).toBe('note.order');
	});
});
