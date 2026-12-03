import { describe, expect, it, vi } from 'vitest';
import { createSplitLayout } from '../src/features/world-info-editor/split-layout.js';

const KEY = 'world-info-editor-layout-v1';

describe('world info editor split layout storage', () => {
    it('loads the saved preference once even when initialization overlaps', async () => {
        const host = { globalGet: vi.fn(async () => ({ schemaVersion: 1, listWidth: 580.5 })) };
        const layout = createSplitLayout(host);
        await Promise.all([layout.load(), layout.load()]);
        expect(layout.listWidth).toBe(580.5);
        expect(host.globalGet).toHaveBeenCalledOnce();
        expect(host.globalGet).toHaveBeenCalledWith(KEY);
    });

    it.each([undefined, { schemaVersion: 2, listWidth: 480 }, { schemaVersion: 1, listWidth: '480' },
        { schemaVersion: 1, listWidth: 219 }, { schemaVersion: 1, listWidth: Infinity }])('keeps the default layout for missing or invalid storage: %j', async value => {
        const layout = createSplitLayout({ globalGet: async () => value });
        await layout.load();
        expect(layout.listWidth).toBeNull();
        expect(Boolean(layout.error)).toBe(value !== undefined);
    });

    it('keeps the editor usable and exposes a storage read failure', async () => {
        const layout = createSplitLayout({ globalGet: async () => { throw new Error('存储不可用'); } });
        await layout.load();
        expect(layout.listWidth).toBeNull();
        expect(layout.error).toContain('分栏宽度读取失败');
    });

    it('does not replace a newer user adjustment with a delayed stored preference', async () => {
        let resolveRead;
        const layout = createSplitLayout({
            globalGet: () => new Promise(resolve => { resolveRead = resolve; }),
            globalSet: vi.fn(async () => {}),
        });
        const loading = layout.load();
        await layout.save(500);
        resolveRead({ schemaVersion: 1, listWidth: 380 });
        await loading;
        expect(layout.listWidth).toBe(500);
    });

    it('serializes writes and continues saving the latest width after a failed write', async () => {
        let rejectFirst;
        const host = { globalSet: vi.fn()
            .mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }))
            .mockResolvedValue(undefined) };
        const layout = createSplitLayout(host);
        const first = layout.save(400);
        const failure = expect(first).rejects.toThrow('分栏宽度保存失败');
        const last = layout.save(500);
        await vi.waitFor(() => expect(host.globalSet).toHaveBeenCalledOnce());
        expect(layout.listWidth).toBe(500);
        rejectFirst(new Error('存储不可用'));
        await failure;
        await last;
        expect(host.globalSet.mock.calls).toEqual([
            [KEY, { schemaVersion: 1, listWidth: 400 }],
            [KEY, { schemaVersion: 1, listWidth: 500 }],
        ]);
    });
});
