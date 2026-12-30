import { App, QueryController } from 'obsidian-test-mocks/obsidian';
import { describe, expect, it, vi } from 'vitest';
import manifest from '../manifest.json';
import BoardViewPlugin, { BASES_VIEW_ID } from '../src/main';
import { BoardViewRenderer } from '../src/Views/BoardViewRenderer';

describe('plugin module smoke test', () => {
	it('registers the board without scanning the vault or processing incoming files', async () => {
		const app = App.createConfigured__({ files: { 'Tasks.base': 'views: []', 'Note.md': '' } });
		const plugin = new BoardViewPlugin(app.asOriginalType__(), manifest);
		const register = vi.spyOn(plugin, 'registerBasesView');
		const scan = vi.spyOn(app.vault, 'getFiles');
		const read = vi.spyOn(app.vault, 'read');
		const process = vi.spyOn(app.vault, 'process');

		const off = vi.spyOn(app.metadataCache, 'offref');
		plugin.load();
		await vi.waitFor(() =>
			expect(register).toHaveBeenCalledWith(BASES_VIEW_ID, expect.any(Object)),
		);
		app.workspace.setLayoutReady__();
		const incoming = await app.vault.create('Incoming.base', 'views: []');
		await app.vault.modify(incoming, 'views: []\n');
		await app.vault.rename(incoming, 'Renamed.base');
		expect(scan).not.toHaveBeenCalled();
		expect(read).not.toHaveBeenCalled();
		expect(process).not.toHaveBeenCalled();
		plugin.unload();
		expect(off).toHaveBeenCalledTimes(1);
	});

	it('loads the Bases renderer through the public Obsidian mock API', () => {
		const app = App.createConfigured__({ files: {} });
		const parent = document.body.createDiv();
		const controller = QueryController.create2__(app, {}, document.body.createDiv());

		const renderer = new BoardViewRenderer(controller.asOriginalType2__(), parent);

		renderer.load();
		expect(parent.querySelector('.board-view .board-board-container')).not.toBeNull();
		renderer.unload();
		expect(parent.querySelector('.board-board-container')?.childElementCount).toBe(0);
	});
});
